-- Migration 0005: Private Chat Images Table, Storage Bucket & Message Link
-- CampusGenie Assistance — Feature 1: Image Upload & Understanding
--
-- Security invariants:
-- 1. Separate private bucket `campus-images` (10 MB cap, JPG/JPEG/PNG/WEBP only).
-- 2. Strictly owner-only RLS on `chat_images` and `storage.objects` (no student can access another student's images).
-- 3. Does NOT mix images with `documents` / `document_chunks` (RAG pipeline stays 100% separate).

create table if not exists public.chat_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  file_path text not null unique,
  original_name text not null check (char_length(trim(original_name)) between 1 and 180),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  file_size bigint not null check (file_size > 0 and file_size <= 10485760), -- 10 MB cap
  is_temporary boolean not null default false,
  session_token text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint temp_image_requires_expiry check (not is_temporary or expires_at is not null)
);

create index if not exists idx_chat_images_user_id on public.chat_images (user_id, created_at desc);
create index if not exists idx_chat_images_expires_at
  on public.chat_images (expires_at)
  where is_temporary = true;

alter table public.chat_images enable row level security;

drop policy if exists "chat_images_owner_all" on public.chat_images;
create policy "chat_images_owner_all"
  on public.chat_images for all
  to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      conversation_id is null
      or exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.user_id = auth.uid()
      )
    )
  );

-- Optional link from chat_messages to an uploaded image (nullable; preserves all existing messages)
alter table public.chat_messages
  add column if not exists image_id uuid references public.chat_images(id) on delete set null;

-- Private Storage bucket for chat images (path convention: <user_id>/<image_id>/<safe_name>)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'campus-images',
  'campus-images',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_images_select_own" on storage.objects;
create policy "storage_images_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'campus-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "storage_images_insert_own" on storage.objects;
create policy "storage_images_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'campus-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "storage_images_delete_own" on storage.objects;
create policy "storage_images_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'campus-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Expand usage_logs request_type check to allow 'image' telemetry cleanly
alter table public.usage_logs
  drop constraint if exists usage_logs_request_type_check;
alter table public.usage_logs
  add constraint usage_logs_request_type_check
  check (request_type in ('chat', 'embed', 'planner', 'translate', 'upload', 'image'));
