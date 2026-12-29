-- Migration 0008: Forward-Only Safety Hardening, Missing FK Index & Zero-Downtime Constraints
-- CampusGenie Assistance (Database Migration Skill Audit)
--
-- Why this is a separate forward migration (0008) instead of editing 0001-0007:
--   Deployed migrations must remain immutable. This migration safely applies
--   idempotent hardening whether 0004-0007 were just applied or ran earlier.
--
-- Lock & zero-downtime safety:
--   1. `lock_timeout = '3s'` ensures DDL fails fast rather than queueing live app traffic.
--   2. `statement_timeout = '30s'` prevents runaway scans on large tables.
--   3. New CHECK constraints use NOT VALID first (metadata-only lock), then
--      VALIDATE CONSTRAINT (SHARE UPDATE EXCLUSIVE — allows concurrent reads/writes).
--   4. Schema-only changes: no data backfills or destructive drops.

begin;

set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- 1. Missing FK support index on chat_messages.image_id (partial index keeps it tiny).
--    Prevents full table scan on chat_messages during ON DELETE SET NULL when temp images expire.
create index if not exists idx_chat_messages_image_id
  on public.chat_messages (image_id)
  where image_id is not null;

-- 2. Partial index for pending-review documents (speeds up Admin Console queue & stats).
create index if not exists idx_documents_pending_review
  on public.documents (created_at asc)
  where share_status = 'pending' and not is_temporary;

-- 3. Non-blocking CHECK constraint: study_attempts totals must add up cleanly.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'study_attempts_counts_sum_check'
      and conrelid = 'public.study_attempts'::regclass
  ) then
    alter table public.study_attempts
      add constraint study_attempts_counts_sum_check
      check (correct_answers + incorrect_answers + unanswered = total_questions)
      not valid;
  end if;
end $$;

alter table public.study_attempts
  validate constraint study_attempts_counts_sum_check;

-- 4. Non-blocking CHECK constraint: pyq_practice_attempts.exam_year must be NULL or a 4-digit year.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'pyq_practice_attempts_exam_year_format_check'
      and conrelid = 'public.pyq_practice_attempts'::regclass
  ) then
    alter table public.pyq_practice_attempts
      add constraint pyq_practice_attempts_exam_year_format_check
      check (exam_year is null or exam_year ~ '^(19|20)[0-9]{2}$')
      not valid;
  end if;
end $$;

alter table public.pyq_practice_attempts
  validate constraint pyq_practice_attempts_exam_year_format_check;

-- 5. Zero-downtime expand/validate on usage_logs.request_type using a staging constraint
--    so concurrent Edge Function inserts remain valid throughout the transition.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'usage_logs_request_type_check_v2'
      and conrelid = 'public.usage_logs'::regclass
  ) then
    alter table public.usage_logs
      add constraint usage_logs_request_type_check_v2
      check (request_type in ('chat', 'embed', 'planner', 'translate', 'upload', 'image', 'study', 'pyq'))
      not valid;
  end if;
end $$;

alter table public.usage_logs
  validate constraint usage_logs_request_type_check_v2;

alter table public.usage_logs
  drop constraint if exists usage_logs_request_type_check;

-- 6. Explicit defense-in-depth privilege revocation from PUBLIC and `anon` on feature tables.
--    (RLS already blocks anon; revoking table privileges closes accidental future policy gaps.)
revoke all on table public.chat_images from public, anon;
revoke all on table public.study_tests from public, anon, authenticated;
revoke all on table public.study_attempts from public, anon;
revoke all on table public.study_attempt_answers from public, anon;
revoke all on table public.pyq_practice_attempts from public, anon;

grant select, insert, update, delete on table public.chat_images to authenticated;
grant select on table public.study_attempts to authenticated;
grant select on table public.study_attempt_answers to authenticated;
grant select on table public.pyq_practice_attempts to authenticated;

commit;
