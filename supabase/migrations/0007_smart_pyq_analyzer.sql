-- Migration 0007: Smart PYQ Analyzer Practice History & Usage Telemetry
-- CampusGenie Assistance
--
-- Security invariants:
-- 1. `pyq_practice_attempts` stores student descriptive PYQ attempts and AI-generated feedback.
--    RLS is enabled with owner-only SELECT. Writes are performed strictly by the trusted
--    `smart-pyq` Edge Function after auth, rate limiting, and DB-grounded evaluation.
-- 2. Never stores official university marks or private storage URLs.

create table if not exists public.pyq_practice_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(trim(subject)) between 1 and 180),
  topic text not null default 'General' check (char_length(trim(topic)) between 1 and 180),
  question_text text not null check (char_length(trim(question_text)) between 5 and 2000),
  question_type text not null default 'descriptive' check (question_type in ('descriptive', 'mcq')),
  exam_year text,
  student_answer text not null check (char_length(trim(student_answer)) between 1 and 5000),
  evaluation_label text not null check (
    evaluation_label in (
      'Good Answer',
      'Partially Complete',
      'Needs Improvement',
      'Unable to Evaluate'
    )
  ),
  covered_points jsonb not null default '[]'::jsonb,
  missing_points jsonb not null default '[]'::jsonb,
  suggestions text not null default '',
  explanation text not null default '',
  is_ai_generated_feedback boolean not null default true,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_pyq_practice_attempts_user_created
  on public.pyq_practice_attempts (user_id, created_at desc);

alter table public.pyq_practice_attempts enable row level security;

drop policy if exists "pyq_practice_attempts_select_own" on public.pyq_practice_attempts;
create policy "pyq_practice_attempts_select_own"
  on public.pyq_practice_attempts for select
  to authenticated
  using (user_id = auth.uid());

-- Expand usage_logs request_type check to allow 'pyq' telemetry
alter table public.usage_logs
  drop constraint if exists usage_logs_request_type_check;
alter table public.usage_logs
  add constraint usage_logs_request_type_check
  check (request_type in ('chat', 'embed', 'planner', 'translate', 'upload', 'image', 'study', 'pyq'));
