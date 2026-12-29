-- Stage 3: Authorized pgvector Retrieval RPC, Admin Aggregate Metrics, and Temp Cleanup
-- CampusGenie Assistance

-- ---------------------------------------------------------------------------
-- 1. Authorized semantic search (enforces access strictly in SQL)
-- ---------------------------------------------------------------------------
create or replace function public.match_document_chunks(
  query_embedding public.vector(768),
  match_threshold double precision default 0.35,
  match_count integer default 8,
  selected_document_ids uuid[] default null,
  private_only boolean default false,
  temp_session_token text default null
)
returns table (
  chunk_id uuid,
  document_id uuid,
  title text,
  category text,
  file_type text,
  visibility text,
  page_number integer,
  section_title text,
  chunk_index integer,
  content text,
  similarity double precision
)
language sql
stable
security invoker
set search_path = public
as $$
  with caller as (
    select auth.uid() as uid
  )
  select
    dc.id as chunk_id,
    d.id as document_id,
    d.title,
    d.category,
    d.file_type,
    d.visibility,
    dc.page_number,
    dc.section_title,
    dc.chunk_index,
    dc.content,
    (1 - (dc.embedding <=> query_embedding))::double precision as similarity
  from public.document_chunks dc
  inner join public.documents d on d.id = dc.document_id
  cross join caller c
  where
    c.uid is not null
    -- Only completely ingested documents are searchable
    and d.status = 'ready'
    -- Temporary docs must be unexpired and scoped to the caller's session
    and (
      not d.is_temporary
      or (
        d.owner_id = c.uid
        and d.expires_at is not null
        and d.expires_at > now()
        and (
          temp_session_token is null
          or d.session_token is null
          or d.session_token = temp_session_token
        )
      )
    )
    -- Authorization predicate: own private docs OR approved+ready shared docs (for verified users)
    and (
      d.owner_id = c.uid
      or (
        not private_only
        and not d.is_temporary
        and d.visibility = 'shared'
        and d.share_status = 'approved'
        and public.can_access_shared_resources(c.uid)
      )
    )
    -- Selected document IDs strictly NARROW scope; they never expand permission
    and (
      selected_document_ids is null
      or cardinality(selected_document_ids) = 0
      or d.id = any(selected_document_ids)
    )
    -- Configurable relevance threshold
    and (1 - (dc.embedding <=> query_embedding)) >= match_threshold
  order by dc.embedding <=> query_embedding asc
  limit least(greatest(match_count, 1), 20);
$$;

revoke all on function public.match_document_chunks(
  public.vector(768), double precision, integer, uuid[], boolean, text
) from public;
grant execute on function public.match_document_chunks(
  public.vector(768), double precision, integer, uuid[], boolean, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Admin-only aggregate overview stats (NO private message content or secrets)
-- ---------------------------------------------------------------------------
create or replace function public.get_admin_overview_stats()
returns table (
  total_documents bigint,
  pending_review_documents bigint,
  approved_ready_documents bigint,
  total_events bigint,
  published_events bigint,
  total_requests bigint,
  total_input_tokens bigint,
  total_output_tokens bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'Forbidden: admin access required.';
  end if;

  return query
  select
    (select count(*) from public.documents where not is_temporary),
    (select count(*) from public.documents where share_status = 'pending' and not is_temporary),
    (select count(*) from public.documents where visibility = 'shared' and share_status = 'approved' and status = 'ready' and not is_temporary),
    (select count(*) from public.events),
    (select count(*) from public.events where status = 'published'),
    (select count(*) from public.usage_logs),
    (select coalesce(sum(input_tokens), 0) from public.usage_logs),
    (select coalesce(sum(output_tokens), 0) from public.usage_logs);
end;
$$;

revoke all on function public.get_admin_overview_stats() from public;
grant execute on function public.get_admin_overview_stats() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Service-role helper to list & purge expired temporary records
-- (Caller Edge Function deletes the returned file_paths from Storage first/alongside)
-- ---------------------------------------------------------------------------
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
  _jwt_role := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '');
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

revoke all on function public.claim_expired_temporary_documents() from public;
grant execute on function public.claim_expired_temporary_documents() to service_role, authenticated;
