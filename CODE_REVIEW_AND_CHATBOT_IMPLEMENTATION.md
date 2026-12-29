# CampusGenie Assistance — Code Review Report & Chatbot Implementation Guide

> **Skill applied:** `Code_Review.zip` (`SKILL.md` + `REVIEWER.md`, `TWO-AXIS.md`, `REPOSITORY-AUDIT.md`, `APPROVAL.md`, and `SCANNER-TRIAGE.md`).
>
> **Summary:** **9 findings identified and fixed** (**0 P0**, **6 P1**, **3 P2** across Standards & Specification lanes). Pre-edit and post-edit checks (`npm test`, `typecheck`, `lint`, `build`) all exited `0`.

---

## 1. Baseline Checks (Before Edits)

Per `SCANNER-TRIAGE.md`, repository checks were executed before editing:
- `npm test`: exit `0` (**16/16 passed**, `212 ms`)
- `npm run typecheck` (`tsc --noEmit`): exit `0`
- `npm run lint` (`eslint .`): exit `0`

---

## 2. What Was Earlier (Two-Axis Independent Review Findings)

### Lane 1 — Standards & Engineering Quality

| # | Severity | Origin | Verdict | Location | What Was Earlier |
|---|---|---|---|---|---|
| **CR-01** | **P1** | Pre-existing | Confirmed failure | `src/hooks/useDocuments.ts:154-169` | `@supabase/supabase-js` puts non-2xx Edge Function responses in `initFnError` (`FunctionsHttpError`) with `initData === null`, so `else if (initData?.error)` was skipped on HTTP `400`/`429` — silently falling through to direct RLS upload and **bypassing `upload-document`'s rate limit & 100-doc quota**. |
| **CR-02** | **P1** | Pre-existing | Confirmed failure | `src/hooks/useDocuments.ts:242-254` | When `process-document` returned an error during upload, `error_message` was written while `status` remained `'processing'`, so the Library's **Retry** button (shown only for `status === 'failed'`) never appeared. |
| **CR-03** | **P1** | Pre-existing | Confirmed failure | `src/App.tsx:59-66, 471-478` | `ConversationRouteSync` received an inline arrow callback inside `useEffect` deps, re-running on every parent render and risking repeated/looping fetches on `/chat/:conversationId`. |
| **CR-04** | **P1** | Pre-existing | Confirmed failure | `src/App.tsx:148-153` | `handleSelectConversation` had no stale-response guard; switching rapidly from Conversation A (slow) to Conversation B (fast) let A's late response overwrite B's messages. |
| **CR-05** | **P1** | Pre-existing | Confirmed failure | `src/App.tsx:419-431` | In-chat `onUploadComplete` set `activeConversationId` to the fake string `'local-stage4-draft'` when no conversation existed yet, sending an invalid non-UUID to the `chat` Edge Function. |
| **CR-06** | **P1** | Pre-existing | Confirmed failure | `src/components/chat/MessageBubble.tsx:157-160` | Clicking Thumbs Down immediately marked rating `'down'` and opened a blocking `window.prompt()`; clicking **Cancel** still submitted feedback anyway. |
| **CR-07** | **P2** | Pre-existing | Confirmed failure | `src/components/chat/MessageBubble.tsx:111-138` | Translate menu had no Escape-key or outside-click dismissal (inconsistent with `Composer.tsx` scope dropdown). |
| **CR-08** | **P2** | Pre-existing | Confirmed failure | `src/App.tsx:333-348` | `handleTranslate` had no in-flight guard against double-clicks and used client-side `targetMessage.citations` instead of the server re-verified `data.citations` returned by `translate-answer`. |
| **CR-09** | **P2** | Pre-existing | Confirmed failure | `src/hooks/useDocuments.ts:300-319` | `submitForSharing` / `cancelSharingRequest` updated `documents` directly via RLS instead of calling the `request-document-sharing` Edge Function. |

### Lane 2 — Specification Compliance (`docs/01`–`08`) & Review Governance

