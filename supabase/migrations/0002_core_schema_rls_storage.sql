-- Stage 3: Core Database Schema, Row Level Security (RLS), and Private Storage Policies
-- CampusGenie Assistance
--
-- Security invariants:
-- 1. RLS enabled on EVERY table.
-- 2. Private documents, folders, chats, study plans, feedback, and usage logs are strictly owner-only (or admin where specified).
-- 3. Shared documents are readable by non-owners ONLY when:
--    visibility = 'shared' AND share_status = 'approved' AND status = 'ready' AND NOT is_temporary
--    AND public.can_access_shared_resources(auth.uid()).
-- 4. Pending, rejected, failed, and expired temporary documents are NEVER retrievable by students.
-- 5. Storage bucket `campus-documents` is strictly private.

create extension if not exists vector with schema public;

-- ---------------------------------------------------------------------------
-- 1. Documents
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 240),
  category text not null default 'General'
    check (category in ('Notes', 'Syllabus', 'Question Papers', 'Timetables', 'Notices', 'Handbook', 'General')),
  owner_id uuid not null references auth.users(id) on delete cascade,
  visibility text not null default 'private'
    check (visibility in ('private', 'shared')),
  share_status text not null default 'not_submitted'
    check (share_status in ('not_submitted', 'pending', 'approved', 'rejected')),
  file_path text not null unique,
  file_type text not null check (file_type in ('pdf', 'docx', 'txt', 'md')),
  file_size bigint not null check (file_size > 0 and file_size <= 20971520), -- 20 MB working limit
  file_hash text not null check (char_length(file_hash) between 16 and 128),
  status text not null default 'uploading'
    check (status in ('uploading', 'processing', 'ready', 'failed')),
  error_message text,
  rejection_reason text,
  is_temporary boolean not null default false,
  session_token text,
  expires_at timestamptz,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint temp_doc_requires_expiry check (not is_temporary or expires_at is not null),
  constraint temp_doc_cannot_be_shared check (not is_temporary or visibility = 'private')
);

create index if not exists idx_documents_owner_id on public.documents (owner_id);
create index if not exists idx_documents_file_hash on public.documents (owner_id, file_hash);
create index if not exists idx_documents_retrieval_gate
  on public.documents (visibility, share_status, status, is_temporary);
create index if not exists idx_documents_expires_at
  on public.documents (expires_at)
  where is_temporary = true;

alter table public.documents enable row level security;

drop trigger if exists trg_documents_updated_at on public.documents;
create trigger trg_documents_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();

-- Prevent students from writing visibility='shared', self-approving, or spoofing ownership.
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
  -- NOTE: Do NOT check current_user inside a SECURITY DEFINER trigger (it is always the owner 'postgres').
  -- Check the JWT claim role first; allow empty claim ONLY when session_user is a direct DB superuser/owner.
  _jwt_role := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '');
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
      -- Owners may only transition share_status to 'pending' (submit for review) or back to 'not_submitted' (cancel).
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

drop trigger if exists trg_protect_document_privileged_fields on public.documents;
create trigger trg_protect_document_privileged_fields
  before insert or update on public.documents
  for each row execute function public.protect_document_privileged_fields();

-- Helper: can user read a document row?
create or replace function public.can_read_document(_doc_id uuid, _user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.documents d
    where d.id = _doc_id
      and (
        d.owner_id = _user_id
        or public.is_admin(_user_id)
        or (
          not d.is_temporary
          and d.visibility = 'shared'
          and d.share_status = 'approved'
          and d.status = 'ready'
          and public.can_access_shared_resources(_user_id)
        )
      )
      and (
        not d.is_temporary
        or d.expires_at > now()
        or public.is_admin(_user_id)
      )
  );
$$;

revoke all on function public.can_read_document(uuid, uuid) from public;
grant execute on function public.can_read_document(uuid, uuid) to authenticated, service_role;

-- Documents RLS
drop policy if exists "documents_select_authorized" on public.documents;
create policy "documents_select_authorized"
  on public.documents for select
  to authenticated
  using (
    owner_id = auth.uid()
    or public.is_admin(auth.uid())
    or (
      not is_temporary
      and visibility = 'shared'
      and share_status = 'approved'
      and status = 'ready'
      and public.can_access_shared_resources(auth.uid())
    )
  );

drop policy if exists "documents_insert_own_or_admin" on public.documents;
create policy "documents_insert_own_or_admin"
  on public.documents for insert
  to authenticated
  with check (
    (owner_id = auth.uid() and uploaded_by = auth.uid() and visibility = 'private')
    or public.is_admin(auth.uid())
  );

