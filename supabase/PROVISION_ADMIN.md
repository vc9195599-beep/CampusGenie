# Supabase Auth & Trusted Admin Provisioning

## 1. Client Environment Setup
Copy `.env.example` to `.env.local` and fill in your **public** Supabase values:
```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
```
Never place `GEMINI_API_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` or any `VITE_*` variable.

## 2. Apply Initial Migration
Run [0001_auth_profiles_roles.sql](file:///c:/CampusGenie/supabase/migrations/0001_auth_profiles_roles.sql) in the Supabase SQL Editor (or via `npx supabase db push` once linked).

## 3. Configure Google Sign-In
1. In **Google Cloud Console**, create an OAuth 2.0 Client ID (Web application).
2. Add your Supabase callback URL: `https://<your-project-ref>.supabase.co/auth/v1/callback`.
3. In **Supabase Dashboard → Authentication → Providers → Google**, enable Google and paste your Client ID & Client Secret.
4. In **Authentication → URL Configuration**, set:
   - Site URL: `http://localhost:5173` (update for production)
   - Additional Redirect URLs: `http://localhost:5173/auth/callback` (and your production `/auth/callback` URL)

## 4. Provision the First Admin (Trusted-Only)
Public signup **cannot** create an admin account. After registering your admin account normally:

```sql
-- Run in Supabase SQL Editor (trusted admin database session only)
insert into public.user_roles (user_id, role, assigned_by)
select id, 'admin', id
from auth.users
where email = 'YOUR_ADMIN_EMAIL_HERE'
on conflict (user_id, role) do nothing;

update public.profiles
set college_verification_status = 'verified'
where email = 'YOUR_ADMIN_EMAIL_HERE';

insert into public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
select id, 'bootstrap_admin_assigned', 'user', id::text, '{"method":"manual_sql"}'::jsonb
from auth.users
where email = 'YOUR_ADMIN_EMAIL_HERE';
```

## 5. Configure College Verification Policy (Optional)
Verification is **not** hardcoded to any email domain. By default `require_college_verification` is `true` and `verified_email_domains` is `[]` (so new users start `unverified`).

To allow automatic domain-based verification for confirmed emails:
```sql
update public.app_config
set value = '["your-college-domain.edu"]'::jsonb
where key = 'verified_email_domains';
```
Or keep `verified_email_domains` empty and verify individual users manually / via an admin backend action:
```sql
update public.profiles
set college_verification_status = 'verified'
where email = 'student@example.com';
```
