# CampusGenie Assistance — Final QA Checklist & Quality Gates

Updated following the **Testing and QA** skill (`01`–`07`, `data-infrastructure-and-recovery-checks.md`).

## 1. Automated Presubmit Checks (Local & CI `.github/workflows/ci.yml`)

| # | Area | Verification | Stage | Status |
|---|---|---|---|---|
| 1 | Secret exposure | Scans `src/` for `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AIza...`, `sb_secret_...` | Presubmit | PASS (`qa_quality_gates.test.mjs`) |
| 2 | Unsafe DOM sinks | Scans `src/` for `dangerouslySetInnerHTML`, `.innerHTML=`, `document.write`, `eval`, `new Function` | Presubmit | PASS (`qa_quality_gates.test.mjs`) |
| 3 | Edge Function auth contract | Confirms all 14 functions call `handleCorsPreflight` + `requireAuth` | Presubmit | PASS (`qa_quality_gates.test.mjs`) |
| 4 | On-device translation privacy | Confirms zero cloud translation endpoints in local translation modules | Presubmit | PASS (`qa_quality_gates.test.mjs`) |
| 5 | Exact fallback consistency | Matches `EXACT_NOT_FOUND_MESSAGE` & `EXACT_OUT_OF_SCOPE_MESSAGE` across FE & BE | Presubmit | PASS (`qa_quality_gates.test.mjs`) |
| 6 | TXT/MD/DOCX extraction & chunking | Real headings preserved, zero fake page numbers, binary rejected, overlap intact | Presubmit | PASS (`chunking.test.mjs`) |
| 7 | Image upload boundaries | Magic bytes, empty, `10 MB + 1`, spoofed extension, MIME mismatch | Presubmit | PASS (`image_and_translation.test.mjs`, `qa_quality_gates.test.mjs`) |
| 8 | RAG grounding, citations & budget | DB-only citations, prompt-injection escaping, `maxContextChars` budget, conflict retention | Presubmit | PASS (`rag.test.mjs`, `security_and_safety.test.mjs`, `qa_quality_gates.test.mjs`) |
| 9 | Smart Study Mode | Subject seeds, real headings, MCQ validation/dedupe, answer stripping, server scoring, weak-topic thresholds | Presubmit | PASS (`smart_study.test.mjs`) |
| 10 | Smart PYQ Analyzer | Document filter, multi-subject extraction, missing-year safety, exact vs similar, topic freq, year-wise | Presubmit | PASS (`smart_pyq.test.mjs`) |
| 11 | DB migrations & rollbacks | Sequential `0001`–`0008`, RLS enabled, zero `current_user`, zero destructive DDL, `0004_down`–`0008_down`, `usage_logs` sync | Presubmit | PASS (`migrations.test.mjs`) |
| 12 | Empty-state resilience | Zero-NaN dashboard metrics & empty PYQ report | Presubmit | PASS (`qa_quality_gates.test.mjs`) |
| 13 | Typecheck, lint, build | `npm run typecheck`, `npm run lint`, `npm run build` | Presubmit | PASS (exit 0) |

## 2. Live Staging / Release-Candidate Checks (Manual + Transactional SQL)

| # | Area | Verification | Stage | Status |
|---|---|---|---|---|
| 14 | Auth & Google OAuth | Email/password sign-in/up, Google PKCE callback, session expiry, sign-out token rotation | RC / Staging | PENDING (live Supabase) |
| 15 | RLS & hardening (`0001`–`0008`) | Apply `0004`–`0008`, run `supabase/tests/rls_isolation_test.sql` (`BEGIN ... ROLLBACK`) | RC / Staging | PENDING (live Supabase) |
| 16 | File upload & PDF/DOCX ingestion | Deploy `upload-document` + `process-document`, verify <=20 MB & SHA-256 duplicate check | RC / Staging | PENDING (deploy functions) |
| 17 | Live RAG chatbot & tuning | Deploy `chat` with `GEMINI_API_KEY`, test `demo_data/` including prompt-injection file | RC / Staging | PENDING (deploy functions) |
| 18 | Live Image Upload & Understanding | Deploy `analyze-image`, test JPG/PNG/WEBP notice & timetable + cross-student denial | RC / Staging | PENDING (deploy functions) |
| 19 | On-device translation (browser) | Test Chrome built-in (`hi, kn, te, ta, mr, bn`) & NLLB worker (`ml, gu, pa, ur`), offline check | RC / Staging | PENDING (manual browser QA) |
| 20 | Live Smart Study Mode | Deploy `smart-study`, verify no answer keys in network payload pre-submit, `409` duplicate submit | RC / Staging | PENDING (deploy functions) |
| 21 | Live Smart PYQ Analyzer | Upload `pyq.md` under `Question Papers`, deploy `smart-pyq`, test AI evaluation & `/study` handoff | RC / Staging | PENDING (deploy functions) |
| 22 | Admin review & events | Approve/reject/revoke docs, publish/unpublish events, confirm student tools hidden for admin | RC / Staging | PENDING (live Supabase) |
| 23 | Recovery & rollback drill | Back up DB before `0004`–`0008`; confirm `supabase/rollbacks/*_down.sql` on staging copy | RC / Staging | PENDING (staging DB) |

## 3. Production Feedback & Ownership
- **CI gate owner:** Repository maintainers (`.github/CODEOWNERS`).
- **Telemetry:** `usage_logs` (`chat`, `embed`, `planner`, `translate`, `upload`, `image`, `study`, `pyq`) + `admin_audit_logs` + `user_feedback`.
- **Flaky test policy:** Presubmit tests are 100% hermetic (no network, no shared DB, no live LLM calls). Any flaky test must be fixed or quarantined with an owner within 1 sprint — never left blocking silently.
