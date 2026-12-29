# Testing & QA Skill Report & CampusGenie Chatbot Implementation Guide

> **Skill Package:** `Testing_and_QA.zip`
> **Files Applied:** `SKILL.md` (core workflow), `01-testing-strategy.md`, `02-test-pyramid-and-feedback-loops.md`, `03-unit-tests.md`, `04-test-doubles.md`, `05-integration-and-larger-tests.md`, `06-ci-cd-quality-gates.md`, `07-checklists-and-templates.md`, and `data-infrastructure-and-recovery-checks.md`
> **Project:** **CampusGenie Assistance** (`c:\CampusGenie`)
> **Date:** 2026-12-29

---

## 1. Skill Principles Applied

- **Risk-first QA (`01-testing-strategy.md`):** Start from user-visible behavior, price of failure, and deterministic contracts — not tool buzzwords or vanity coverage targets.
- **Smallest reliable check (`02-test-pyramid-and-feedback-loops.md`):** Keep unit/contract checks fast, hermetic, and zero-network in presubmit; reserve staging/RC for live DB, Storage, Edge Functions, and browser translation checks.
- **Behavior & public API testing (`03-unit-tests.md`, `04-test-doubles.md`):** Exercise public functions directly (`validateImageFile`, `buildContextPrompt`, `buildPyqAnalysisReport`, `computeStudyDashboardMetrics`) without mocking the system under test or relying on private internals.
- **Staged CI/CD gates (`06-ci-cd-quality-gates.md`):** Add a real presubmit GitHub Actions workflow running hermetic tests, typecheck, lint, and production build.
- **LLM / Vision Boundary (`SKILL.md`):** Classic deterministic tests verify our *deterministic guardrails* (fallback strings, citation verification, prompt-injection escaping, upload limits, SQL RLS, test scoring, privacy boundaries); nondeterministic Gemini answer quality requires live/human evaluation in staging rather than pretending unit tests cover model quality.

---

## 2. What Was Earlier (Before the Skill)

| # | Gap / Risk | Severity | Earlier State |
| :--- | :--- | :--- | :--- |
| 1 | **No CI/CD presubmit workflow** | High | `.github/` contained only `CODEOWNERS` — no `.github/workflows/ci.yml` to automatically block broken PRs on `test`, `typecheck`, `lint`, or `build`. |
| 2 | **Manual-only security & privacy regression checks** | High | `QA_CHECKLIST.md` items #2 and #3 (no hardcoded secrets, no `dangerouslySetInnerHTML`/`innerHTML`/`eval`) were verified manually once, not enforced automatically in `npm test`. |
| 3 | **No automated Edge Function auth/CORS contract check** | High | Nothing verified that every Edge Function folder under `supabase/functions/` implemented `handleCorsPreflight()` and `requireAuth()`. |
| 4 | **No automated on-device translation privacy guard** | Medium | Nothing continuously guarded against accidentally calling Gemini or Google Translate cloud APIs inside `src/lib/onDeviceTranslation.ts`, `src/lib/markdownPreserver.ts`, or `src/workers/nllbTranslation.worker.ts`. |
| 5 | **Untested public API boundaries** | Medium | `validateImageFile()` (`10 MB + 1`, empty, header spoof, MIME mismatch), `buildContextPrompt()` (`maxContextChars` budget & contiguous refs), frontend↔backend fallback-string parity, and empty-input zero-NaN resilience lacked dedicated automated assertions. |
| 6 | **No coverage diagnostic command** | Low | `package.json` had no `test:coverage` script to spot untested branches or dead code paths. |
| 7 | **Outdated `QA_CHECKLIST.md`** | Medium | Still listed only the initial 20 Stage-12 items; omitted Image Upload, On-Device Translation, Smart Study Mode, Smart PYQ Analyzer, migrations `0004`–`0008`, CI gates, and recovery drill checks. |

---

## 3. What Was Implemented After the Skill