drop policy if exists "documents_update_own_or_admin" on public.documents;
create policy "documents_update_own_or_admin"
  on public.documents for update
  to authenticated
  using (owner_id = auth.uid() or public.is_admin(auth.uid()))
  with check (owner_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "documents_delete_own_or_admin" on public.documents;
create policy "documents_delete_own_or_admin"
  on public.documents for delete
  to authenticated
  using (owner_id = auth.uid() or public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Document chunks (embeddings via pgvector, 768 dims configurable)
-- ---------------------------------------------------------------------------
create table if not exists public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  content text not null check (char_length(content) > 0),
  page_number integer check (page_number is null or page_number >= 1),
  section_title text,
  chunk_index integer not null check (chunk_index >= 0),
  embedding public.vector(768) not null,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index if not exists idx_document_chunks_doc_id on public.document_chunks (document_id);
create index if not exists idx_document_chunks_embedding_hnsw
  on public.document_chunks
  using hnsw (embedding public.vector_cosine_ops);

alter table public.document_chunks enable row level security;

-- Read allowed only when parent document is authorized AND (for non-owners) ready + approved + shared.
-- No direct client INSERT/UPDATE/DELETE policies: Edge Functions ingest via service_role.
drop policy if exists "document_chunks_select_authorized" on public.document_chunks;
create policy "document_chunks_select_authorized"
  on public.document_chunks for select
  to authenticated
  using (public.can_read_document(document_id, auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Custom folders & document_folders
-- ---------------------------------------------------------------------------
create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  parent_id uuid references public.folders(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_folders_user_id on public.folders (user_id);

alter table public.folders enable row level security;

drop trigger if exists trg_folders_updated_at on public.folders;
create trigger trg_folders_updated_at
  before update on public.folders
  for each row execute function public.set_updated_at();

drop policy if exists "folders_owner_all" on public.folders;
create policy "folders_owner_all"
  on public.folders for all
  to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      parent_id is null
      or exists (
        select 1 from public.folders p
        where p.id = parent_id and p.user_id = auth.uid()
      )
    )
  );

create table if not exists public.document_folders (
  document_id uuid not null references public.documents(id) on delete cascade,
  folder_id uuid not null references public.folders(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (document_id, folder_id)
);

alter table public.document_folders enable row level security;

drop policy if exists "document_folders_owner_all" on public.document_folders;
create policy "document_folders_owner_all"
  on public.document_folders for all
  to authenticated
  using (
    exists (
      select 1 from public.folders f
      where f.id = folder_id and f.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.folders f
      where f.id = folder_id and f.user_id = auth.uid()
    )
    and public.can_read_document(document_id, auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 4. Conversations & chat_messages
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat' check (char_length(trim(title)) between 1 and 160),
  is_temporary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists idx_conversations_user_updated
  on public.conversations (user_id, updated_at desc);

alter table public.conversations enable row level security;

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

drop policy if exists "conversations_owner_all" on public.conversations;
create policy "conversations_owner_all"
  on public.conversations for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  status text check (status is null or status in ('answered', 'not_found', 'out_of_scope')),
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_conversation
  on public.chat_messages (conversation_id, created_at asc);

alter table public.chat_messages enable row level security;

drop policy if exists "chat_messages_owner_all" on public.chat_messages;
create policy "chat_messages_owner_all"
  on public.chat_messages for all
  to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  )
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Campus Events (only published visible to students; admin CRUD)
-- ---------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 180),
  description text not null check (char_length(trim(description)) >= 1),
  event_date timestamptz not null,
  venue text not null check (char_length(trim(venue)) between 1 and 180),
  status text not null default 'draft' check (status in ('draft', 'published', 'unpublished')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_events_status_date on public.events (status, event_date asc);

alter table public.events enable row level security;

drop trigger if exists trg_events_updated_at on public.events;
create trigger trg_events_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

drop policy if exists "events_select_published_or_admin" on public.events;
create policy "events_select_published_or_admin"
  on public.events for select
  to authenticated
  using (status = 'published' or public.is_admin(auth.uid()));

drop policy if exists "events_admin_write" on public.events;
create policy "events_admin_write"
  on public.events for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Study Plans (owner-only)
-- ---------------------------------------------------------------------------
create table if not exists public.study_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(trim(subject)) between 1 and 160),
  topics text[] not null default '{}',
  exam_date date not null,
  prep_level text not null default 'intermediate'
    check (prep_level in ('beginner', 'intermediate', 'advanced')),
  daily_hours numeric(4, 2) not null check (daily_hours > 0 and daily_hours <= 16),
  plan_data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_plans_user_id on public.study_plans (user_id, created_at desc);

alter table public.study_plans enable row level security;

drop trigger if exists trg_study_plans_updated_at on public.study_plans;
create trigger trg_study_plans_updated_at
  before update on public.study_plans
  for each row execute function public.set_updated_at();

drop policy if exists "study_plans_owner_all" on public.study_plans;
create policy "study_plans_owner_all"
  on public.study_plans for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 7. User Feedback (owner-only, tied to user's message)
-- ---------------------------------------------------------------------------
create table if not exists public.user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  rating text not null check (rating in ('up', 'down')),
  category text,
  comment text check (comment is null or char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  unique (user_id, message_id)
);

alter table public.user_feedback enable row level security;

drop policy if exists "user_feedback_owner_all" on public.user_feedback;
create policy "user_feedback_owner_all"
  on public.user_feedback for all
  to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.chat_messages m
      where m.id = message_id and m.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 8. Usage Logs (writes are server-side service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_type text not null check (request_type in ('chat', 'embed', 'planner', 'translate', 'upload')),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_logs_user_created
  on public.usage_logs (user_id, created_at desc);

alter table public.usage_logs enable row level security;

drop policy if exists "usage_logs_select_own" on public.usage_logs;
create policy "usage_logs_select_own"
  on public.usage_logs for select
  to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 9. Private Storage bucket & RLS policies on storage.objects
-- Path convention: <owner_id>/<document_id>/<sanitized_filename>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'campus-documents',
  'campus-documents',
  false,
  20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/x-markdown'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_docs_select_authorized" on storage.objects;
create policy "storage_docs_select_authorized"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'campus-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin(auth.uid())
      or exists (
        select 1 from public.documents d
        where d.file_path = name
          and not d.is_temporary
          and d.visibility = 'shared'
          and d.share_status = 'approved'
          and d.status = 'ready'
          and public.can_access_shared_resources(auth.uid())
      )
    )
  );

drop policy if exists "storage_docs_insert_own_or_admin" on storage.objects;
create policy "storage_docs_insert_own_or_admin"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'campus-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin(auth.uid())
    )
  );

drop policy if exists "storage_docs_delete_own_or_admin" on storage.objects;
create policy "storage_docs_delete_own_or_admin"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'campus-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin(auth.uid())
    )
  );
