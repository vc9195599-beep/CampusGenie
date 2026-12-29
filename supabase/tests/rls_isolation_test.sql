-- Stage 3 Verification: RLS Isolation & Retrieval Gate Test Script
-- Run in Supabase SQL Editor AFTER applying migrations 0001, 0002, 0003, and 0004.
-- Wrapped in BEGIN ... ROLLBACK so no test rows persist.

begin;

do $$
declare
  _student_a uuid := '11111111-1111-1111-1111-111111111111';
  _student_b uuid := '22222222-2222-2222-2222-222222222222';
  _unverified_c uuid := '33333333-3333-3333-3333-333333333333';
  _admin_d uuid := '44444444-4444-4444-4444-444444444444';

  _doc_a_private uuid;
  _doc_b_private uuid;
  _doc_b_pending uuid;
  _doc_admin_shared_ready uuid;
  _doc_admin_shared_processing uuid;
  _doc_a_temp_expired uuid;
  _conv_b uuid;
  _zero_vec public.vector(768) := array_fill(0.1::float4, array[768])::public.vector(768);
  _count integer;
begin
  -- Seed 4 auth users
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  values
    (_student_a, 'student_a@test.local', now(), '{}', '{"full_name":"Student A","role":"admin"}', 'authenticated', 'authenticated'),
    (_student_b, 'student_b@test.local', now(), '{}', '{"full_name":"Student B"}', 'authenticated', 'authenticated'),
    (_unverified_c, 'unverified_c@test.local', now(), '{}', '{"full_name":"Unverified C"}', 'authenticated', 'authenticated'),
    (_admin_d, 'admin_d@test.local', now(), '{}', '{"full_name":"Admin D"}', 'authenticated', 'authenticated');

  -- Confirm signup trigger ignored metadata role='admin' for Student A
  if exists (select 1 from public.user_roles where user_id = _student_a and role = 'admin') then
    raise exception 'FAIL: Student A self-assigned admin via metadata!';
  end if;

  -- Trusted backend verification + admin assignment
  update public.profiles set college_verification_status = 'verified' where id in (_student_a, _student_b, _admin_d);
  insert into public.user_roles (user_id, role, assigned_by) values (_admin_d, 'admin', _admin_d);

  -- Seed documents (trusted context)
  insert into public.documents (title, category, owner_id, visibility, share_status, file_path, file_type, file_size, file_hash, status, uploaded_by)
  values ('A Private Note', 'Notes', _student_a, 'private', 'not_submitted', _student_a || '/doc1/a.txt', 'txt', 100, repeat('a', 64), 'ready', _student_a)
  returning id into _doc_a_private;

  insert into public.documents (title, category, owner_id, visibility, share_status, file_path, file_type, file_size, file_hash, status, uploaded_by)
  values ('B Private Note', 'Notes', _student_b, 'private', 'not_submitted', _student_b || '/doc2/b.txt', 'txt', 100, repeat('b', 64), 'ready', _student_b)
  returning id into _doc_b_private;

  insert into public.documents (title, category, owner_id, visibility, share_status, file_path, file_type, file_size, file_hash, status, uploaded_by)
  values ('B Pending Share', 'Notes', _student_b, 'private', 'pending', _student_b || '/doc3/bp.txt', 'txt', 100, repeat('c', 64), 'ready', _student_b)
  returning id into _doc_b_pending;

  insert into public.documents (title, category, owner_id, visibility, share_status, file_path, file_type, file_size, file_hash, status, uploaded_by, approved_by, approved_at)
  values ('Official Handbook', 'Handbook', _admin_d, 'shared', 'approved', _admin_d || '/doc4/handbook.txt', 'txt', 200, repeat('d', 64), 'ready', _admin_d, _admin_d, now())
  returning id into _doc_admin_shared_ready;

  insert into public.documents (title, category, owner_id, visibility, share_status, file_path, file_type, file_size, file_hash, status, uploaded_by, approved_by, approved_at)
  values ('Processing Handbook', 'Handbook', _admin_d, 'shared', 'approved', _admin_d || '/doc5/proc.txt', 'txt', 200, repeat('e', 64), 'processing', _admin_d, _admin_d, now())
  returning id into _doc_admin_shared_processing;

  insert into public.documents (title, category, owner_id, visibility, share_status, file_path, file_type, file_size, file_hash, status, is_temporary, expires_at, uploaded_by)
  values ('Expired Temp Note', 'Notes', _student_a, 'private', 'not_submitted', _student_a || '/doc6/temp.txt', 'txt', 50, repeat('f', 64), 'ready', true, now() - interval '5 minutes', _student_a)
  returning id into _doc_a_temp_expired;

  -- Seed chunks for all 6 documents
  insert into public.document_chunks (document_id, content, section_title, chunk_index, embedding)
  values
    (_doc_a_private, 'Student A secret content', 'Section 1', 0, _zero_vec),
    (_doc_b_private, 'Student B secret content', 'Section 1', 0, _zero_vec),
    (_doc_b_pending, 'Student B pending content', 'Section 1', 0, _zero_vec),
    (_doc_admin_shared_ready, 'Verified college rule', 'Attendance', 0, _zero_vec),
    (_doc_admin_shared_processing, 'Still processing rule', 'Draft', 0, _zero_vec),
    (_doc_a_temp_expired, 'Expired temporary content', 'Temp', 0, _zero_vec);

  -- Seed conversation for Student B & draft + published events
  insert into public.conversations (user_id, title) values (_student_b, 'B Secret Chat') returning id into _conv_b;
  insert into public.chat_messages (conversation_id, user_id, role, content) values (_conv_b, _student_b, 'user', 'Private question');

  insert into public.events (title, description, event_date, venue, status, created_by)
  values
    ('Published Event', 'Visible to students', now() + interval '3 days', 'Hall A', 'published', _admin_d),
    ('Draft Event', 'Hidden from students', now() + interval '5 days', 'Hall B', 'draft', _admin_d);

  -- -------------------------------------------------------------------------
  -- Act as Student A (verified)
  -- -------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', _student_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  -- Must NOT see Student B's private or pending doc
  select count(*) into _count from public.documents where id in (_doc_b_private, _doc_b_pending, _doc_admin_shared_processing);
  if _count <> 0 then
    raise exception 'FAIL: Student A saw % unauthorized documents!', _count;
  end if;

  -- Must NOT see Student B's conversation
  select count(*) into _count from public.conversations where id = _conv_b;
  if _count <> 0 then
    raise exception 'FAIL: Student A saw Student B conversation!';
  end if;

  -- Must see ONLY A private + Official Handbook in retrieval (NOT B, NOT pending, NOT processing, NOT expired temp)
  select count(*) into _count from public.match_document_chunks(_zero_vec, 0.5, 20, null, false, null);
  if _count <> 2 then
    raise exception 'FAIL: Student A retrieval returned % chunks (expected 2)!', _count;
  end if;

  -- Selected doc ID pointing to Student B's private doc must return 0
  select count(*) into _count from public.match_document_chunks(_zero_vec, 0.5, 20, array[_doc_b_private], false, null);
  if _count <> 0 then
    raise exception 'FAIL: Selected doc filter widened scope for Student A!';
  end if;

  -- Must see ONLY published events
  select count(*) into _count from public.events;
  if _count <> 1 then
    raise exception 'FAIL: Student A saw % events (expected 1 published)!', _count;
  end if;

  -- Student A must NOT be able to call admin stats RPC
  begin
    perform * from public.get_admin_overview_stats();
    raise exception 'FAIL: Student A executed admin stats RPC!';
  exception when others then
    if sqlerrm not like 'Forbidden:%' then raise; end if;
  end;

  -- Student A must NOT be able to call claim_expired_temporary_documents RPC
  begin
    perform * from public.claim_expired_temporary_documents();
    raise exception 'FAIL: Student A executed claim_expired_temporary_documents RPC!';
  exception when others then
    if sqlerrm not like 'Forbidden:%' then raise; end if;
  end;

  -- Student A must NOT be able to self-change visibility to shared
  begin
    update public.documents set visibility = 'shared' where id = _doc_a_private;
    raise exception 'FAIL: Student A changed document visibility to shared!';
  exception when others then
    if sqlerrm not like 'Forbidden:%' then raise; end if;
  end;

  -- -------------------------------------------------------------------------
  -- Act as Unverified User C
  -- -------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claim.sub', _unverified_c::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  select count(*) into _count from public.documents where id = _doc_admin_shared_ready;
  if _count <> 0 then
    raise exception 'FAIL: Unverified user accessed restricted shared document!';
  end if;

  select count(*) into _count from public.match_document_chunks(_zero_vec, 0.5, 20, null, false, null);
  if _count <> 0 then
    raise exception 'FAIL: Unverified user retrieved shared chunks!';
  end if;

  -- Unverified user must NOT be able to self-verify college_verification_status
  begin
    update public.profiles set college_verification_status = 'verified' where id = _unverified_c;
    raise exception 'FAIL: Unverified user self-verified their profile!';
  exception when others then
    if sqlerrm not like 'Forbidden:%' then raise; end if;
  end;

  -- -------------------------------------------------------------------------
  -- Act as Admin D
  -- -------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claim.sub', _admin_d::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  select count(*) into _count from public.documents where id = _doc_b_pending;
  if _count <> 1 then
    raise exception 'FAIL: Admin could not see pending review document!';
  end if;

  select count(*) into _count from public.events;
  if _count <> 2 then
    raise exception 'FAIL: Admin could not see both draft and published events!';
  end if;

  perform * from public.get_admin_overview_stats();

  -- -------------------------------------------------------------------------
  -- Migrations 0005-0008 Verification: Images, Smart Study, Smart PYQ & Hardening
  -- -------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'service_role', true);

  -- Seed Student B chat image, study test/attempt, and PYQ attempt
  insert into public.chat_images (user_id, file_path, original_name, mime_type, file_size)
  values (_student_b, _student_b || '/img1/notice.png', 'notice.png', 'image/png', 1024);

  insert into public.study_tests (user_id, subject, topic, difficulty, question_count, questions)
  values (_student_b, 'Python – SEPBCADSCT 3.3', 'Loops', 'Easy', 5, '[]'::jsonb);

  insert into public.study_attempts (
    user_id, subject, topic, difficulty, total_questions, correct_answers, incorrect_answers, unanswered, score_percentage
  ) values (_student_b, 'Python – SEPBCADSCT 3.3', 'Loops', 'Easy', 5, 3, 2, 0, 60.00);

  insert into public.pyq_practice_attempts (
    user_id, subject, topic, question_text, exam_year, student_answer, evaluation_label
  ) values (_student_b, 'Operating System – SEPBCADSCT 3.5', 'CPU Scheduling', 'Explain Round Robin scheduling.', '2024', 'Fixed time quantum.', 'Partially Complete');

  -- Verify 0008 CHECK constraint rejects mismatched study_attempts counts
  begin
    insert into public.study_attempts (
      user_id, subject, topic, difficulty, total_questions, correct_answers, incorrect_answers, unanswered, score_percentage
    ) values (_student_a, 'Python', 'Loops', 'Easy', 5, 4, 4, 0, 80.00);
    raise exception 'FAIL: study_attempts_counts_sum_check did not reject invalid totals!';
  exception when check_violation then
    null;
  end;

  -- Verify 0008 CHECK constraint rejects non-year string in pyq_practice_attempts.exam_year
  begin
    insert into public.pyq_practice_attempts (
      user_id, subject, topic, question_text, exam_year, student_answer, evaluation_label
    ) values (_student_a, 'Python', 'Loops', 'What is a for loop?', 'not-a-year', 'Repeats block.', 'Good Answer');
    raise exception 'FAIL: pyq_practice_attempts_exam_year_format_check did not reject invalid year!';
  exception when check_violation then
    null;
  end;

  -- Switch to Student A: must NOT see Student B's images, study_tests, study_attempts, or pyq_practice_attempts
  perform set_config('request.jwt.claim.sub', _student_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  select count(*) into _count from public.chat_images where user_id = _student_b;
  if _count <> 0 then
    raise exception 'FAIL: Student A read Student B private chat image!';
  end if;

  begin
    select count(*) into _count from public.study_tests;
    raise exception 'FAIL: Student A read study_tests answer keys directly!';
  exception when insufficient_privilege then
    null;
  end;

  select count(*) into _count from public.study_attempts where user_id = _student_b;
  if _count <> 0 then
    raise exception 'FAIL: Student A read Student B study attempts!';
  end if;

  select count(*) into _count from public.pyq_practice_attempts where user_id = _student_b;
  if _count <> 0 then
    raise exception 'FAIL: Student A read Student B PYQ practice attempts!';
  end if;

  reset role;
  raise notice 'PASS: All RLS isolation, verification gate, retrieval gate, admin, image, study, PYQ, and hardening checks passed.';
end $$;

rollback;
