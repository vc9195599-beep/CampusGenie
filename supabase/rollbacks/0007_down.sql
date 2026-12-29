-- Rollback (DOWN) script for 0007_smart_pyq_analyzer.sql
-- Kept in supabase/rollbacks/ so Supabase CLI never auto-runs it.
-- BACKUP REQUIREMENT: Export public.pyq_practice_attempts before running.

begin;
set local lock_timeout = '3s';

drop table if exists public.pyq_practice_attempts;

commit;
