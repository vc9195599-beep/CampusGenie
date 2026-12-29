# CampusGenie Assistance

A **chat-first, document-grounded AI campus assistant** built with React, TypeScript, Tailwind CSS, Supabase (Auth, PostgreSQL + `pgvector`, private Storage, Deno Edge Functions), and server-side Gemini API.

Answers for document and campus questions are grounded strictly in the user's authorized private documents and approved shared college resources — with database-verified clickable citations and exact fallback strings whenever evidence is missing or out of scope.

---

## Core Guarantees
- **Exact Not-Found Fallback:** `I couldn't find this information in the available documents.`
- **Exact Out-of-Scope Fallback:** `This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents.`
- **Verified Citations Only:** Citations (`documentId`, `title`, `pageNumber` for PDF or `sectionTitle` for TXT/MD/DOCX, `chunkId`) come strictly from PostgreSQL records, never model-authored text.
- **Security First:** Gemini API key and Supabase `service_role` key live **only** inside Supabase Edge Function secrets. RLS protects every table and private Storage object. Public signup always forces `role = 'student'`.
- **Approved + Ready Gate:** Student sharing requests remain private (`pending`) until an admin approves them **and** ingestion finishes (`status = 'ready'`).

---

## Project Structure
```text
docs/                          Full specifications (00–08)
demo_data/                     Clearly labeled synthetic sample files for QA/demo
supabase/
  migrations/
    0001_auth_profiles_roles.sql
    0002_core_schema_rls_storage.sql
    0003_retrieval_and_admin_rpcs.sql
  functions/
    _shared/                   cors, auth, gemini, chunking, extraction, rag
    upload-document/
    process-document/
    delete-document/
    chat/
    cleanup-temporary/
    request-document-sharing/
    review-document/
    admin-events/
    planner/
    translate-answer/
    feedback/
  tests/
    rls_isolation_test.sql     4-persona SQL isolation test (Student A/B, Unverified C, Admin D)
    chunking.test.mjs          TXT/MD/DOCX provenance & overlap chunking tests
    rag.test.mjs               Exact fallbacks, UUIDs, out-of-scope, citation tests
    security_and_safety.test.mjs Prompt-injection, HTML stripping, conflicting source tests
src/
  components/
    auth/                      AuthProvider, AuthModal, AuthCallback
    layout/                    AppShell, Sidebar
    chat/                      ChatView, WelcomeState, MessageBubble, Composer
    library/                   DocumentLibrary, UploadModal, DocumentPreviewModal, StatusBadge
    planner/                   StudyPlannerView
    events/                    CampusEventsView
    admin/                     AdminDashboard (restricted)
    pages/                     SettingsView
    ui/                        MarkdownRenderer (skipHtml + URL sanitizer)
  hooks/                       useTheme, authContext, useDocuments, useConversations, useSpeechInput
  lib/                         env, constants, supabaseClient, fileValidation, fileHash
  types/                       auth, chat, database
```

---

## Quick Start (Local Frontend)
```bash
npm install
cp .env.example .env.local
# Fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local
npm run dev
```

Verify locally:
```bash
npm test
npm run typecheck
npm run lint
npm run build
```

---

## Live Supabase & Gemini Setup
1. **Apply SQL migrations** in order in the Supabase SQL Editor (or `npx supabase db push`):
   - [0001_auth_profiles_roles.sql](supabase/migrations/0001_auth_profiles_roles.sql)
   - [0002_core_schema_rls_storage.sql](supabase/migrations/0002_core_schema_rls_storage.sql)
   - [0003_retrieval_and_admin_rpcs.sql](supabase/migrations/0003_retrieval_and_admin_rpcs.sql)
2. **Run the RLS isolation test:** Execute [rls_isolation_test.sql](supabase/tests/rls_isolation_test.sql) (wrapped in `BEGIN; ... ROLLBACK;`) and confirm the `PASS` notice.
3. **Configure Google Sign-In & provision first admin:** Follow [supabase/PROVISION_ADMIN.md](supabase/PROVISION_ADMIN.md).
4. **Verify active Gemini models & deploy Edge Functions:** Follow [supabase/functions/EDGE_FUNCTIONS_DEPLOY.md](supabase/functions/EDGE_FUNCTIONS_DEPLOY.md).

---

## Repeatable Hackathon Demo Script
All files in `demo_data/` are synthetic and explicitly labeled `DEMO SAMPLE ONLY`.

1. **Auth & isolation:** Sign in as verified Student A.
2. **Upload & ingestion:** Upload `SAMPLE_ONLY_handbook.txt` (shared by Admin) and `SAMPLE_ONLY_student_note.txt` (private by Student A). Confirm `Uploading → Processing → Ready` (plus test SHA-256 duplicate warning by uploading a file twice).
3. **Grounded RAG + citation:** Ask *"What is the attendance requirement and library hours?"* → show concise answer with clickable source chip → click chip to open preview highlighted at the real section.
4. **Exact fallbacks:**
   - Ask *"What is the hostel curfew time?"* → exact `"I couldn't find this information in the available documents."`
   - Ask *"Tell me a joke about cats"* → exact `"This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents."`
5. **Private isolation & sharing workflow:** Sign in as Student B → ask for `ALPHA-PRIVATE-9421` → confirm **not found**. Submit `SAMPLE_ONLY_student_note.txt` for sharing as Student A → verify still private until Admin approves in `/admin`.
6. **Temporary Chat:** Toggle `Temporary chat`, upload a temp file, ask a question, then toggle off → verify chat is absent from History and temporary file is cleaned up.
7. **Supporting flows:** Show Study Planner (user-supplied topics), Campus Events (admin-published only), Translate (citations unchanged), Voice input (with text fallback), and Feedback.

---

## Current Verification Status & Limitations
- **Verified locally:** All 15 Node unit/security tests, TypeScript strict check, ESLint, production build with lazy route splitting, and secret/unsafe-DOM scans on `src/` and `dist/`.
- **Requires live Supabase + Gemini project:** Live OAuth, Storage upload/signed URLs, PDF (`unpdf`) & DOCX (`jszip`) Edge Function runtime execution, live Gemini embeddings/generation, `rls_isolation_test.sql` execution, and similarity-threshold tuning (`RAG_SIMILARITY_THRESHOLD`).
- **Deferred by design (MVP):** Scanned-PDF OCR, bulk admin approvals, multi-level review workflows, and standalone audit-log viewer UI.