| # | Severity | Verdict | Requirement / Source | What Was Earlier |
|---|---|---|---|---|
| **SP-01** | **P1** | Confirmed drift | `docs/01`, `docs/05` (Student-facing chat UX) | Internal build strings (`"local-stage4-draft"`, `"Stage 5–6 Edge Functions"`, `"process-document Edge Function, Stage 5"`) appeared in user-facing chat notices. |
| **SP-02** | **P2** | Confirmed gap | `Code_Review` `REVIEWER.md`, `APPROVAL.md` | Repository lacked `REVIEW.md` (AI review criteria, failure modes, nit cap, skip paths) and `.github/CODEOWNERS` (human-approval enforcement for migrations, Edge Functions, auth, admin). |
| **SP-03** | **P3** | Observation | `docs/04` ("where supported") | `.md` preview displays the verified cited passage banner above the Markdown view; inline section scroll inside rendered Markdown remains optional. *(Not modified — documented as intended MVP scope.)* |

---

## 3. What Was Implemented After Applying the Skills

| Finding | Implemented Fix | File(s) Modified / Created |
|---|---|---|
| **CR-01** | Added `extractFunctionError()` helper parsing `FunctionsHttpError.context.json()`. Real `4xx`/`429` rejections now surface immediately and **stop**; RLS fallback runs **only** when the Edge Function is unreachable / `404`. | [useDocuments.ts](src/hooks/useDocuments.ts) |
| **CR-02** | On `process-document` invocation failure, sets `status: 'failed'` alongside the parsed error message so the **Retry** button appears accurately. | [useDocuments.ts](src/hooks/useDocuments.ts) |
| **CR-03** | Wrapped route sync in `useCallback` with `lastSyncedRouteIdRef` and `if (!user)` guard so `/chat/:conversationId` loads once per route/session change. | [App.tsx](src/App.tsx) |
| **CR-04** | Added monotonic `selectConvRequestRef` counter to discard stale async `loadMessages()` results when switching chats quickly. | [App.tsx](src/App.tsx) |
| **CR-05 & SP-01** | Stopped mutating `activeConversationId` to `'local-stage4-draft'`; replaced internal `"Stage X"` wording in user-facing chat/upload notices with clear product copy. | [App.tsx](src/App.tsx), [useDocuments.ts](src/hooks/useDocuments.ts) |
| **CR-06 & CR-07** | Replaced `window.prompt()` on Thumbs Down with an accessible inline feedback form (`Send` / `Cancel`, `maxLength={1000}`); added Escape + outside-click dismissal and `aria-expanded` / `role="menu"` to the Translate menu. | [MessageBubble.tsx](src/components/chat/MessageBubble.tsx) |
| **CR-08** | Added `isTranslating` double-click guard and switched translated bubbles to display the server re-verified `data.citations` returned by `translate-answer`. | [App.tsx](src/App.tsx) |
| **CR-09** | Updated `submitForSharing` / `cancelSharingRequest` to call `request-document-sharing` first (propagating non-404 errors and falling back to RLS only on 404/unreachable). | [useDocuments.ts](src/hooks/useDocuments.ts) |
| **SP-02** | Created concise `REVIEW.md` defining failure modes, `P0`–`P3` rules, nit cap, skip paths, and `.github/CODEOWNERS` requiring human review on high-risk paths. | [REVIEW.md](REVIEW.md), [.github/CODEOWNERS](.github/CODEOWNERS) |

### Post-Fix Verification Results
- `npm test`: exit `0` (**16/16 passed**, `222 ms`)
- `npm run typecheck` (`tsc --noEmit`): exit `0`
- `npm run lint` (`eslint .`): exit `0`
- `npm run build` (`tsc -b && vite build`): exit `0` (`13.18s`, lazy route chunks preserved)
- **Not verified live in this run:** Live Supabase `FunctionsHttpError` responses, OAuth redirects, deployed Deno runtime (`unpdf` / `jszip`), and live Gemini calls require applying migration `0004` and deploying the 11 Edge Functions to `sfhyddgjolqdtybsuuux`.

---

## 4. How the Chatbot Is Implemented (Complete Engineering Walkthrough)

CampusGenie Assistance is a **chat-first, strictly document-grounded AI campus assistant**.

### End-to-End Flow

1. **Authentication & Role Model (`AuthProvider.tsx`, `0001_auth_profiles_roles.sql`)**
   - Uses Supabase Auth PKCE flow (email/password + Google OAuth via `/auth/callback`).
   - Database trigger forces `role = 'student'` on every public signup; `college_verification_status` defaults to `'unverified'` and cannot be self-elevated.
   - Admins are provisioned manually via trusted SQL (`supabase/PROVISION_ADMIN.md`). The `Admin Console` link and `/admin` view are restricted to `isAdmin === true`, and `Study Planner` is hidden in the sidebar for admins.

