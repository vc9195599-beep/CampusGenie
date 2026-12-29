# Code Review Guidelines — CampusGenie Assistance

Start every review summary with the finding count (e.g. `0 blocking findings` or `2 P1, 1 P2`). State plainly when nothing needs fixing.

## What failure looks like in this repo
- **SQL / RLS / Storage (`supabase/migrations/`):** A student can read another user's private document/chat/chunk, self-promote role or verification status, retrieve pending/rejected/failed/expired docs, or call an admin RPC as `anon`/`student`. Never use `current_user` for caller identity inside a `SECURITY DEFINER` function.
- **Edge Functions (`supabase/functions/`):** Missing `requireAuth()`, trusting client-supplied `userId` or citation metadata, bypassing `userClient` RLS in retrieval, missing rate limits/size caps, or leaking `GEMINI_API_KEY` / `SUPABASE_SERVICE_ROLE_KEY`.
- **Chat & RAG (`rag.ts`, `chat/`, `translate-answer/`):** Inventing facts, altering exact not-found/out-of-scope strings, inventing page numbers for TXT/MD/DOCX, or passing untrusted text without escaping/sanitizing.
- **Frontend (`src/`):** Raw HTML rendering, unsafe URL protocols, non-2xx Edge Function errors silently falling back to weaker paths, stale async responses overwriting newer UI state, or exposing secrets via `VITE_*`.
- **Docs:** Claims that contradict code or omit required deployment steps.

## Review rules
- Require exact `file:line` evidence for every finding.
- Separate severity (**P0–P3**) from origin/status (**Introduced**, **Regression**, **Pre-existing**).
- Cap style/nit comments at 3; skip pure formatting already enforced by ESLint / TypeScript.
- Do not repeat a finding that is already fixed or resolved with a reason.
- After 3 review rounds on the same change, pause and reconsider the approach.

## Paths to skip during routine AI review
- `dist/`
- `node_modules/`
- `package-lock.json`
- `demo_data/` *(verify only that files remain clearly labeled `DEMO SAMPLE ONLY`)*
