import { HttpError, logAdminAudit, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

type ReviewAction = 'approve' | 'reject' | 'revoke';

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    if (!auth.isAdmin) {
      throw new HttpError(403, 'Forbidden: admin access is required to review documents.');
    }

    const body = (await req.json()) as {
      documentId?: string;
      action?: ReviewAction;
      reason?: string;
    };

    const documentId = (body.documentId ?? '').trim();
    const action = body.action;
    if (!documentId || !action || !['approve', 'reject', 'revoke'].includes(action)) {
      throw new HttpError(400, 'documentId and valid action (approve|reject|revoke) are required.');
    }

    const { data: doc, error: docErr } = await auth.adminClient
      .from('documents')
      .select('id, title, owner_id, visibility, share_status, status, is_temporary')
      .eq('id', documentId)
      .maybeSingle();

    if (docErr || !doc) {
      throw new HttpError(404, 'Document not found.');
    }

    if (doc.is_temporary) {
      throw new HttpError(400, 'Temporary documents cannot be approved for sharing.');
    }

    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 400) : null;
    let updatePayload: Record<string, unknown>;

    if (action === 'approve') {
      // Security gate: approval alone is insufficient. Document becomes shared ONLY if status === 'ready'.
      const isReady = doc.status === 'ready';
      updatePayload = {
        share_status: 'approved',
        visibility: isReady ? 'shared' : 'private',
        approved_by: auth.user.id,
        approved_at: new Date().toISOString(),
        rejection_reason: null,
      };
    } else if (action === 'reject') {
      updatePayload = {
        share_status: 'rejected',
        visibility: 'private',
        approved_by: null,
        approved_at: null,
        rejection_reason: reason || 'Rejected by administrator.',
      };
    } else {
      // revoke
      updatePayload = {
        share_status: 'not_submitted',
        visibility: 'private',
        approved_by: null,
        approved_at: null,
        rejection_reason: null,
      };
    }

    const { data: updated, error: updateErr } = await auth.adminClient
      .from('documents')
      .update(updatePayload)
      .eq('id', doc.id)
      .select('id, title, visibility, share_status, status, approved_at, rejection_reason')
      .single();

    if (updateErr || !updated) {
      throw new HttpError(500, updateErr?.message ?? 'Failed to update document status.');
    }

    await logAdminAudit(auth.adminClient, {
      actorId: auth.user.id,
      action: `document_${action}`,
      targetType: 'document',
      targetId: doc.id,
      metadata: {
        title: doc.title,
        previousVisibility: doc.visibility,
        newVisibility: updated.visibility,
        docStatus: doc.status,
        reason,
      },
    });

    return jsonResponse(
      {
        document: updated,
        note:
          action === 'approve' && doc.status !== 'ready'
            ? 'Document marked approved, but remains private until processing reaches Ready.'
            : undefined,
      },
      200,
      origin,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('review-document error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Document review action failed.', 500, origin);
  }
});