2. **Upload & Ingestion Pipeline (`useDocuments.ts` → `upload-document` → `process-document`)**
   - Client validates extension (`pdf`, `docx`, `txt`, `md`), MIME, `<= 20 MB`, magic bytes (`%PDF-`, ZIP header, null-byte check for TXT/MD), and SHA-256 duplicate warning.
   - `upload-document` checks rate limit (`30/10m`) and `100`-doc quota, generates `<user_id>/<doc_id>/<sanitized_filename>`, and issues a signed upload token for the private `campus-documents` bucket.
   - Non-404 Edge Function errors **never** fall back to direct client upload.
   - `process-document` checks owner/admin, rate-limits (`20/10m`), enforces DOCX zip-bomb/entry caps (`500` entries, `15 MB` XML), PDF page cap (`200`), and extracted char cap (`1.5M`). It clears stale chunks, preserves real PDF `page_number` or real TXT/MD/DOCX `section_title` (never invents page numbers), creates overlapping chunks (`1100` chars / `180` overlap), embeds via server-side Gemini (`vector(768)`), and flips `status = 'ready'` only after 100% succeed. Any failure marks `status = 'failed'` and clears partial chunks so incomplete docs are never searchable.

3. **Chat Interface & State (`App.tsx`, `ChatView.tsx`, `Composer.tsx`, `MessageBubble.tsx`)**
   - Supports **All permitted docs**, **Private library only**, and **Selected documents** (narrows scope only).
   - **Normal chats** persist in `conversations` / `chat_messages` and load via `/chat/:conversationId` with stale-response race protection.
   - **Temporary Chat** stays strictly in memory, warns before tab close if temporary uploads exist, cleans up temporary Storage + derived chunks on exit or sign-out, and rotates `tempSessionToken`.
   - Includes `Explain in detail`, `Translate` (with outside-click/Escape dismissal + double-click guard), inline thumbs-down feedback form, and Web Speech API voice input with text fallback.
   - `MarkdownRenderer` renders with `skipHtml` and strict URL protocol allowlisting (`http:`, `https:`, `mailto:` only).

4. **Grounded RAG Backend (`chat/index.ts`, `_shared/rag.ts`, `match_document_chunks`)**
   - Verifies JWT, rate-limits (`40/10m`), caps body size (`64 KB`), validates UUIDs, allowlists `languagePreference` (blocks prompt injection via language code), and validates `tempSessionToken`.
   - Fast-path `isClearlyOutOfScope()` returns the exact out-of-scope string without spending Gemini tokens.
   - Embeds the query server-side (`RETRIEVAL_QUERY`) and calls `match_document_chunks()` using **`auth.userClient`** (so PostgreSQL RLS enforces ownership, `visibility = 'shared'`, `share_status = 'approved'`, `status = 'ready'`, verification status, unexpired temp docs, and selected-doc narrowing).
   - If zero chunks pass `RAG_SIMILARITY_THRESHOLD` (default `0.35`), returns the exact not-found string without calling Gemini generation.
   - Wraps retrieved chunks in `<UNTRUSTED_DOCUMENT_CHUNK id="C1" ...>` tags (escaping delimiter spoofing and null bytes), requests strict JSON `{ status, answer, usedChunkRefs }`, sanitizes output with `sanitizeModelAnswer()`, and builds citations **solely from DB chunk records** (discarding unknown/hallucinated refs).

5. **Verified Source Viewer & Supporting Tools**
   - Clicking a citation chip re-checks document access under RLS, fetches the exact DB chunk excerpt, opens PDFs at `#page=N` with `referrerPolicy="no-referrer"`, highlights/scrolls `.txt` excerpts, and displays excerpts + download for `.docx`.
   - `translate-answer` re-verifies every citation `chunkId` under caller RLS and runs `sanitizeModelAnswer()`.
   - `planner` enforces user-supplied topics only, normalizes/sanitizes every day entry, and attaches a fixed disclaimer.
   - `events` displays strictly admin-published records.
   - `feedback` verifies `chat_messages.user_id = auth.uid()` before saving.
