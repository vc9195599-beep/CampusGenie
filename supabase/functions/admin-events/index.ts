import { HttpError, logAdminAudit, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

type EventAction = 'create' | 'update' | 'publish' | 'unpublish' | 'delete';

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
      throw new HttpError(403, 'Forbidden: admin access is required to manage events.');
    }

    const body = (await req.json()) as {
      action?: EventAction;
      id?: string;
      title?: string;
      description?: string;
      eventDate?: string;
      venue?: string;
      status?: 'draft' | 'published' | 'unpublished';
    };

    const action = body.action;
    if (!action || !['create', 'update', 'publish', 'unpublish', 'delete'].includes(action)) {
      throw new HttpError(400, 'Valid action (create|update|publish|unpublish|delete) is required.');
    }

    if (action === 'create') {
      const title = (body.title ?? '').trim().slice(0, 180);
      const description = (body.description ?? '').trim();
      const venue = (body.venue ?? '').trim().slice(0, 180);
      const eventDate = (body.eventDate ?? '').trim();

      if (!title || !description || !venue || !eventDate || Number.isNaN(Date.parse(eventDate))) {
        throw new HttpError(400, 'title, description, valid eventDate, and venue are required.');
      }

      const initialStatus = body.status === 'published' ? 'published' : 'draft';
      const { data: created, error } = await auth.adminClient
        .from('events')
        .insert({
          title,
          description,
          event_date: new Date(eventDate).toISOString(),
          venue,
          status: initialStatus,
          created_by: auth.user.id,
        })
        .select('*')
        .single();

      if (error || !created) throw new HttpError(500, error?.message ?? 'Failed to create event.');

      await logAdminAudit(auth.adminClient, {
        actorId: auth.user.id,
        action: 'event_created',
        targetType: 'event',
        targetId: created.id,
        metadata: { title, status: initialStatus },
      });

      return jsonResponse({ event: created }, 201, origin);
    }

    const eventId = (body.id ?? '').trim();
    if (!eventId) throw new HttpError(400, 'Event id is required.');

    if (action === 'delete') {
      const { error } = await auth.adminClient.from('events').delete().eq('id', eventId);
      if (error) throw new HttpError(500, error.message);
      await logAdminAudit(auth.adminClient, {
        actorId: auth.user.id,
        action: 'event_deleted',
        targetType: 'event',
        targetId: eventId,
      });
      return jsonResponse({ deleted: true, id: eventId }, 200, origin);
    }

    if (action === 'publish' || action === 'unpublish') {
      const nextStatus = action === 'publish' ? 'published' : 'unpublished';
      const { data: updated, error } = await auth.adminClient
        .from('events')
        .update({ status: nextStatus })
        .eq('id', eventId)
        .select('*')
        .single();

      if (error || !updated) throw new HttpError(500, error?.message ?? 'Failed to update event status.');
      await logAdminAudit(auth.adminClient, {
        actorId: auth.user.id,
        action: `event_${action}`,
        targetType: 'event',
        targetId: eventId,
      });
      return jsonResponse({ event: updated }, 200, origin);
    }

    // update
    const patch: Record<string, unknown> = {};
    if (typeof body.title === 'string' && body.title.trim()) patch.title = body.title.trim().slice(0, 180);
    if (typeof body.description === 'string' && body.description.trim()) patch.description = body.description.trim();
    if (typeof body.venue === 'string' && body.venue.trim()) patch.venue = body.venue.trim().slice(0, 180);
    if (typeof body.eventDate === 'string' && !Number.isNaN(Date.parse(body.eventDate))) {
      patch.event_date = new Date(body.eventDate).toISOString();
    }

    const { data: updated, error } = await auth.adminClient
      .from('events')
      .update(patch)
      .eq('id', eventId)
      .select('*')
      .single();

    if (error || !updated) throw new HttpError(500, error?.message ?? 'Failed to update event.');
    await logAdminAudit(auth.adminClient, {
      actorId: auth.user.id,
      action: 'event_updated',
      targetType: 'event',
      targetId: eventId,
    });
    return jsonResponse({ event: updated }, 200, origin);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('admin-events error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Admin event action failed.', 500, origin);
  }
});
