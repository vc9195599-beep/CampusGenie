-- Rollback (DOWN) script for 0004_fix_security_definer_role_check.sql
-- Kept in supabase/rollbacks/ so Supabase CLI never auto-runs it during forward deploys.
--
-- WARNING: Do NOT roll back 0004 in production! Reverting 0004 re-introduces the
-- `current_user` SECURITY DEFINER privilege-escalation defect and re-opens `anon`
-- EXECUTE grants. Forward-fix instead whenever possible.
--
-- Included solely for documented emergency parity during controlled staging tests.

begin;
set local lock_timeout = '3s';

-- Re-confirm current safe posture (intentionally refuses to silently weaken security).
do $$
begin
  raise exception 'ABORTED: Rolling back 0004 re-introduces a critical RLS privilege-escalation bug. Apply a forward-fix migration instead.';
end $$;

rollback;
