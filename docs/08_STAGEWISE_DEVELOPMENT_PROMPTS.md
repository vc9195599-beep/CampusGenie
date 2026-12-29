# Stagewise Development Prompts — CampusGenie Assistance

Run one stage at a time. Do not start the next stage until the developer reviews and approves the current stage. The master prompt and specification files remain authoritative.

## Stage 0 — Repository and requirements audit
Read the documentation pack and inspect the existing repository. Identify stack, current implementation, conflicts and missing requirements. Confirm chat-first product identity. Do not code yet. Return a concise plan and ask for approval.

## Stage 1 — Project foundation
Set up/verify React + TypeScript + Tailwind, routing, environment handling and lint/typecheck. Build a responsive ChatGPT-style shell: sidebar, New Chat, history area, main conversation and composer. Do not build a college portal dashboard.

## Stage 2 — Supabase foundation and authentication
Configure Supabase Auth with email/password and Google Sign-In. Add profiles and role/verification model. Do not permit public admin selection. Add initial migrations and secure session handling. Verification method remains configurable; unverified users cannot access restricted shared resources.

## Stage 3 — Database, RLS and Storage
Create documents, chunks, folders, conversations, messages, events, plans, feedback and usage tables as needed. Enable RLS and private Storage policies. Prove two users cannot access each other's private data. Admin access must be backend-enforced.

## Stage 4 — Document library and upload UX
Implement PDF/DOCX/TXT/MD upload, multiple files, 20 MB/file limit, duplicate warning/continue, categories, custom folders, preview/download/delete, and Uploading/Processing/Ready/Failed states. Ask save permanently or use temporarily for chat uploads. No OCR in MVP.

## Stage 5 — Ingestion pipeline
Implement secure extraction, page/section provenance, chunking, embeddings through server-side Gemini, idempotent retries and Ready/Failed lifecycle. Only Ready documents can be searched. Verify TXT path first, then other formats.

## Stage 6 — Grounded chat and RAG
Implement authenticated chat Edge Function, query embeddings, authorized pgvector search, default private+approved-shared scope, selected-doc narrowing, relevance threshold and exact no-evidence/out-of-scope responses. Do not use general model knowledge to fill gaps.

## Stage 7 — Citations and source viewer
Return citation IDs from backend records. Display clickable source references. Open PDF at original page where possible; DOCX/TXT/MD at section/heading. Never accept model-invented source metadata.

## Stage 8 — History and temporary chat
Persist normal conversations and messages. Temporary Chat must not persist and must clean up temporary files, extracted text and embeddings after session/expiry. Test cleanup and logout behavior.

## Stage 9 — Admin approval workflow
Provision first admin through trusted process. Implement admin-only document upload/review/approve/reject/revoke/delete. Student share requests remain private until approval. Only approved AND Ready documents are shared/searchable. Add audit events where feasible.

## Stage 10 — Supporting features
Implement Study Planner using user-supplied topics and daily availability; Campus Events from admin-published records; multilingual detection/translation preserving citations; voice-to-text with text fallback; feedback; token/rate limits and usage logs. If time is short, simplify/defer rather than destabilize RAG.

## Stage 11 — Safety and validation
Test prompt injection in retrieved documents, irrelevant questions, conflicting sources, low-confidence retrieval, unsafe output rendering, unauthorized IDs, file validation, rate limits, quotas and secrets exposure. Add layered input/retrieval/output validation.

## Stage 12 — Integration, QA and demo
Run end-to-end tests across student, unverified user and admin. Test private isolation, shared access, deletion, temporary expiry, citations, exact fallback messages, planner/events and multilingual behavior. Prepare a repeatable demo with clearly labeled sample docs. Report remaining limitations honestly.

## Stage completion report
For every stage report: completed work, changed files, commands/tests run and results, known issues, security implications, and the next proposed stage. Stop and wait for approval.