### A. New Presubmit Quality Gate & Edge-Contract Test Suite
Created [`supabase/tests/qa_quality_gates.test.mjs`](file:///c:/CampusGenie/supabase/tests/qa_quality_gates.test.mjs) (8 new hermetic tests):
1. Scans `src/` to block hardcoded secrets (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AIza...`, `sb_secret_...`).
2. Scans `src/` to block unsafe DOM/code sinks (`dangerouslySetInnerHTML`, `.innerHTML =`, `document.write(`, `eval(`, `new Function(`).
3. Verifies all **14** Edge Functions under `supabase/functions/*/index.ts` exist and enforce `handleCorsPreflight()` + `requireAuth()`.
4. Verifies zero cloud translation endpoints exist in `onDeviceTranslation.ts`, `markdownPreserver.ts`, or `nllbTranslation.worker.ts`.
5. Verifies exact `EXACT_NOT_FOUND_MESSAGE` and `EXACT_OUT_OF_SCOPE_MESSAGE` match identically between `src/lib/constants.ts` and `supabase/functions/_shared/rag.ts`.
6. Tests `validateImageFile()` public API directly with real Web `File` objects (valid JPEG, 0-byte empty, `10 MB + 1 byte`, spoofed `.jpg` with PNG header, MIME mismatch).
7. Tests `buildContextPrompt()` enforces `maxContextChars` budget and assigns contiguous `C1..Cn` refs without leaking out-of-budget chunks.
8. Tests empty-input resilience (`computeStudyDashboardMetrics([])`, `buildPyqAnalysisReport([])`) with zero `NaN` values.

### B. GitHub Actions CI Presubmit Pipeline
Created [`.github/workflows/ci.yml`](file:///c:/CampusGenie/.github/workflows/ci.yml):
- Triggers on `pull_request` and `push` to `main`/`master` with least-privilege `permissions: contents: read`.
- Uses Node.js 24 with npm cache and runs `npm ci`, `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` inside a 10-minute timeout (zero secrets required — completely hermetic).

### C. Built-in Coverage Diagnostic Script
Updated [`package.json`](file:///c:/CampusGenie/package.json):
- Added `supabase/tests/qa_quality_gates.test.mjs` to `npm test`.
- Added `"test:coverage"` using Node 24's native `--experimental-test-coverage` (zero new dependencies).

### D. Upgraded Risk-Based QA Checklist
Rewrote [`QA_CHECKLIST.md`](file:///c:/CampusGenie/QA_CHECKLIST.md) covering:
- **13 automated presubmit checks** (all passing in CI/local).
- **10 live staging / release-candidate checks** (Auth/OAuth, `0004`–`0008` + `rls_isolation_test.sql`, PDF/DOCX ingestion, live RAG & prompt-injection test, Image Upload, On-Device Translation in real browsers, Smart Study Mode pre-submit key check & `409` duplicate submit, Smart PYQ Analyzer with `pyq.md`, Admin Console, and staging rollback drill).
- **Ownership, telemetry, and flaky-test policy** (`CODEOWNERS`, `usage_logs`, `admin_audit_logs`, `user_feedback`).

### E. Measured Verification & Coverage Results (2026-12-29)

| Command | Result | Summary |
| :--- | :--- | :--- |
| `npm run test:coverage` | **PASS (`EXIT=0`)** | **49/49 passed in 373.9 ms** (0 failed, 0 skipped, 0 network calls) |
| `npm run typecheck` | **PASS (`EXIT=0`)** | 0 TypeScript errors |
| `npm run lint` | **PASS (`EXIT=0`)** | 0 ESLint errors/warnings |
| `npm run build` | **PASS (`EXIT=0`)** | Clean Vite production build (`dist/` generated in 13.83 s) |

**Line / Branch / Function Coverage (pure logic & validation modules measured by Node 24):**

| File | Line % | Branch % | Function % |
| :--- | :---: | :---: | :---: |
| `src/lib/imageValidation.ts` | 92.42% | 86.21% | 100.00% |
| `src/lib/indianLanguages.ts` | 93.55% | 100.00% | 0.00% *(data constants)* |
| `src/lib/markdownPreserver.ts` | 96.00% | 87.10% | 100.00% |
| `src/lib/studyMetrics.ts` | 99.32% | 80.77% | 100.00% |
| `supabase/functions/_shared/chunking.ts` | 91.49% | 76.47% | 77.78% |
| `supabase/functions/_shared/pyq.ts` | 97.15% | 78.71% | 100.00% |
| `supabase/functions/_shared/rag.ts` | 87.55% | 93.02% | 81.82% |
| `supabase/functions/_shared/study.ts` | 100.00% | 72.73% | 100.00% |
| **All tested files** | **95.20%** | **80.95%** | **94.05%** |

*(Note: React UI components and live Supabase/Gemini handlers are intentionally verified at staging/browser level rather than mocked heavily in unit tests, per `04-test-doubles.md` and `SKILL.md`.)*

---

## 4. Risk-to-Layer Test Pyramid & CI Stage Matrix

```yaml
presubmit_hermetic (GitHub Actions + local, < 1 min, blocking):
  - static: TypeScript (tsc --noEmit), ESLint, secret scan, unsafe DOM scan, Edge auth/CORS contract
  - unit: extraction/chunking, RAG fallback & citation gating, prompt injection, image validation,
          on-device markdown preserver, Smart Study validation/scoring/metrics, Smart PYQ parser/analyzer
  - migration_safety: sequential numbering, RLS on every table, zero current_user, zero DROP TABLE,
                      lock_timeout/NOT VALID/VALIDATE, paired rollback scripts, usage_logs sync
  - build: tsc -b && vite build

staging_release_candidate (manual + SQL Editor, pre-release):
  - integration: supabase/tests/rls_isolation_test.sql (BEGIN ... ROLLBACK across 0001-0008)
  - live_rag_eval: demo_data/ docs + prompt injection test against real Gemini API
  - live_features: Image Upload (JPG/PNG/WEBP), Smart Study (409 double submit & hidden answer key),
                   Smart PYQ (pyq.md upload + /study handoff), Admin approval/events
  - browser_compat: Chrome built-in Translator vs NLLB-200 Web Worker offline test
  - recovery_drill: DB backup + staging rollback verification

production_feedback (post-release):
  - telemetry: usage_logs (8 request types) + admin_audit_logs + user_feedback ratings
  - incident_loop: every real bug becomes a small deterministic regression test in npm test
```

---

## 5. How the Chatbot Is Implemented

1. **Client (`src/App.tsx`, `src/components/chat/`):**
   - React 19 + TypeScript 5.8 + Vite 6 + Tailwind CSS v4 with lazy-loaded views (`/`, `/chat/:id`, `/library`, `/study`, `/pyq`, `/planner`, `/events`, `/settings`, `/admin`).
   - `ChatView`, `Composer` (text + voice + JPG/JPEG/PNG/WEBP image preview/remove + document upload trigger), and `MessageBubble` (`MarkdownRenderer` with `skipHtml` + URL allowlist, clickable citation chips opening `DocumentPreviewModal`, inline feedback form, local translation toggle preserving original English).
2. **Auth & Isolation (`supabase/migrations/0001`–`0008`):**
   - Supabase Auth PKCE (email/password + Google OAuth). Signup trigger always assigns `student`.
   - Every table enables RLS; `0004` fixed `SECURITY DEFINER` role checks and revoked `anon` RPC access; `0008` added `lock_timeout`, `NOT VALID`/`VALIDATE` constraints, FK/pending-review partial indexes, and explicit table `REVOKE`s.
3. **Document RAG Pipeline (`upload-document`, `process-document`, `chat`):**
   - Private `campus-documents` bucket (20 MB, PDF/DOCX/TXT/MD).
   - Server-side extraction & overlap chunking → Gemini embeddings (`vector(768)` HNSW index).
   - `chat` runs out-of-scope fast-path → `match_document_chunks` RPC under caller JWT (RLS enforced) → wraps chunks in `<UNTRUSTED_DOCUMENT_CHUNK>` → server-side Gemini JSON generation → sanitizes output & re-verifies every citation against DB `refMap` → enforces exact fallback strings when evidence is absent.
4. **Image Upload & Understanding (`analyze-image`, `0005`):**
   - Separate private `campus-images` bucket (10 MB, JPG/PNG/WEBP magic-byte verified), owner-only RLS, never mixed with RAG chunks. Server-side Gemini Vision with 45s timeout.
5. **100% On-Device Indian Language Translation (`onDeviceTranslation.ts`, `nllbTranslation.worker.ts`):**
   - 11 Indian languages in native scripts (incl. RTL Urdu). Chrome built-in `window.Translator` (`en, hi, kn, te, ta, mr, bn`) with lazy local NLLB-200 Web Worker fallback (WebGPU auto-detect + WASM fallback). Never sends text to cloud translation APIs.
6. **Smart Study Mode (`smart-study`, `0006`) & Smart PYQ Analyzer (`smart-pyq`, `0007`):**
   - Smart Study: BCA subject seeds (`Python`, `Advanced Java`, `Operating System`) + syllabus docs, RAG explanations, strict MCQ generation, server-only `study_tests` answer keys (zero client RLS policies), atomic double-submit prevention (`409`), revision notes (copy/download `.md`), and real weak-topic dashboard.
   - Smart PYQ Analyzer: parses authorized `Question Papers` / `pyq.md` without inventing years, separates exact vs similar repeats, computes topic frequency & year-wise patterns, provides AI-generated descriptive feedback (never official marks), and hands off directly to Smart Study Mode via `/study` router state.
