# CampusGenie Assistance — Database, Backend & Security

## Suggested schema
Use UUID primary keys and timestamps. Adapt names consistently across migrations and code.

- `profiles`: `id` (auth.users FK), `full_name`, `email`, `college_verification_status`, `department`, `year`, `created_at`.
- `user_roles`: `user_id`, `role` (`student`, `faculty`, `admin`), `assigned_by`, `created_at`. Role writes are trusted-only.
- `documents`: `id`, `title`, `category`, `owner_id`, `visibility` (`private`, `shared`), `share_status` (`not_submitted`, `pending`, `approved`, `rejected`), `file_path`, `file_type`, `file_size`, `file_hash`, `status` (`uploading`, `processing`, `ready`, `failed`), `uploaded_by`, `approved_by`, `approved_at`, timestamps.
- `document_chunks`: `id`, `document_id`, `content`, `page_number` nullable, `section_title` nullable, `chunk_index`, `embedding vector(...)`, `created_at`.
- `folders`: `id`, `user_id`, `name`, `parent_id` nullable, timestamps. `document_folders`: `document_id`, `folder_id`.
- `conversations`: `id`, `user_id`, `title`, `is_temporary`, `created_at`, `updated_at`, `expires_at` nullable.
- `chat_messages`: `id`, `conversation_id`, `user_id`, `role`, `content`, `citations` JSONB, `created_at`.
- `events`: `id`, `title`, `description`, `event_date`, `venue`, `status`, `created_by`, timestamps.
- `study_plans`: `id`, `user_id`, `subject`, `exam_date`, `daily_hours`, `plan_data` JSONB, timestamps.
- `user_feedback`: `id`, `user_id`, `message_id`, `rating`, `category`, `comment`, `created_at`.
- `usage_logs`: `id`, `user_id`, `request_type`, `input_tokens`, `output_tokens`, `created_at`.

## Required Edge Functions (suggested)
- `upload-document`: validate auth, ownership, file metadata and quota; issue safe upload path.
- `process-document`: extract text, preserve provenance, chunk, embed and mark Ready/Failed.
- `chat`: authenticate, resolve retrieval scope, enforce quotas, retrieve, ground, validate and persist.
- `request-document-sharing`: submit owner document for admin review.
- `review-document`: admin-only approve/reject; approved docs become shared only after Ready.
- `delete-document`: enforce owner/admin permission and remove object plus all derived records.
- `planner`: validate inputs and return structured plan.
- `translate-answer`: translate validated content while preserving citations.
- `feedback`: store authenticated feedback.
- `admin-events`: admin-only event CRUD and publishing.

## Chat request/response contract (illustrative)
Request: `{ conversationId, message, selectedDocumentIds?, languagePreference?, temporaryChat? }`.
Response: `{ answer, status: "answered"|"not_found"|"out_of_scope", citations: [{documentId,title,pageNumber?,sectionTitle?,chunkId}], usage? }`.
The server, not the model, assembles citations from stored records. Do not expose internal storage paths or unauthorized signed URLs.

## Retrieval authorization
Default scope is the current user's private Ready documents plus approved shared Ready documents, subject to college verification for restricted shared content. Selected document IDs narrow scope; they never expand permission. Enforce ownership, visibility, approval, readiness and verification in SQL/RLS/RPC, not only in prompt text or frontend filters.

## RLS and storage policies
- Enable RLS on every user/application table.
- Students can read/update/delete only their own private documents and folders.
- Students cannot write `visibility=shared`, approve documents, set admin roles or edit another user's records.
- Admin operations require backend role verification and RLS-safe privileged pathways.
- Shared documents are readable only when approved, Ready and permitted for that user.
- Chat history, plans and feedback are owner-only; Temporary Chat should not persist.
- Storage bucket is private. Enforce owner/admin access for upload, preview, download and deletion.
- Keep Gemini API key and Supabase service-role key in Edge Function secrets only.

## Security and privacy controls
Validate file extension, MIME, size and actual content; sanitize display names; use generated storage keys; rate-limit uploads and chat; cap input/output tokens; enforce per-user quotas; avoid leaking private content in logs; expire temporary uploads; protect against IDOR; validate selected document IDs server-side; render model output safely; keep dependency versions current.

## Admin provisioning
Never allow public signup to choose `admin`. Provision first admin through a trusted manual operation. Additional admin assignment must be an authenticated, audited admin-only backend action. College verification is a separate state from role assignment.

## Data integrity
Use foreign keys and cascading cleanup where appropriate. Deletion must remove original file, extracted text, chunks and embeddings. Replaced/rejected/unapproved documents must be excluded immediately. Use idempotent processing jobs and avoid duplicate chunks after retries.
