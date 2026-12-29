# Database Migration Skill Audit & CampusGenie Chatbot Implementation Guide

> **Skill Package:** `Database-Migration.zip`
> **Files Applied:** `SKILL (1).md` (primary workflow), `database-migration.md` (`PROMPT-005`), `TESTING_STANDARDS.md`, and `escalation-workflow.md`
> **Project:** **CampusGenie Assistance** (`c:\CampusGenie`)
> **Date:** 2026-12-29

---

## 1. Skill Standards Applied

Following `SKILL (1).md` and its referenced files:

- **Immutability:** Deployed migrations are treated as immutable — never modified in place. New fixes ship as sequential forward-only migrations.
- **Zero-downtime & short lock discipline (`database-migration.md`):** Wrap DDL changes in transactions with bounded `lock_timeout` and `statement_timeout`. Add CHECK constraints with `NOT VALID` first (metadata-only lock), then `VALIDATE CONSTRAINT` (`SHARE UPDATE EXCLUSIVE`, allowing concurrent reads/writes).
- **Separate schema from backfills:** Keep structural DDL separate from large data migrations; avoid destructive `DROP TABLE` / `TRUNCATE` statements in forward migrations.
- **Mandatory rollback plan:** Maintain explicit down/rollback scripts (stored in `supabase/rollbacks/` so Supabase CLI never auto-runs them as forward migrations) and note backup requirements before production execution.
- **Testing Standards (`TESTING_STANDARDS.md`):** Apply F.I.R.S.T. automated tests (fast, isolated, repeatable, self-validating) for migration safety invariants alongside transactional SQL integration tests (`BEGIN ... ROLLBACK`).
- **Escalation Workflow (`escalation-workflow.md`):** Cap retries at 2 iterations per blocker and document unresolved external requirements honestly (live Supabase SQL execution requires project credentials/SQL Editor).

---

## 2. What Was Earlier (Before the Skill)

An audit of all 7 SQL migrations (`0001`–`0007`), `supabase/tests/rls_isolation_test.sql`, and deployment docs revealed these concrete gaps:

| # | Area | Severity | Earlier State |
| :--- | :--- | :--- | :--- |
| 1 | **Non-blocking constraint changes (`0005`, `0006`, `0007`)** | High | Each migration ran `ALTER TABLE public.usage_logs DROP CONSTRAINT ...` + `ADD CONSTRAINT ...` without `NOT VALID` / `VALIDATE CONSTRAINT`, forcing a full-table validation scan under `ACCESS EXCLUSIVE` lock. |
| 2 | **Lock & statement timeouts (`0001`–`0007`)** | High | No migration set `SET LOCAL lock_timeout` or `SET LOCAL statement_timeout`, meaning DDL blocked on an open transaction could queue live application queries indefinitely. |
| 3 | **Missing rollback (down) scripts** | High | Zero paired rollback SQL scripts existed for `0004`–`0007`, and no database backup reminder existed in `EDGE_FUNCTIONS_DEPLOY.md`. |
| 4 | **Immutability risk (`0001`–`0003`)** | High | `0001`, `0002`, and `0003` had been edited in-place earlier during the `current_user` SECURITY DEFINER bug fix (though `0004` was also added to forward-fix live deployments). Deployed migrations must remain immutable going forward. |
| 5 | **Missing FK support index (`0005`)** | Medium | `chat_messages.image_id` referenced `public.chat_images(id) ON DELETE SET NULL` with no index, causing a sequential scan of `chat_messages` whenever an image was deleted or temporary images expired. |
| 6 | **Missing admin queue partial index (`0002`)** | Low | Pending document reviews queried `share_status = 'pending' AND NOT is_temporary` without a targeted partial index. |
| 7 | **Missing data-integrity CHECK constraints (`0006`, `0007`)** | Medium | `study_attempts` did not enforce `correct_answers + incorrect_answers + unanswered = total_questions`, and `pyq_practice_attempts.exam_year` had no 4-digit year format check (`^(19|20)[0-9]{2}$`). |
| 8 | **Explicit `anon` table revocations (`0005`–`0007`)** | Medium | New tables relied solely on RLS to block `anon`; they lacked explicit `REVOKE ALL ON TABLE ... FROM public, anon` defense-in-depth (and `REVOKE ... FROM authenticated` on server-only `study_tests`). |
| 9 | **Test coverage gap (`rls_isolation_test.sql` & `npm test`)** | High | `rls_isolation_test.sql` only tested `0001`–`0004` (missed `chat_images`, `study_tests`, `study_attempts`, `pyq_practice_attempts`, and constraint checks). There was no automated migration safety test suite in `npm test`. |

