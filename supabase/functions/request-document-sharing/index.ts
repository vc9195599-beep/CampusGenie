import { HttpError, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    const body = (await req.json()) as { documentId?: string; cancel?: boolean };
    const documentId = (body.documentId ?? '').trim();

    if (!documentId) {
      throw new HttpError(400, 'documentId is required.');
    }

    const { data: doc, error: docErr } = await auth.adminClient
      .from('documents')
      .select('id, owner_id, visibility, share_status, is_temporary')
      .eq('id', documentId)
      .maybeSingle();

    if (docErr || !doc) {
      throw new HttpError(404, 'Document not found.');
    }

    if (doc.owner_id !== auth.user.id) {
      throw new HttpError(403, 'Forbidden: only the document owner can request sharing.');
    }

    if (doc.is_temporary) {
      throw new HttpError(400, 'Temporary documents cannot be submitted for sharing.');
    }

    if (doc.visibility === 'shared') {
      throw new HttpError(400, 'Document is already shared.');
    }

    const nextStatus = body.cancel ? 'not_submitted' : 'pending';

    const { error: updateErr } = await auth.userClient
      .from('documents')
      .update({ share_status: nextStatus })
      .eq('id', doc.id)
      .eq('owner_id', auth.user.id);

    if (updateErr) {
      throw new HttpError(500, updateErr.message);
    }

    return jsonResponse(
      {
        documentId: doc.id,
        shareStatus: nextStatus,
        visibility: 'private', // Always remains private until admin approves AND Ready
      },
      200,
      origin,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('request-document-sharing error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Failed to update sharing request.', 500, origin);
  }
});
