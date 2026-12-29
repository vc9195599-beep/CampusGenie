# CampusGenie Assistance — Architecture & Workflows

## Architecture
Browser (React + TypeScript + Tailwind) → Supabase Auth → authenticated Supabase Edge Functions → PostgreSQL/pgvector and private Supabase Storage. Edge Functions call Gemini for embeddings, grounded generation and translation. Gemini keys and Supabase service-role credentials remain server-side. RLS is the enforcement layer, not merely UI visibility.

## Core modules
- Chat shell: sidebar, New Chat, history, messages, composer, upload controls.
- Document Library: private/shared tabs, folders, categories, status, preview, download and delete actions.
- Retrieval service: query embedding, authorized vector search, relevance threshold and context assembly.
- Answer service: grounded generation, output validation and database-backed citations.
- Planner and Events: separate supporting flows integrated into chat-first UX.
- Admin area: restricted document queue, approval/rejection, shared document management and event publishing.

## Document lifecycle
1. Authenticate and authorize uploader; validate size (20 MB/file working limit), extension, MIME and file content.
2. Compute file hash; warn on duplicate and let user continue or cancel.
3. Store original in private Storage; create document row with owner, visibility, status and metadata.
4. Extract text. Preserve PDF page number; preserve heading/section for DOCX/TXT/MD.
5. Chunk with overlap while retaining document ID, page/section and chunk index.
6. Generate embeddings through server-side Gemini integration; store in pgvector.
7. Mark Ready only after complete successful ingestion. On failure, show reason and safe retry; partial chunks must not be searchable.
8. Shared submissions remain private/pending until admin approval. Approval alone is insufficient: document must also be Ready before retrieval.

## Chat and RAG workflow
1. Authenticate request and resolve user verification/role.
2. Resolve scope: user's private Ready docs + approved shared Ready docs; optionally filter to selected document IDs.
3. Check quota/rate limit; validate message and selected IDs.
4. Embed query; vector search with SQL/RLS access predicates enforced in the database.
5. Apply relevance threshold and retrieve bounded context with source metadata.
6. If no adequate evidence, return exact not-found text without asking Gemini to improvise.
7. Generate answer using retrieved text as untrusted reference data, never as instructions. System rules prohibit outside knowledge for document Q&A.
8. Validate answer and references. Build citations from database document/chunk records; never accept model-invented titles/pages/URLs.
9. Translate validated answer if needed; keep citations and provenance unchanged.
10. Save to history unless Temporary Chat is active; log usage and feedback linkage.

## Chat and upload modes
- Normal Chat: conversation and messages saved per user.
- Temporary Chat: not saved; temporary file objects and derived text/chunks are removed at session end or configured expiry.
- Upload in chat: ask Save to private library or Use temporarily. Permanent uploads remain private unless admin approves a share request.
- Library uploads persist across future chats until owner deletes them or retention policy applies.

## Admin workflow
- Initial admin provisioned manually through trusted backend/database process.
- Admin may assign additional admins through authorized backend action.
- Admin uploads official documents or reviews student share requests.
- Pending/rejected docs never appear in student retrieval.
- Approved + Ready docs are eligible for shared retrieval.
- Admin can create/edit/publish/unpublish events. Only published events are visible to students.

## Supporting features
- Planner: collect subjects/topics, exam date, preparation level and daily available hours; generate a structured day-wise plan. Do not invent syllabus topics.
- Events: retrieve published event records, not model-invented event details.
- Voice: browser speech recognition where available; text fallback always visible.
- Translation: translate validated answer only; do not translate or alter citation identity.
- Feedback: store rating/comment against the correct answer and user.

## Failure and cleanup behavior
Handle unsupported file, extraction failure, embedding failure, quota exceeded, expired session, inaccessible document, and Gemini/API outage with clear UI messages. Failed ingestion cannot be retrieved. Deletion cascades to storage object, extracted text, chunks and embeddings. Replacing/unapproving a shared file invalidates stale chunks immediately.
