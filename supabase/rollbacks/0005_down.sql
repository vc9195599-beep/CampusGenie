-- Rollback (DOWN) script for 0005_chat_images.sql
-- Kept in supabase/rollbacks/ so Supabase CLI never auto-runs it.
-- BACKUP REQUIREMENT: Export public.chat_images and storage bucket `campus-images` before running.

begin;
set local lock_timeout = '3s';

drop policy if exists "storage_images_delete_own" on storage.objects;
drop policy if exists "storage_images_insert_own" on storage.objects;
drop policy if exists "storage_images_select_own" on storage.objects;

-- Removes nullable FK column from chat_messages (existing chat content is preserved)
drop index if exists public.idx_chat_messages_image_id;
alter table public.chat_messages drop column if exists image_id;

drop table if exists public.chat_images;

-- Note: storage bucket row is intentionally retained if objects still exist;
-- delete objects via Storage API first before removing the bucket manually.

commit;
