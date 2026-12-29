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
    const body = (await req.json().catch(() => ({}))) as {
      sessionToken?: string | null;
      allOwnTemp?: boolean;
      sweepExpired?: boolean;
    };

    const pathsToDelete: string[] = [];
    let deletedCount = 0;

    // 1. Optional global expired sweep (admin only)
    if (body.sweepExpired && auth.isAdmin) {
      const { data: expired } = await auth.adminClient.rpc('claim_expired_temporary_documents');
      if (Array.isArray(expired)) {
        for (const row of expired as Array<{ file_path: string }>) {
          if (row.file_path) pathsToDelete.push(row.file_path);
        }
        deletedCount += expired.length;
      }
    }

    // 2. Delete caller's own temporary documents (either matching sessionToken or all own temp on logout)
    if (body.sessionToken || body.allOwnTemp) {
      let query = auth.adminClient
        .from('documents')
        .select('id, file_path')
        .eq('owner_id', auth.user.id)
        .eq('is_temporary', true);

      if (body.sessionToken && !body.allOwnTemp) {
        query = query.eq('session_token', body.sessionToken);
      }

      const { data: ownTemp } = await query;
      if (ownTemp && ownTemp.length > 0) {
        const ids = ownTemp.map((d) => d.id);
        for (const row of ownTemp) {
          if (row.file_path) pathsToDelete.push(row.file_path);
        }
        // Deleting document rows cascades document_chunks & document_folders
        await auth.adminClient.from('documents').delete().in('id', ids);
        deletedCount += ownTemp.length;
      }
    }

    // 3. Remove original files from private Storage
    if (pathsToDelete.length > 0) {
      await auth.adminClient.storage
        .from('campus-documents')
        .remove(Array.from(new Set(pathsToDelete)));
    }

    return jsonResponse(
      { cleaned: true, deletedDocuments: deletedCount },
      200,
      origin,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('cleanup-temporary error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Temporary cleanup failed.', 500, origin);
  }
});
