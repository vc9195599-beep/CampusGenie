# CampusGenie Assistance — Security Audit Report & Chatbot Implementation Guide

> **Skill applied:** `Security_Audit.zip` (`SKILL.md` + targeted companions: `ATTACK-CLASSES.md`, `AI-AND-LLM.md`, `DATA-ISOLATION-AND-LIFECYCLE.md`, `CLIENT-SIDE.md`, `CLOUD-AND-DEPLOYMENT.md`, `WEB-PROTOCOL-AND-AUTH.md`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md`, and `VALIDATION-AND-REPORTING.md`).
>
> **Audit posture:** Defensive, source-first review with bounded local verification (unit/security tests, TypeScript check, ESLint, production build, and static scans). Zero secrets are disclosed in this document.

---

## 1. What Was Earlier (Pre-Audit Baseline)

Before running the Security Audit skill, the core CampusGenie Assistance application (Stages 0–12) already had strong foundations:
- React 19 + TypeScript + Vite + Tailwind CSS chat-first client with zero `GEMINI_API_KEY` or `service_role` keys in `src/` or `dist/`.
- Supabase Auth (email/password + Google OAuth PKCE), RLS enabled on all 14 tables, private `campus-documents` Storage bucket, and signup trigger forcing `role = 'student'`.
- 11 Supabase Edge Functions and `pgvector` (`vector(768)`) retrieval RPC (`match_document_chunks`).
- `MarkdownRenderer` using `skipHtml` + URL protocol allowlisting.
- Initial prompt-injection tag escaping and output HTML stripping in `rag.ts`.

### Gaps & Findings Identified by the Security Audit Skill

| ID | Severity | Skill Domain | What Was Earlier |
|---|---|---|---|
| **SA-01** | **Critical** | `DATA-ISOLATION-AND-LIFECYCLE.md` / `WEB-PROTOCOL-AND-AUTH.md` | Migrations `0001`–`0003` checked `current_user in ('postgres', 'supabase_admin')` inside `SECURITY DEFINER` functions (where `current_user` is always the owner `'postgres'`), allowing non-admins to bypass trigger checks. Privileged RPCs also lacked explicit `REVOKE ALL ... FROM anon`. Confirmed live on `rpc/claim_expired_temporary_documents` (`HTTP 200` to publishable key) and in `rls_isolation_test.sql` (Student A updated `visibility = 'shared'`). |
| **SA-02** | **High** | `AI-AND-LLM.md` / `DATA-ISOLATION-AND-LIFECYCLE.md` | `translate-answer` echoed client-supplied `citations` straight back without re-verifying against PostgreSQL under caller RLS, and did not run `sanitizeModelAnswer()` on translated output (policy path parity gap). |
| **SA-03** | **High** | `ATTACK-CLASSES.md` / `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` | `src/hooks/useDocuments.ts` inserted directly into `documents` and uploaded straight to Storage, bypassing the `upload-document` Edge Function's `30 / 10 min` rate limit, `100`-document quota, and server-side naming validation. |
| **SA-04** | **High** | `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` | `supabase/functions/_shared/extraction.ts` unpacked `.docx` ZIP archives via `JSZip` and decoded `word/document.xml` with **no** entry-count cap, uncompressed size cap, PDF page cap, or total extracted-text limit (decompression-bomb risk). |
| **SA-05** | **Medium** | `AI-AND-LLM.md` / `ATTACK-CLASSES.md` | `chat/index.ts` accepted arbitrary `languagePreference` strings up to 16 chars directly into `buildGroundedSystemPrompt()`, lacked `tempSessionToken` format validation, and did not cap raw JSON body size before `req.json()`. |
| **SA-06** | **Medium** | `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` | `process-document/index.ts` had no per-user rate limit (`checkRateLimit`), allowing repeated embedding regeneration of a 1,500-chunk document (paid Gemini spend amplification). |
| **SA-07** | **Medium** | `CLOUD-AND-DEPLOYMENT.md` / `WEB-PROTOCOL-AND-AUTH.md` | `_shared/cors.ts` read `APP_ORIGIN` once at module load instead of per request, and authenticated JSON API responses lacked `Cache-Control: no-store, private` and `X-Frame-Options: DENY`. |
| **SA-08** | **Medium** | `AI-AND-LLM.md` | `planner/index.ts` persisted Gemini JSON straight into `study_plans.plan_data` without strict schema normalization, day-count capping, string sanitization, or server-enforced `disclaimer`. |
| **SA-09** | **Low** | `ATTACK-CLASSES.md` | `request-document-sharing/index.ts` used `adminClient` for the owner's `share_status` update instead of `auth.userClient` (defense-in-depth). |
| **SA-10** | **Low** | `CLIENT-SIDE.md` / `DATA-ISOLATION-AND-LIFECYCLE.md` | `index.html` lacked a `referrer` policy meta tag; signed-URL `<iframe>` and download links lacked `referrerPolicy="no-referrer"`; sign-out cleared chat state but did not reset `isTemporaryChat` or rotate `tempSessionToken`. |

---

## 2. What Was Implemented After Applying the Skills

Every source-level finding above was remediated cleanly without breaking existing functionality:

| Finding | Implemented Fix | Files Changed |
|---|---|---|
| **SA-01** | Replaced `current_user` checks with JWT-claim + `auth.role()` + `session_user` checks inside `SECURITY DEFINER` functions; added explicit `REVOKE ALL ON FUNCTION ... FROM public, anon` + exact `GRANT EXECUTE` on all 7 RPCs; added regression assertions in `rls_isolation_test.sql`. | [0001_auth_profiles_roles.sql](supabase/migrations/0001_auth_profiles_roles.sql), [0002_core_schema_rls_storage.sql](supabase/migrations/0002_core_schema_rls_storage.sql), [0003_retrieval_and_admin_rpcs.sql](supabase/migrations/0003_retrieval_and_admin_rpcs.sql), [0004_fix_security_definer_role_check.sql](supabase/migrations/0004_fix_security_definer_role_check.sql), [rls_isolation_test.sql](supabase/tests/rls_isolation_test.sql) |
| **SA-02** | Re-verifies every `chunkId` in `translate-answer` against `document_chunks` joined with `documents` using **`auth.userClient`** (PostgreSQL RLS), returning only authorized DB provenance metadata; sanitizes `translatedAnswer` via `sanitizeModelAnswer()`. | [translate-answer/index.ts](supabase/functions/translate-answer/index.ts) |
| **SA-03** | Updated `uploadSingleDocument()` to call the `upload-document` Edge Function first (enforcing `30 / 10 min` rate limit, `100`-doc cap, and server-side path sanitization), then uploads via `uploadToSignedUrl()`, rejecting server `4xx/429` errors immediately while keeping RLS fallback only if the function is undeployed. | [useDocuments.ts](src/hooks/useDocuments.ts) |
| **SA-04** | Added `MAX_DOCX_ENTRIES = 500`, `MAX_DOCX_XML_BYTES = 15 MB` (pre-inflate metadata check + post-inflate byte check), `MAX_PDF_PAGES = 200`, and `MAX_TOTAL_EXTRACTED_CHARS = 1,500,000`. | [extraction.ts](supabase/functions/_shared/extraction.ts) |
| **SA-05** | Added `ALLOWED_LANGUAGES` + `normalizeLanguagePreference()` allowlist in `rag.ts` (blocking prompt injection through language code), strict `tempSessionToken` regex validation, and `readBoundedJson()` body-size caps across `chat`, `process-document`, `planner`, and `translate-answer`. Added regression test. | [rag.ts](supabase/functions/_shared/rag.ts), [auth.ts](supabase/functions/_shared/auth.ts), [chat/index.ts](supabase/functions/chat/index.ts), [security_and_safety.test.mjs](supabase/tests/security_and_safety.test.mjs) |
| **SA-06** | Added `embed` support to `checkRateLimit()` and enforced `20 / 10 min` per user in `process-document/index.ts`. | [auth.ts](supabase/functions/_shared/auth.ts), [process-document/index.ts](supabase/functions/process-document/index.ts) |
| **SA-07** | Read `APP_ORIGIN` per request in `cors.ts`, refuse echoing untrusted `Origin` headers, and added `Cache-Control: no-store, private`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff` to all JSON responses. | [cors.ts](supabase/functions/_shared/cors.ts) |
| **SA-08** | Added strict schema normalization, `days.length <= 14`, `hours <= dailyHours`, per-field `sanitizeModelAnswer()` filtering, and constant server-enforced `disclaimer` in `planner/index.ts`. | [planner/index.ts](supabase/functions/planner/index.ts) |
| **SA-09** | Switched `request-document-sharing` update from `adminClient` to `auth.userClient` (defense-in-depth under RLS + trigger). | [request-document-sharing/index.ts](supabase/functions/request-document-sharing/index.ts) |
| **SA-10** | Added `<meta name="referrer" content="strict-origin-when-cross-origin" />`, `referrerPolicy="no-referrer"` on signed-URL PDF `<iframe>` and download links, and reset `isTemporaryChat` + rotated `tempSessionToken` on sign-out. | [index.html](index.html), [DocumentPreviewModal.tsx](src/components/library/DocumentPreviewModal.tsx), [App.tsx](src/App.tsx) |

### Additional UI Update Completed Earlier in Session
- Hid `Study Planner` from the sidebar navigation for `admin` accounts ([Sidebar.tsx](src/components/layout/Sidebar.tsx)).

### Verification Results (Local)
- `npm test`: **16/16 passed** (`chunking.test.mjs`, `rag.test.mjs`, `security_and_safety.test.mjs`)
- `npm run typecheck`: **0 errors**
- `npm run lint`: **0 errors, 0 warnings**
- `npm run build`: **Succeeded** (route-level lazy splitting active)
- Secret & unsafe-DOM audit on `src/` & `dist/`: **0 matches**

### `needs_validation` Items (Require Live Deployment)
Per `SKILL.md` rules, these items cannot be fully confirmed from local source alone and must be verified on your live Supabase/Gemini deployment:
1. **Apply migration `0004` live** and re-run `rls_isolation_test.sql` until it prints `PASS`. Verify unauthenticated REST call to `rpc/claim_expired_temporary_documents` is rejected (`401/403`, NOT `200`).
2. **Deploy all 11 Edge Functions** with `APP_ORIGIN` set strictly to your frontend origin (no wildcard `'*'` in production) and verified Gemini model IDs (`GET /v1beta/models`).
3. **Live PDF/DOCX extraction** via `unpdf` and `jszip` inside Supabase's Deno runtime, plus tuning `RAG_SIMILARITY_THRESHOLD` with `demo_data/`.
4. **Scheduled expiry sweep:** `cleanup-temporary` (`sweepExpired: true`) currently requires an admin JWT; configure an admin-authenticated scheduled job or separate internal cron handler if unattended expired-file sweeps are required (expired rows are already excluded immediately from SQL retrieval by `expires_at > now()`).

---

## 3. How the Chatbot Is Implemented (End-to-End Architecture)

CampusGenie Assistance is a **strictly document-grounded RAG chatbot** — it never fills evidence gaps with Gemini's general world knowledge.

```mermaid
flowchart TD
  U["Browser (React + TS + Tailwind)"] --> A["Supabase Auth (PKCE: Email/Password + Google)"]
  U -->|"Upload (PDF/DOCX/TXT/MD <= 20 MB)"| UP["Edge Function: upload-document"]
  UP --> ST["Private Storage: campus-documents"]
  U -->|"Trigger ingestion"| PR["Edge Function: process-document"]
  PR --> EX["Extract + Zip-bomb/Page Caps (TXT/MD/DOCX/PDF)"]
  EX --> CH["Overlap Chunker (Real page or section, never fake pages)"]
  CH --> EM["Gemini Embeddings (768 dims, server-side only)"]
  EM --> DB[("PostgreSQL + pgvector + RLS")]

  U -->|"Ask question + scope + temp flag"| CHAT["Edge Function: chat"]
  CHAT --> OOS{"Clearly out of scope?"}
  OOS -- Yes --> EX_OOS["Exact Out-of-Scope String"]
  OOS -- No --> QEM["Embed Query (RETRIEVAL_QUERY)"]
  QEM --> RPC["match_document_chunks() via user JWT (RLS enforced)"]
  DB --- RPC
  RPC --> EMPTY{"Matches >= threshold?"}
  EMPTY -- No --> EX_NF["Exact Not-Found String"]
  EMPTY -- Yes --> FR["Untrusted-Data XML Framing + Injection Escaping"]
  FR --> GEN["Gemini Generation (JSON schema, temp 0.1, token caps)"]
  GEN --> VAL["Parse + sanitizeModelAnswer() + DB-only Citation Builder"]
  VAL --> HIST["Save to chat_messages (ONLY if Temporary Chat is OFF)"]
  VAL --> UI["Chat UI: MarkdownRenderer (skipHtml) + Clickable Citations"]
  UI -->|"Click citation"| PREV["DocumentPreviewModal (RLS chunk excerpt + PDF #page=N / TXT highlight)"]
```

### Layer-by-Layer Breakdown

1. **Client Chat Shell (`src/components/chat/`)**
   - ChatGPT-style interface (`AppShell`, `Sidebar`, `ChatView`, `WelcomeState`, `MessageBubble`, `Composer`).
   - Supports **All permitted docs**, **Private library only**, and **Selected documents** (narrows scope only; never widens permission).
   - **Temporary Chat** keeps conversation strictly in React state (`isTemporaryChat = true`), never persists to `conversations`/`chat_messages`, warns on tab close if temp uploads exist, and deletes temp Storage objects + derived chunks when ended or signed out.
   - Voice input (`useSpeechInput`) uses browser Web Speech API with automatic text fallback notice when unsupported.
   - Safe rendering (`MarkdownRenderer.tsx`) uses `react-markdown` + `remark-gfm` with `skipHtml` and strict URL allowlisting (`http:`, `https:`, `mailto:` only).

2. **Document Upload & Ingestion Pipeline (`upload-document` + `process-document`)**
   - Client validates extension, MIME type, 20 MB cap, magic bytes (`%PDF-`, ZIP header, no binary null bytes in TXT/MD), and computes SHA-256 hash for duplicate warnings.
   - `upload-document` enforces `30 / 10 min` rate limit, `100`-doc library cap, generates safe `<user_id>/<doc_id>/<sanitized_filename>` key, and issues a signed upload token.
   - `process-document` enforces owner/admin authorization, `20 / 10 min` rate limit, zip-bomb/page/character caps, clears stale chunks first (idempotent retry), preserves **real** PDF page numbers (`1..N`) or real TXT/MD/DOCX section headings (`page_number = null`), embeds via server-side Gemini (`vector(768)`), and flips `status = 'ready'` **only after 100% succeed**. On any failure, partial chunks are deleted immediately so incomplete docs are never searchable.

3. **Authorized Retrieval & Grounding (`chat/index.ts` + `rag.ts` + `0003_retrieval_and_admin_rpcs.sql`)**
   - Authenticates caller JWT (`requireAuth`), checks `40 / 10 min` rate limit, validates body size (`64 KB`), validates UUIDs (`selectedDocumentIds`), allowlists `languagePreference`, and validates `tempSessionToken`.
   - Fast-path `isClearlyOutOfScope()` handles unmistakable non-campus trivia without spending Gemini tokens.
   - Calls `match_document_chunks()` using **`auth.userClient`** (the user's own JWT, NOT `service_role`), enforcing inside PostgreSQL:
     - `d.status = 'ready'`
     - unexpired temporary docs scoped to the caller & session
     - own private docs **OR** (`visibility = 'shared' AND share_status = 'approved' AND can_access_shared_resources(auth.uid())`)
     - `selected_document_ids` narrowing only
     - similarity >= `RAG_SIMILARITY_THRESHOLD` (default `0.35`)
   - If zero chunks match, bypasses generation and returns exactly:
     > `I couldn't find this information in the available documents.`
   - Wraps retrieved chunks inside `<UNTRUSTED_DOCUMENT_CHUNK id="C1" ...>` tags (escaping spoofing tags & null bytes) and requests strict JSON `{ status, answer, usedChunkRefs }`.
   - Runs `sanitizeModelAnswer()` and builds citations **solely from trusted DB chunk records** (`C1..Ck` lookup). Hallucinated refs are dropped; if zero valid DB citations remain on an `answered` result, it falls back to the exact not-found message.

4. **Citations & Source Viewer (`DocumentPreviewModal.tsx`)**
   - Clicking any citation chip re-checks document access under RLS and fetches the exact chunk record from `document_chunks`.
   - Shows a pinned **Verified cited passage** panel, opens PDFs at `#page=N` via short-lived signed URLs (120 s, `referrerPolicy="no-referrer"`), highlights & auto-scrolls cited excerpts in `.txt` previews, and shows excerpts + download CTA for `.docx`.

5. **Admin Governance & Supporting Features**
   - **Admin Console (`/admin`):** Restricted to `is_admin(auth.uid())`; handles pending student share requests (remains private until admin approves **AND** `status = 'ready'`), official uploads, event CRUD/publishing, and aggregate request/token totals (zero private chat messages). `Study Planner` is hidden from the sidebar when logged in as admin.
   - **Study Planner (`/planner`):** Uses strictly user-supplied topics, exam date, prep level, and daily hours with schema normalization, sanitization, and non-official disclaimer.
   - **Campus Events (`/events`):** Read-only view backed strictly by RLS-filtered `status = 'published'` rows.
   - **Translation & Feedback:** `translate-answer` translates validated answers, re-verifies citations under RLS, and applies `sanitizeModelAnswer()`. `feedback` verifies message ownership (`chat_messages.user_id = auth.uid()`) before storing ratings/comments.
