-- Migration 0004: Fix SECURITY DEFINER trusted-role check & revoke anon EXECUTE grants
-- Fixes privilege escalation bug where `current_user` inside a SECURITY DEFINER
-- function always resolved to the function owner ('postgres') even for authenticated clients,
-- and explicitly revokes EXECUTE from `public` and `anon` on all privileged/authenticated RPCs.

create or replace function public.protect_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _jwt_role text;
  _is_trusted boolean;
begin
  _jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    auth.role(),
    ''
  );
  _is_trusted := (
    _jwt_role = 'service_role'
    or (_jwt_role = '' and session_user in ('postgres', 'supabase_admin'))
    or public.is_admin(auth.uid())
  );

  if (
    new.college_verification_status is distinct from old.college_verification_status
    or new.email is distinct from old.email
  ) then
    if not _is_trusted then
      raise exception 'Forbidden: only trusted backend or admin actions can modify verification status or email.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.protect_document_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _jwt_role text;
  _is_trusted boolean;
begin
  _jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    auth.role(),
    ''
  );
  _is_trusted := (
    _jwt_role = 'service_role'
    or (_jwt_role = '' and session_user in ('postgres', 'supabase_admin'))
    or public.is_admin(auth.uid())
  );

  if tg_op = 'INSERT' then
    if not _is_trusted then
      if new.owner_id <> auth.uid() or new.uploaded_by <> auth.uid() then
        raise exception 'Forbidden: cannot create a document owned by another user.';
      end if;
      if new.visibility <> 'private' then
        raise exception 'Forbidden: student uploads must be private.';
      end if;
      if new.share_status <> 'not_submitted' then
        raise exception 'Forbidden: cannot self-submit or approve sharing on insert.';
      end if;
      if new.approved_by is not null or new.approved_at is not null then
        raise exception 'Forbidden: approval metadata is admin-only.';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not _is_trusted then
      if new.owner_id <> old.owner_id or new.uploaded_by <> old.uploaded_by then
        raise exception 'Forbidden: cannot transfer document ownership.';
      end if;
      if new.visibility is distinct from old.visibility then
        raise exception 'Forbidden: only admins can change document visibility.';
      end if;
      if new.approved_by is distinct from old.approved_by
         or new.approved_at is distinct from old.approved_at
         or new.rejection_reason is distinct from old.rejection_reason
      then
        raise exception 'Forbidden: only admins can modify approval metadata.';
      end if;
      if new.share_status is distinct from old.share_status then
        if new.is_temporary then
          raise exception 'Forbidden: temporary documents cannot be submitted for sharing.';
        end if;
        if not (
          (old.share_status in ('not_submitted', 'rejected') and new.share_status = 'pending')
          or (old.share_status = 'pending' and new.share_status = 'not_submitted')
        ) then
          raise exception 'Forbidden: invalid share_status transition for non-admin user.';
        end if;
      end if;
    end if;
    return new;
  end if;

  return new;
end;
$$;

create or replace function public.claim_expired_temporary_documents()
returns table (
  document_id uuid,
  file_path text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  _jwt_role text;
begin
  _jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    auth.role(),
    ''
  );
  if not (
    _jwt_role = 'service_role'
    or (_jwt_role = '' and session_user in ('postgres', 'supabase_admin'))
    or public.is_admin(auth.uid())
  ) then
    raise exception 'Forbidden: trusted backend action required.';
  end if;

  return query
  with expired as (
    delete from public.documents
    where is_temporary = true
      and expires_at is not null
      and expires_at <= now()
    returning id, documents.file_path
  )
  select expired.id, expired.file_path from expired;
end;
$$;

-- Explicitly revoke EXECUTE from PUBLIC and `anon` on all privileged/authenticated RPCs.
-- Supabase default privileges may grant EXECUTE to `anon` separately from PUBLIC.
revoke all on function public.has_role(uuid, text) from public, anon;
grant execute on function public.has_role(uuid, text) to authenticated, service_role;

revoke all on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated, service_role;

revoke all on function public.can_access_shared_resources(uuid) from public, anon;
grant execute on function public.can_access_shared_resources(uuid) to authenticated, service_role;

revoke all on function public.can_read_document(uuid, uuid) from public, anon;
grant execute on function public.can_read_document(uuid, uuid) to authenticated, service_role;

revoke all on function public.match_document_chunks(
  public.vector(768), double precision, integer, uuid[], boolean, text
) from public, anon;
grant execute on function public.match_document_chunks(
  public.vector(768), double precision, integer, uuid[], boolean, text
) to authenticated;

revoke all on function public.get_admin_overview_stats() from public, anon;
grant execute on function public.get_admin_overview_stats() to authenticated, service_role;

revoke all on function public.claim_expired_temporary_documents() from public, anon;
grant execute on function public.claim_expired_temporary_documents() to authenticated, service_role;
