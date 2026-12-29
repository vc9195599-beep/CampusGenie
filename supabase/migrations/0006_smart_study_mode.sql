-- Migration 0006: Smart Study Mode Tables, RLS & Indexes
-- CampusGenie Assistance
--
-- Security invariants:
-- 1. `study_tests` stores server-side MCQ answer keys. Direct client SELECT is DENIED
--    so students cannot inspect correct answers via browser DevTools / REST before submitting.
-- 2. `study_attempts` and `study_attempt_answers` are strictly owner-only SELECT (writes
--    are performed by the trusted `smart-study` Edge Function after server-side grading).
-- 3. `study_attempts.test_id` is UNIQUE to prevent duplicate submissions at the DB layer too.

create table if not exists public.study_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(trim(subject)) between 1 and 180),
  topic text not null check (char_length(trim(topic)) between 1 and 180),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  question_count integer not null check (question_count between 1 and 15),
  questions jsonb not null,
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_tests_user_created
  on public.study_tests (user_id, created_at desc);

alter table public.study_tests enable row level security;
-- Intentionally NO client SELECT/INSERT/UPDATE/DELETE policies on `study_tests`
-- so unsubmitted answer keys can never be queried directly by clients.

create table if not exists public.study_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  test_id uuid unique references public.study_tests(id) on delete set null,
  subject text not null check (char_length(trim(subject)) between 1 and 180),
  topic text not null check (char_length(trim(topic)) between 1 and 180),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  total_questions integer not null check (total_questions > 0 and total_questions <= 15),
  correct_answers integer not null check (correct_answers >= 0),
  incorrect_answers integer not null check (incorrect_answers >= 0),
  unanswered integer not null check (unanswered >= 0),
  score_percentage numeric(5, 2) not null check (score_percentage >= 0 and score_percentage <= 100),
  created_at timestamptz not null default now()
);

create index if not exists idx_study_attempts_user_created
  on public.study_attempts (user_id, created_at desc);
create index if not exists idx_study_attempts_user_subject_topic
  on public.study_attempts (user_id, subject, topic);

alter table public.study_attempts enable row level security;

drop policy if exists "study_attempts_select_own" on public.study_attempts;
create policy "study_attempts_select_own"
  on public.study_attempts for select
  to authenticated
  using (user_id = auth.uid());

create table if not exists public.study_attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.study_attempts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id text not null,
  question_text text not null,
  options jsonb not null default '[]'::jsonb,
  selected_answer text,
  correct_answer text not null,
  is_correct boolean not null,
  explanation text not null default '',
  citation jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_attempt_answers_attempt
  on public.study_attempt_answers (attempt_id);
create index if not exists idx_study_attempt_answers_user
  on public.study_attempt_answers (user_id);

alter table public.study_attempt_answers enable row level security;

drop policy if exists "study_attempt_answers_select_own" on public.study_attempt_answers;
create policy "study_attempt_answers_select_own"
  on public.study_attempt_answers for select
  to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.study_attempts a
      where a.id = attempt_id and a.user_id = auth.uid()
    )
  );

-- Expand usage_logs request_type check to allow 'study' telemetry cleanly
alter table public.usage_logs
  drop constraint if exists usage_logs_request_type_check;
alter table public.usage_logs
  add constraint usage_logs_request_type_check
  check (request_type in ('chat', 'embed', 'planner', 'translate', 'upload', 'image', 'study'));
