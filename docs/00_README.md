# CampusGenie Assistance — Final Markdown Documentation Pack

CampusGenie Assistance is a **chat-first AI campus assistant**, not a conventional college website or portal. Students upload documents and ask questions; answers are grounded only in their permitted private files and approved shared college documents, with clickable source references.

## Files
1. `01_PRODUCT_AND_REQUIREMENTS.md` — product definition, decisions, requirements and acceptance criteria.
2. `02_SYSTEM_ARCHITECTURE_AND_WORKFLOWS.md` — architecture and user/document/chat workflows.
3. `03_DATABASE_BACKEND_API_AND_SECURITY.md` — schema, Edge Functions, RLS, Storage and security.
4. `04_AI_RAG_GEMINI_AND_CHATBOT_CAPABILITIES.md` — RAG, grounding, multilingual support and safety.
5. `05_FRONTEND_TESTING_DEPLOYMENT_AND_DEMO.md` — interface, build order, QA and demo.
6. `06_ADMIN_DASHBOARD_SPECIFICATION.md` — lightweight restricted admin module.
7. `07_MASTER_PROMPT_CAMPUSGENIE_ASSISTANCE.md` — give this to the coding AI as its project-wide instruction.
8. `08_STAGEWISE_DEVELOPMENT_PROMPTS.md` — execute sequentially, one stage at a time.

## Fixed stack
React + TypeScript + Tailwind CSS; Supabase Auth, PostgreSQL, Storage, Edge Functions and pgvector; Gemini API only from server-side Edge Functions. No MongoDB, Pinecone or Express.

## Core grounding rule
Answer only from authorized documents. If evidence is missing, return exactly:

> I couldn't find this information in the available documents.

For unrelated questions, return exactly:

> This question is outside CampusGenie's document-based assistance scope. Please ask a question related to your available documents.

Citations must come from stored metadata, never be invented by the model. PDF citations use original page numbers; other formats use real section/heading references.

## Important implementation defaults
- Anyone can register; verified college users gain restricted shared-resource access. Verification method is configurable.
- Email/password and Google Sign-In.
- Private uploads by default; admin approval required for sharing.
- PDF, DOCX, TXT, MD; TXT prioritized; 20 MB/file working limit; no scanned-PDF OCR in MVP.
- Default retrieval: own private + approved shared documents; selected-doc filter narrows scope.
- Normal chat history persists; Temporary Chat does not.
- Ask whether in-chat uploads are permanent or temporary.
- Build core RAG, citations, authentication and security first; add planner, events, translation, voice and feedback in stages.

## How to use
Read files 01–06, give file 07 to the coding AI, then run file 08 stage by stage. Require a review/approval checkpoint after every stage. Do not ask the coding AI to build the entire product in one unreviewed pass.
