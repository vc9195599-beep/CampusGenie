-- Stage 2: Authentication, Profiles, Roles, Verification & Audit Log Foundation
-- CampusGenie Assistance
--
-- Security principles enforced here:
-- 1. Every user/application table has Row Level Security (RLS) enabled.
-- 2. Public signup ALWAYS assigns role = 'student'. Client metadata can NEVER set role or verification status.
-- 3. Role writes and verification updates are trusted-only (service_role / manual SQL / audited admin action).
-- 4. Verification method is configurable via app_config (never hardcoded to a specific college domain).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Configurable application settings (non-secret policy toggles)
-- ---------------------------------------------------------------------------
create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;

insert into public.app_config (key, value, description)
values
  (
    'require_college_verification',
    'true'::jsonb,
    'When true, shared institutional resources require profiles.college_verification_status = ''verified'' (or admin role).'
  ),
  (
    'verification_method',
    '"manual_or_domain"'::jsonb,
    'Deployment-configurable verification method label (e.g. ''manual'', ''email_domain'', ''manual_or_domain'').'
  ),
  (
    'verified_email_domains',
    '[]'::jsonb,
    'Optional JSON array of lowercase institutional email domains (e.g. ["college.edu"]). Empty by default so no domain is assumed.'
  )
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. User profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  college_verification_status text not null default 'unverified'
    check (college_verification_status in ('unverified', 'pending', 'verified')),
  department text,
  year text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- ---------------------------------------------------------------------------
-- 3. User roles (trusted-only writes)
-- ---------------------------------------------------------------------------
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('student', 'faculty', 'admin')),
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

create index if not exists idx_user_roles_user_id on public.user_roles (user_id);

alter table public.user_roles enable row level security;

-- ---------------------------------------------------------------------------
-- 4. Admin audit log (trusted-only writes)
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created_at on public.admin_audit_logs (created_at desc);

alter table public.admin_audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- 5. Updated-at helper trigger
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_app_config_updated_at on public.app_config;
create trigger trg_app_config_updated_at
  before update on public.app_config
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Security-definer authorization helpers (avoids RLS recursion)
-- ---------------------------------------------------------------------------
create or replace function public.has_role(_user_id uuid, _role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    where ur.user_id = _user_id
      and ur.role = _role
  );
$$;

create or replace function public.is_admin(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role(_user_id, 'admin');
$$;

create or replace function public.can_access_shared_resources(_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _require_verification boolean;
  _status text;
begin
  if _user_id is null then
    return false;
  end if;

  if public.is_admin(_user_id) then
    return true;
  end if;

  select coalesce((value)::boolean, true)
    into _require_verification
    from public.app_config
   where key = 'require_college_verification';

  if coalesce(_require_verification, true) = false then
    return true;
  end if;

  select p.college_verification_status
    into _status
    from public.profiles p
   where p.id = _user_id;

  return _status = 'verified';
end;
$$;

-- Restrict helper execution to authenticated/service roles
revoke all on function public.has_role(uuid, text) from public;
grant execute on function public.has_role(uuid, text) to authenticated, service_role;

revoke all on function public.is_admin(uuid) from public;
grant execute on function public.is_admin(uuid) to authenticated, service_role;

revoke all on function public.can_access_shared_resources(uuid) from public;
grant execute on function public.can_access_shared_resources(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Prevent users from escalating their own verification status or email
-- ---------------------------------------------------------------------------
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
  -- NOTE: Do NOT check current_user inside a SECURITY DEFINER trigger (it is always the owner 'postgres').
  -- Check the JWT claim role first; allow empty claim ONLY when session_user is a direct DB superuser/owner.
  _jwt_role := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '');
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

drop trigger if exists trg_protect_profile_privileged_fields on public.profiles;
create trigger trg_protect_profile_privileged_fields
  before update on public.profiles
  for each row execute function public.protect_profile_privileged_fields();

-- ---------------------------------------------------------------------------
-- 8. Signup trigger: ALWAYS assign role = 'student', NEVER trust user metadata
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _email text;
  _domain text;
  _allowed_domains jsonb;
  _initial_status text := 'unverified';
  _full_name text;
  _department text;
  _year text;
begin
  _email := lower(coalesce(new.email, ''));
  _full_name := left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 120);
  _department := nullif(left(coalesce(new.raw_user_meta_data ->> 'department', ''), 100), '');
  _year := nullif(left(coalesce(new.raw_user_meta_data ->> 'year', ''), 40), '');

  -- Optional configurable email-domain verification (empty array by default).
  if new.email_confirmed_at is not null and position('@' in _email) > 0 then
    _domain := split_part(_email, '@', 2);
    select value into _allowed_domains
      from public.app_config
     where key = 'verified_email_domains';

    if _allowed_domains is not null
       and jsonb_typeof(_allowed_domains) = 'array'
       and _allowed_domains ? _domain
    then
      _initial_status := 'verified';
    end if;
  end if;

  insert into public.profiles (id, full_name, email, college_verification_status, department, year)
  values (new.id, _full_name, _email, _initial_status, _department, _year)
  on conflict (id) do nothing;

  -- Strictly force default 'student' role. Ignore any role field in metadata.
  insert into public.user_roles (user_id, role, assigned_by)
  values (new.id, 'student', null)
  on conflict (user_id, role) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 9. Row Level Security Policies
-- ---------------------------------------------------------------------------

-- app_config: read-only for authenticated users (non-secret policy values),
-- writes restricted to admins or service_role.
drop policy if exists "app_config_read_authenticated" on public.app_config;
create policy "app_config_read_authenticated"
  on public.app_config for select
  to authenticated
  using (true);

drop policy if exists "app_config_admin_write" on public.app_config;
create policy "app_config_admin_write"
  on public.app_config for all
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- profiles: users read/update only their own row; admins can read all and update verification.
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.is_admin(auth.uid()))
  with check (id = auth.uid() or public.is_admin(auth.uid()));

-- user_roles: users can read ONLY their own roles; admins can read all.
-- NO direct INSERT/UPDATE/DELETE policies for authenticated clients (trusted backend / SQL only).
drop policy if exists "user_roles_select_own_or_admin" on public.user_roles;
create policy "user_roles_select_own_or_admin"
  on public.user_roles for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin(auth.uid()));

-- admin_audit_logs: admins can read; NO direct client writes (trusted backend / service_role only).
drop policy if exists "admin_audit_logs_select_admin" on public.admin_audit_logs;
create policy "admin_audit_logs_select_admin"
  on public.admin_audit_logs for select
  to authenticated
  using (public.is_admin(auth.uid()));