---

## 3. What Was Implemented After the Skill

Without mutating any existing migration (`0001`–`0007`), all fixes were delivered forward-only:

### A. Forward-Only Hardening Migration
Created [`supabase/migrations/0008_migration_hardening_indexes.sql`](file:///c:/CampusGenie/supabase/migrations/0008_migration_hardening_indexes.sql):
- Runs inside `BEGIN; ... COMMIT;` with `SET LOCAL lock_timeout = '3s';` and `SET LOCAL statement_timeout = '30s';`.
- Adds partial FK index `idx_chat_messages_image_id` on `public.chat_messages (image_id) WHERE image_id IS NOT NULL`.
- Adds partial queue index `idx_documents_pending_review` on `public.documents (created_at ASC) WHERE share_status = 'pending' AND NOT is_temporary`.
- Adds non-blocking integrity checks using `NOT VALID` followed by `VALIDATE CONSTRAINT`:
  - `study_attempts_counts_sum_check`: `correct_answers + incorrect_answers + unanswered = total_questions`.
  - `pyq_practice_attempts_exam_year_format_check`: `exam_year IS NULL OR exam_year ~ '^(19|20)[0-9]{2}$'`.
- Performs zero-downtime expand/validate on `usage_logs.request_type` via staging constraint `usage_logs_request_type_check_v2` (supporting `'chat'`, `'embed'`, `'planner'`, `'translate'`, `'upload'`, `'image'`, `'study'`, `'pyq'`), validates it non-blockingly, then drops the legacy constraint name.
- Explicitly revokes table privileges from `public, anon` on `chat_images`, `study_attempts`, `study_attempt_answers`, and `pyq_practice_attempts`, and revokes `public, anon, authenticated` on server-only `study_tests` while granting minimum required access to `authenticated`.

### B. Paired Rollback (DOWN) Scripts
Created in `supabase/rollbacks/` (kept outside `supabase/migrations/` so Supabase CLI never auto-applies them):
- [`0004_down.sql`](file:///c:/CampusGenie/supabase/rollbacks/0004_down.sql) — **Safety guard:** intentionally aborts and refuses to revert `0004` because rolling it back would re-introduce the critical `SECURITY DEFINER` privilege-escalation defect. Recommends forward-fix instead.
- [`0005_down.sql`](file:///c:/CampusGenie/supabase/rollbacks/0005_down.sql) — drops image Storage policies, `idx_chat_messages_image_id`, `chat_messages.image_id`, and `chat_images` (with backup warning and bucket retention safety note).
- [`0006_down.sql`](file:///c:/CampusGenie/supabase/rollbacks/0006_down.sql) — drops `study_attempt_answers`, `study_attempts`, and `study_tests` (with backup warning).
- [`0007_down.sql`](file:///c:/CampusGenie/supabase/rollbacks/0007_down.sql) — drops `pyq_practice_attempts` (with backup warning).
- [`0008_down.sql`](file:///c:/CampusGenie/supabase/rollbacks/0008_down.sql) — drops the two new partial indexes, drops the two new CHECK constraints, and safely restores legacy constraint naming without rejecting existing `'image'` / `'study'` / `'pyq'` telemetry rows.

### C. Expanded Integration & Automated Migration Safety Tests
- Updated [`supabase/tests/rls_isolation_test.sql`](file:///c:/CampusGenie/supabase/tests/rls_isolation_test.sql) (still wrapped in `BEGIN ... ROLLBACK`) to additionally test:
  - `study_attempts_counts_sum_check` rejects mismatched totals (`check_violation`).
  - `pyq_practice_attempts_exam_year_format_check` rejects `'not-a-year'` (`check_violation`).
  - Student A cannot read Student B's `chat_images`, `study_attempts`, or `pyq_practice_attempts`.
  - Student A gets `insufficient_privilege` when attempting to read `study_tests` directly.
- Created [`supabase/tests/migrations.test.mjs`](file:///c:/CampusGenie/supabase/tests/migrations.test.mjs) (8 automated F.I.R.S.T. unit/static tests wired into `package.json` `npm test`):
  1. Strict sequential migration numbering (`0001`–`0008`, no gaps/duplicates).
  2. Every created `public.*` table enables Row Level Security.
  3. Zero executable `current_user` checks in migrations.
  4. Zero destructive `DROP TABLE` / `TRUNCATE TABLE` statements in forward migrations.
  5. `study_tests` has zero client RLS policies.
  6. `0008` contains `lock_timeout`, `statement_timeout`, `idx_chat_messages_image_id`, `NOT VALID`, `VALIDATE CONSTRAINT`, and explicit `REVOKE` on `study_tests`.
  7. Paired rollback scripts (`0004_down.sql`–`0008_down.sql`) exist outside `supabase/migrations/` with `lock_timeout`.
  8. `usage_logs` allowed `request_type` values in `0008` exactly match `supabase/functions/_shared/auth.ts`.

### D. Updated Deployment Sequence & Rollback Docs
Updated [`supabase/functions/EDGE_FUNCTIONS_DEPLOY.md`](file:///c:/CampusGenie/supabase/functions/EDGE_FUNCTIONS_DEPLOY.md) with:
- Pre-migration backup reminder (Supabase Dashboard → Database → Backups).
- Immutability note for deployed migrations (`0001`–`0003`).
- Complete ordered sequence (`0001` → `0008`), `rls_isolation_test.sql` verification step, and `supabase/rollbacks/` reference.

### E. Required Migration Sequence & Rollback Plan
1. **Backup** live Supabase database (`sfhyddgjolqdtybsuuux`).
2. **Apply pending migrations strictly in order** in Supabase Dashboard → SQL Editor:
   - `0004_fix_security_definer_role_check.sql` *(forward-fix for live `0001`–`0003`)*
   - `0005_chat_images.sql`
   - `0006_smart_study_mode.sql`
   - `0007_smart_pyq_analyzer.sql`
   - `0008_migration_hardening_indexes.sql`
3. **Verify** by running `supabase/tests/rls_isolation_test.sql` (confirms `PASS`, rolls back all synthetic rows).
4. **Rollback / Forward-Fix Strategy:**
   - Never roll back `0004` (`0004_down.sql` blocks this); use forward-fix migrations for security logic.
   - If a feature migration (`0005`–`0008`) causes issues before traffic depends on it, run the matching `supabase/rollbacks/000X_down.sql` in reverse order (`0008` → `0007` → `0006` → `0005`) after exporting any newly created rows.
   - Once production student data exists in `chat_images`, `study_attempts`, or `pyq_practice_attempts`, prefer **forward-fix** migrations over destructive drops.

---

## 4. How the Chatbot & Integrated Modules Are Implemented

### High-Level Architecture

```mermaid
flowchart LR
  UI["React 19 + TypeScript + Vite\n(ChatView, Composer, Library,\nSmartStudy, SmartPYQ, Admin)"]
  Worker["On-Device Translation\n(Chrome Translator API /\nLocal NLLB-200 Web Worker)"]
  Auth["Supabase Auth (PKCE)\nEmail/Password + Google OAuth"]
  Edge["14 Supabase Edge Functions\n(Deno + JWT Auth + Rate Limit\n+ Server-side Gemini REST API)"]
  DB["PostgreSQL + pgvector(768)\nRLS on every table\nPrivate Storage buckets"]

  UI --> Worker
  UI --> Auth
  UI --> Edge
  Edge --> DB
  UI -->|"Owner-only RLS reads"| DB
```

### Key Subsystems

1. **Frontend Shell (`src/App.tsx`, `src/components/layout/`):**
   - React 19 + TypeScript 5.8 + Vite 6 + Tailwind CSS v4.
   - Lazy-loaded routes: `/` & `/chat/:conversationId` (chat), `/library` (document management & preview), `/study` (Smart Study Mode), `/pyq` (Smart PYQ Analyzer), `/planner` (Study Planner), `/events` (Campus Events), `/settings` (theme/preferences), `/admin` (Admin Console).
   - Safe Markdown rendering via `MarkdownRenderer.tsx` (`skipHtml` + strict `https:`/`http:`/`mailto:` URL allowlist).
   - Admin sidebar hides student-only study tools (`/planner`, `/study`, `/pyq`).

2. **Authentication & Authorization (`src/components/auth/`, `0001`–`0004`):**
   - Supabase Auth PKCE flow; signup trigger `handle_new_user()` always assigns `role = 'student'` and ignores client metadata.
   - `college_verification_status` controls access to institutional shared documents via `can_access_shared_resources()`.
   - Privileged triggers (`protect_profile_privileged_fields`, `protect_document_privileged_fields`) check `request.jwt.claim.role` / `auth.role()` and `session_user` — never `current_user`.

3. **RAG Document Pipeline (`upload-document`, `process-document`, `delete-document`, `cleanup-temporary`):**
   - Private bucket `campus-documents` (20 MB cap, PDF/DOCX/TXT/MD).
   - `_shared/extraction.ts` extracts text safely with DOCX zip-bomb/page/char caps; `_shared/chunking.ts` creates overlapping chunks with real provenance (no fake page numbers for TXT/MD/DOCX).
   - `_shared/gemini.ts` embeds chunks server-side (`gemini-embedding-001`, 768 dimensions) into `document_chunks.embedding` (HNSW cosine index).
   - Sharing workflow: students request sharing (`request-document-sharing`); admins approve/reject (`review-document`) with audit logging in `admin_audit_logs`.

4. **Grounded RAG Chatbot (`chat` Edge Function + `ChatView` / `MessageBubble`):**
   - Fast-path out-of-scope filter (`isClearlyOutOfScope`) returns exact fallback: `"This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents."`
   - Calls `auth.userClient.rpc('match_document_chunks', ...)` enforcing RLS inside PostgreSQL (`own private` OR `verified + approved + ready shared`).
   - Wraps retrieved passages inside `<UNTRUSTED_DOCUMENT_CHUNK>` with delimiter escaping (`sanitizeUntrustedChunkText`) against indirect prompt injection.
   - Calls server-side Gemini REST API with JSON schema `{ status, answer, usedChunkRefs }`, sanitizes output (`sanitizeModelAnswer`), and re-verifies every citation against trusted DB `refMap` (`buildVerifiedCitations`). Missing evidence or zero verified citations forces exact fallback: `"I couldn't find this information in the available documents."`
   - Temporary Chat keeps messages unpersisted and cleans up temporary uploads via `cleanup-temporary`.

5. **Image Upload & Understanding (`analyze-image` Edge Function + `0005`):**
   - Completely separate private bucket `campus-images` (10 MB cap, JPG/JPEG/PNG/WEBP magic-byte verified).
   - Owner-only RLS on `chat_images` and `storage.objects`; images are never mixed into `document_chunks`.
   - `generateWithImage()` sends inline base64 image to Gemini Vision with a 45s timeout and grounded OCR/diagram instructions.

6. **100% On-Device Indian Language Translation (`src/lib/onDeviceTranslation.ts`, `src/workers/nllbTranslation.worker.ts`):**
   - Supports 11 languages in native scripts (English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Urdu RTL).
   - Never sends text to Gemini or any cloud translation API. Uses Chrome built-in `window.Translator` where supported (`en, hi, kn, te, ta, mr, bn`), falling back to a lazy-loaded local NLLB-200 Web Worker (WebGPU auto-detect with WASM fallback, `num_beams: 1`, micro-batching, dynamic token cap).
   - `markdownPreserver.ts` masks code blocks, inline code, and URLs, batches and deduplicates segments, caches translations, and always preserves the original English answer (`Show original`).

7. **Smart Study Mode (`smart-study` Edge Function + `0006` + `SmartStudyView`):**
   - Pre-seeds BCA subjects (`Python – SEPBCADSCT 3.3`, `Advanced Java – SEPBCADSCT 3.4`, `Operating System – SEPBCADSCT 3.5`) + uploaded `Syllabus` documents with real headings only.
   - Actions: `list_subjects_and_topics`, `explain_topic`, `generate_mcqs` (`preview` or server-stored `test`), `submit_test`, `revision_notes`.
   - Answer keys live in `study_tests` with zero client RLS policies; `stripMcqAnswers()` removes keys before sending tests; `submit_test` performs atomic conditional update (`submitted_at IS NULL`) preventing duplicate submissions (`409 Conflict`) and grades strictly server-side.
   - `studyMetrics.ts` computes `Strong` (`>= 80%`), `Needs Improvement` (`50%–79%`), `Weak` (`< 50%`), or `Insufficient attempts` (`< 3` questions).

8. **Smart PYQ Analyzer (`smart-pyq` Edge Function + `0007` + `SmartPyqView`):**
   - Detects PYQ documents (`category = 'Question Papers'` or explicit `pyq` / `previous year` / `question paper` filenames), supporting multi-subject Markdown files (e.g., `pyq.md`).
   - Deterministically extracts real questions, years (never invented), marks, and sections; distinguishes **Exact Repeat** vs **Similar Question**; computes topic frequencies, year-wise patterns, and transparent importance labels with the required non-guarantee disclaimer.
   - `evaluate_answer` isolates both `<UNTRUSTED_DOCUMENT_CHUNK>` and `<UNTRUSTED_STUDENT_ANSWER>`, returns AI-generated grounded feedback (`Good Answer` / `Partially Complete` / `Needs Improvement` / `Unable to Evaluate`) — never official university marks — and stores attempts in `pyq_practice_attempts`.
   - Reuses Smart Study Mode directly via router state handoff (`/study`) instead of duplicating quiz or revision-note code.

---

## 5. Verification Results (Local)

All automated checks passed on 2026-12-29 after implementing migration `0008`, rollbacks `0004_down.sql`–`0008_down.sql`, updated `rls_isolation_test.sql`, and `migrations.test.mjs`:

| Command | Result | Summary |
| :--- | :--- | :--- |
| `npm test` | **PASS (`EXIT=0`)** | **41/41 passed** (includes 8 new migration safety tests in `migrations.test.mjs`) |
| `npm run typecheck` | **PASS (`EXIT=0`)** | 0 TypeScript errors |
| `npm run lint` | **PASS (`EXIT=0`)** | 0 ESLint errors/warnings |
| `npm run build` | **PASS (`EXIT=0`)** | Clean Vite production build (`dist/` generated) |

### Honest Live-Deployment Status
- **Verified locally:** SQL migration static invariants, RLS policy presence, zero `current_user` defects, zero destructive forward DDL, rollback script completeness, `usage_logs` type sync, TypeScript, ESLint, and Vite build.
- **Not yet executed live (requires Supabase SQL Editor / CLI):** Running `0004`–`0008` against `sfhyddgjolqdtybsuuux`, executing the updated `supabase/tests/rls_isolation_test.sql` dry run on live PostgreSQL, testing rollback scripts on a staging DB copy, and deploying `smart-study` and `smart-pyq` Edge Functions.
