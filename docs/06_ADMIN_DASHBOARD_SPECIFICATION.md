# CampusGenie Assistance — Lightweight Admin Specification

## Purpose
A restricted supporting module in the same application. It is not the student-facing product. Its purpose is to maintain trusted shared documents and published campus events.

## Roles
- Student: manage own private documents, ask questions, submit a document for sharing review.
- Faculty: use permitted student capabilities; elevated rights only if explicitly assigned.
- Admin: review/approve/reject sharing submissions, upload/manage official shared documents, manage events and view basic aggregate usage.
- Admin role assignment is trusted-only. First admin is manually provisioned; additional admins are assigned through an authenticated audited backend action.

## Document review
Student share request creates `pending` state while the document remains private. Admin can inspect metadata/content and approve or reject. Approved documents become shared only after successful processing (`ready`). Pending, rejected and failed documents are never included in student retrieval. Admin may revoke sharing or delete. Replaced/unapproved/deleted documents must have old chunks excluded immediately.

## Admin modules
1. Overview: counts for total, pending, approved/ready docs, events and basic usage totals.
2. Document management: list, upload, category, preview, replace, approve, reject, revoke sharing and delete.
3. Events: create, edit, publish, unpublish and delete; required title, description, date/time and venue.
4. Usage: aggregate request/token totals only; avoid exposing private message content or secrets.

## Security
Backend and RLS authorization required for every admin action. Hiding routes/buttons is not security. Students cannot approve, change visibility to shared, assign roles or read another user's private content. Storage remains private and access is authorized per request. Keep audit records for approval/rejection/replacement/deletion and role changes where feasible.

## Priorities
- P0: secure admin authorization, document queue, approve/reject, approved+Ready retrieval gate, RLS.
- P1: event CRUD/publishing and basic aggregate usage.
- P2/defer: advanced analytics, bulk approval, multi-level review, audit UI, OCR, complex user management.

## Acceptance criteria
Student cannot invoke admin APIs or view admin screens by changing routes. Pending/rejected docs never retrieve. Approved Ready docs retrieve with valid citations. Published events alone appear to students. Admin metrics do not reveal secrets or unnecessary personal content.
