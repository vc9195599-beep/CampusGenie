import { HttpError, logAdminAudit, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');

  try {
    if (req.method !== 'POST' && req.method !== 'DELETE') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    const body = (await req.json()) as { documentId?: string };
    const documentId = (body.documentId ?? '').trim();

    if (!documentId) {
      throw new HttpError(400, 'documentId is required.');
    }

    const { data: doc, error: docErr } = await auth.adminClient
      .from('documents')
      .select('id, title, owner_id, visibility, file_path')
      .eq('id', documentId)
      .maybeSingle();

    if (docErr || !doc) {
      throw new HttpError(404, 'Document not found.');
    }

    if (doc.owner_id !== auth.user.id && !auth.isAdmin) {
      throw new HttpError(403, 'Forbidden: you do not have permission to delete this document.');
    }

    // 1. Delete original file from private Storage
    const { error: storageErr } = await auth.adminClient.storage
      .from('campus-documents')
      .remove([doc.file_path]);

    if (storageErr) {
      console.error('Storage delete warning:', storageErr.message);
    }

    // 2. Delete document row (ON DELETE CASCADE removes document_chunks & document_folders)
    const { error: delErr } = await auth.adminClient
      .from('documents')
      .delete()
      .eq('id', doc.id);

    if (delErr) {
      throw new HttpError(500, `Failed to delete document record: ${delErr.message}`);
    }

    if (auth.isAdmin) {
      await logAdminAudit(auth.adminClient, {
        actorId: auth.user.id,
        action: 'document_deleted',
        targetType: 'document',
        targetId: doc.id,
        metadata: { title: doc.title, visibility: doc.visibility },
      });
    }

    return jsonResponse({ deleted: true, documentId: doc.id }, 200, origin);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('delete-document error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Failed to delete document.', 500, origin);
  }
});
