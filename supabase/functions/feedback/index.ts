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
    const body = (await req.json()) as {
      messageId?: string;
      rating?: 'up' | 'down';
      category?: string;
      comment?: string;
    };

    const messageId = (body.messageId ?? '').trim();
    const rating = body.rating;
    if (!messageId || (rating !== 'up' && rating !== 'down')) {
      throw new HttpError(400, 'messageId and rating (up|down) are required.');
    }

    // Verify ownership of the message (prevents rating another user's message)
    const { data: msg, error: msgErr } = await auth.userClient
      .from('chat_messages')
      .select('id, user_id')
      .eq('id', messageId)
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (msgErr || !msg) {
      throw new HttpError(404, 'Message not found or inaccessible.');
    }

    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : null;
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 60) : null;

    const { error: upsertErr } = await auth.userClient
      .from('user_feedback')
      .upsert(
        {
          user_id: auth.user.id,
          message_id: msg.id,
          rating,
          category: category || null,
          comment: comment || null,
        },
        { onConflict: 'user_id,message_id' },
      );

    if (upsertErr) {
      throw new HttpError(500, upsertErr.message);
    }

    return jsonResponse({ saved: true, messageId: msg.id, rating }, 200, origin);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('feedback error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Could not save feedback.', 500, origin);
  }
});
