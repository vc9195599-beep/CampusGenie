# CampusGenie Assistance — Frontend, QA, Deployment & Demo

## UX direction
Build a ChatGPT-style chatbot, not a traditional college website. The main experience is conversation. Keep supporting capabilities accessible without turning them into unrelated portal pages.

## Main interface
- Sidebar: New Chat, saved history, Document Library, Study Planner, Campus Events, settings/profile.
- Main area: welcome state, conversation messages, structured assistant answers, clickable citations and feedback.
- Composer: text input, send, attachment button, voice-to-text button and selected-document/scope control.
- Library: private documents and approved shared resources; search, category, custom folders, status, preview, download and owner delete.
- Upload flow: multi-file selection, duplicate warning, save permanently/use temporarily choice, progress/status and retry.
- Admin area: restricted and visually separate; only authorized admins see it.

## Answer presentation
Concise by default. Use structured headings, bullets, steps or tables when helpful. Show important points clearly. Provide a “Explain in detail” follow-up action or allow natural-language request for more detail. Render source references as clickable chips/cards. Do not display a citation unless the backend supplies verified metadata.

## Responsive and accessible behavior
Support desktop and mobile layouts, keyboard navigation, visible focus, readable contrast, accessible labels, loading states, empty states, network errors, unsupported speech recognition and upload failures. Always provide text input if voice is unavailable.

## Suggested build order
1. App shell and chat UI.
2. Supabase Auth (email/password + Google).
3. Database schema, RLS and private Storage.
4. Document upload, extraction, chunking and embeddings.
5. Chat Edge Function and pgvector retrieval.
6. Grounded answers, exact fallback and clickable citations.
7. Private/shared library, admin approval and temporary chat lifecycle.
8. Usage controls, safety, feedback.
9. Planner, events, translation and voice input.
10. Integration QA, deployment and demo rehearsal.

## QA checklist
- Authentication, logout and session expiry.
- Verified/unverified access to shared resources.
- Private document isolation across two test users.
- Upload PDF/DOCX/TXT/MD; reject unsupported file and >20 MB file.
- Multi-file upload, duplicate warning/continue, processing states and retry.
- Temporary vs permanent upload; temporary cleanup.
- Only Ready documents searchable; pending/rejected/failed docs excluded.
- RAG answers and exact not-found/out-of-scope strings.
- Real source title/page/section; clickable preview and download permissions.
- Selected-document filter narrows scope.
- Private delete cleans original and derived data.
- Normal history persists; Temporary Chat does not.
- Admin-only approval, role protection and event publishing.
- Translation preserves citations; voice fallback; feedback and usage limits.
- Prompt injection, unsafe rendering, rate limits and secrets exposure checks.

## Demo plan
Use a small set of verified sample documents (e.g. handbook, syllabus, timetable, event notice) plus a student-owned TXT note. Demonstrate: login; upload; processing; ask a question; show cited source/page; open preview; ask an unsupported question and show exact fallback; show private/shared scope; submit a sharing request and approve as admin; optionally demonstrate planner/events and multilingual response.

## Deployment
Configure Supabase project URL and anon key in client environment; configure Gemini key and service-role credentials only as Edge Function secrets. Apply migrations, enable RLS, create private Storage buckets and policies, deploy Edge Functions, configure Auth redirect URLs, seed admin through trusted process, preload approved documents, and run end-to-end tests. Never commit secrets. Verify currently supported Gemini model/embedding identifiers before deployment.
