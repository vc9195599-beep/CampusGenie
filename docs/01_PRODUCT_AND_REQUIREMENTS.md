# CampusGenie Assistance — Product & Requirements

**Version:** Final consolidated hackathon specification | **Build window:** 48 hours

## Product definition
CampusGenie Assistance is a chat-first, AI-powered campus assistant. Students upload documents, ask natural-language questions, and receive concise, evidence-grounded answers with clickable source references. It is not a conventional college portal, LMS, social network, or multi-page information website. React is the conversational client for the assistant.

## Problem and value
College information is scattered across PDFs, notes, timetables, notices and platforms. CampusGenie makes that information searchable in one conversational experience and explicitly says when the available documents do not contain an answer. Trust, privacy and source traceability are core differentiators.

## Users and access
- Anyone may register using email/password or Google Sign-In.
- Verified college users receive access to approved shared college resources.
- Unverified users may use their own private documents but cannot access restricted institutional resources.
- Verification must be enforced by trusted backend logic. The exact verification method (college email, manual verification, etc.) is deployment configuration and must not be assumed.
- Students, faculty and admins have distinct permissions. Admin role assignment is trusted-only; users cannot self-promote.

## Core experience
- ChatGPT-style chat: sidebar, New Chat, saved history, main conversation, composer, file upload and Document Library.
- Default retrieval scope: user's private documents plus approved shared college documents. Students can narrow scope to selected documents.
- Student uploads are private by default. A student may submit a private document for sharing; it remains private until an authorized admin approves it.
- Uploads support single and multiple files: PDF (text-based), DOCX, TXT, MD. TXT is the primary format. Maximum working limit: 20 MB per file.
- Duplicate detection (e.g. SHA-256) warns the user but allows them to continue if they choose.
- Students may delete their own private files. Admins manage shared institutional files. Deletion removes original, extracted text, chunks and embeddings.
- Upload status: Uploading → Processing → Ready, or Failed with explanation and retry. Only Ready and authorized documents are searchable.
- Auto-categorize (Notes, Syllabus, Question Papers, Timetables, etc.); allow custom folders.
- For an in-chat upload, ask whether to save permanently to the private library or use temporarily. Temporary files are limited to the current chat/session and removed on expiry.
- Normal chats save automatically. Temporary Chat is not saved and is removed after the session/defined expiry.

## Answer behavior
- Concise answer by default; structured with headings, bullets, numbered steps or tables where useful.
- Detailed explanation is available on request; emphasize important points and preserve citations.
- Answer campus/document questions strictly from the user's permitted documents. Do not fill gaps with Gemini's general knowledge.
- If no relevant evidence is found, respond exactly: `I couldn't find this information in the available documents.`
- For unrelated questions, respond exactly: `This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents.`
- Cite actual document title and original PDF page. For TXT/DOCX/MD, cite a real heading/section or clearly labeled section/chunk; never invent a page number.
- Clickable source opens an in-app preview at the cited page/section where supported; download is also available.
- Do not fabricate citations. The application assembles citation metadata from trusted database records, not model-authored source strings.

## Languages and interaction
- Multilingual support with automatic language detection and response in the user's language; support translation while preserving validated answer and citation metadata.
- Voice input is speech-to-text only, with normal text input fallback.
- User feedback: rating and optional comment.

## Product feature set
1. AI document chatbot and private/shared document library.
2. Verified campus RAG and source explorer/clickable citations.
3. Smart Study Planner.
4. Campus Events Assistance.
5. Multilingual support and translation.
6. Voice input (speech-to-text).
7. Feedback, safety guardrails and usage/token management.
8. Lightweight admin area for document review/approval and event management.

All are product capabilities, but implement in priority order: P0 chat/RAG, citations, auth/RLS, secure uploads and grounding; P1 planner/events, translation and feedback; P2 voice and nonessential admin analytics. If any feature takes more than four hours, simplify or defer it. Do not compromise citation accuracy or security to complete feature breadth.

## Fixed technology
React + TypeScript + Tailwind CSS; Supabase Auth, PostgreSQL, Storage, Edge Functions and pgvector; Gemini API called only from server-side Edge Functions. No MongoDB, Pinecone or Express. Verify current Gemini model and embedding API support before implementation.

## File and ingestion constraints
Text-based PDFs only for MVP; no OCR for scanned PDFs. Support PDF, DOCX, TXT and MD. Extract text while preserving page/section provenance. Reject unsupported or malformed files safely.

## Acceptance criteria
- User can register/sign in and only see resources allowed by backend policy.
- Uploads can be private, temporary, or submitted for admin sharing approval.
- Only ready, approved and authorized documents are retrieved.
- Answers are grounded in retrieved content, concise by default, and cite real source metadata.
- Exact not-found and out-of-scope responses are used in their respective cases.
- User can open source preview and download permitted documents.
- Gemini and service-role secrets never reach the browser.
- RLS protects private documents, chats and user records.
- Planner and events function with validated data; multilingual answers preserve citations.
