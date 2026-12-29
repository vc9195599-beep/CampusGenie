import { checkRateLimit, HttpError, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_DOCS_PER_USER = 100;
const ALLOWED_TYPES = new Set(['pdf', 'docx', 'txt', 'md']);
const ALLOWED_CATEGORIES = new Set([
  'Notes',
  'Syllabus',
  'Question Papers',
  'Timetables',
  'Notices',
  'Handbook',
  'General',
]);

function sanitizeFilename(name: string, ext: string): string {
  const base = name
    .replace(/[/\\]/g, '_')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 80);
  return `${base || 'document'}.${ext}`;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    await checkRateLimit(auth.adminClient, auth.user.id, 'upload', 30, 10);

    const body = (await req.json()) as {
      title?: string;
      fileName?: string;
      fileType?: string;
      fileSize?: number;
      fileHash?: string;
      category?: string;
      isTemporary?: boolean;
      sessionToken?: string | null;
    };

    const fileType = (body.fileType ?? '').toLowerCase();
    if (!ALLOWED_TYPES.has(fileType)) {
      throw new HttpError(400, 'Unsupported file type. Allowed: pdf, docx, txt, md.');
    }

    const fileSize = Number(body.fileSize ?? 0);
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
      throw new HttpError(400, 'File size must be between 1 byte and 20 MB.');
    }

    const fileHash = (body.fileHash ?? '').trim();
    if (fileHash.length < 16 || fileHash.length > 128) {
      throw new HttpError(400, 'Valid SHA-256 file hash is required.');
    }

    const { count } = await auth.adminClient
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', auth.user.id)
      .eq('is_temporary', false);

    if ((count ?? 0) >= MAX_DOCS_PER_USER && !auth.isAdmin) {
      throw new HttpError(429, `Document library limit reached (${MAX_DOCS_PER_USER} documents).`);
    }

    const docId = crypto.randomUUID();
    const safeName = sanitizeFilename(body.fileName ?? `document.${fileType}`, fileType);
    const filePath = `${auth.user.id}/${docId}/${safeName}`;
    const title = (body.title ?? safeName).replace(/\s+/g, ' ').trim().slice(0, 200) || 'Untitled';
    const category = ALLOWED_CATEGORIES.has(body.category ?? '') ? body.category! : 'General';
    const isTemporary = Boolean(body.isTemporary);
    const expiresAt = isTemporary
      ? new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
      : null;

    const { data: doc, error: insertErr } = await auth.adminClient
      .from('documents')
      .insert({
        id: docId,
        title,
        category,
        owner_id: auth.user.id,
        visibility: 'private',
        share_status: 'not_submitted',
        file_path: filePath,
        file_type: fileType,
        file_size: fileSize,
        file_hash: fileHash,
        status: 'uploading',
        is_temporary: isTemporary,
        session_token: isTemporary ? (body.sessionToken ?? null) : null,
        expires_at: expiresAt,
        uploaded_by: auth.user.id,
      })
      .select('id, file_path, status')
      .single();

    if (insertErr || !doc) {
      throw new HttpError(500, insertErr?.message ?? 'Failed to initialize document record.');
    }

    const { data: signedUpload, error: signErr } = await auth.adminClient.storage
      .from('campus-documents')
      .createSignedUploadUrl(filePath);

    if (signErr || !signedUpload) {
      await auth.adminClient.from('documents').delete().eq('id', docId);
      throw new HttpError(500, signErr?.message ?? 'Failed to issue upload URL.');
    }

    return jsonResponse(
      {
        documentId: doc.id,
        filePath: doc.file_path,
        uploadUrl: signedUpload.signedUrl,
        uploadToken: signedUpload.token,
      },
      201,
      origin,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('upload-document error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('Internal upload initialization error.', 500, origin);
  }
});
