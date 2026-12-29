-- Rollback (DOWN) script for 0008_migration_hardening_indexes.sql
-- Kept in supabase/rollbacks/ so Supabase CLI never auto-runs it.

begin;
set local lock_timeout = '3s';

drop index if exists public.idx_chat_messages_image_id;
drop index if exists public.idx_documents_pending_review;

alter table public.study_attempts
  drop constraint if exists study_attempts_counts_sum_check;

alter table public.pyq_practice_attempts
  drop constraint if exists pyq_practice_attempts_exam_year_format_check;

-- Restore legacy constraint name only if no 'study'/'pyq'/'image' rows need removal;
-- keeps valid v2 allowed set to avoid failing on existing telemetry rows.
alter table public.usage_logs
  add constraint usage_logs_request_type_check
  check (request_type in ('chat', 'embed', 'planner', 'translate', 'upload', 'image', 'study', 'pyq'))
  not valid;
alter table public.usage_logs validate constraint usage_logs_request_type_check;
alter table public.usage_logs drop constraint if exists usage_logs_request_type_check_v2;

commit;
