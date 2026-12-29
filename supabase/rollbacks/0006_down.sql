-- Rollback (DOWN) script for 0006_smart_study_mode.sql
-- Kept in supabase/rollbacks/ so Supabase CLI never auto-runs it.
-- BACKUP REQUIREMENT: Export study_tests, study_attempts, study_attempt_answers before running.

begin;
set local lock_timeout = '3s';

drop table if exists public.study_attempt_answers;
drop table if exists public.study_attempts;
drop table if exists public.study_tests;

commit;
