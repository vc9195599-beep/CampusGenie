import { checkRateLimit, HttpError, logUsage, readBoundedJson, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import { chunkSegments } from '../_shared/chunking.ts';
import { extractDocumentSegments } from '../_shared/extraction.ts';
import { embedTexts } from '../_shared/gemini.ts';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const INSERT_BATCH_SIZE = 100;

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');
  let documentIdForCleanup: string | null = null;
  let adminClientForCleanup: Awaited<ReturnType<typeof requireAuth>>['adminClient'] | null = null;

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    await checkRateLimit(auth.adminClient, auth.user.id, 'embed', 20, 10);
    adminClientForCleanup = auth.adminClient;

    const body = await readBoundedJson<{ documentId?: string }>(req, 4096);
    const documentId = (body.documentId ?? '').trim();
    if (!documentId) {
      throw new HttpError(400, 'documentId is required.');
    }

    // Fetch document metadata using adminClient AFTER verifying owner or admin
    const { data: doc, error: docErr } = await auth.adminClient
      .from('documents')
      .select('id, owner_id, file_path, file_type, file_size, status, is_temporary')
      .eq('id', documentId)
      .maybeSingle();

    if (docErr || !doc) {
      throw new HttpError(404, 'Document not found.');
    }

    if (doc.owner_id !== auth.user.id && !auth.isAdmin) {
      throw new HttpError(403, 'Forbidden: you cannot process another user’s document.');
    }

    documentIdForCleanup = doc.id;

    // Immediately mark processing and clear stale chunks so incomplete/replaced docs are NEVER searchable
    await auth.adminClient
      .from('documents')
      .update({ status: 'processing', error_message: null })
      .eq('id', doc.id);

    await auth.adminClient.from('document_chunks').delete().eq('document_id', doc.id);

    // Download stored bytes from private Storage
    const { data: fileBlob, error: downloadErr } = await auth.adminClient.storage
      .from('campus-documents')
      .download(doc.file_path);

    if (downloadErr || !fileBlob) {
      throw new HttpError(404, 'Stored file could not be retrieved for processing.');
    }

    if (fileBlob.size <= 0 || fileBlob.size > MAX_FILE_SIZE) {
      throw new HttpError(400, 'Stored file size violates the 20 MB limit.');
    }

    const bytes = new Uint8Array(await fileBlob.arrayBuffer());

    // Extract text while preserving real pageNumber (PDF) or sectionTitle (TXT/MD/DOCX)
    const segments = await extractDocumentSegments(
      bytes,
      doc.file_type as 'pdf' | 'docx' | 'txt' | 'md',
    );

    // Chunk with overlap
    const chunks = chunkSegments(segments, { chunkSize: 1100, overlap: 180 });
    if (chunks.length === 0) {
      throw new HttpError(400, 'No text chunks could be created from this document.');
    }

    if (chunks.length > 1500) {
      throw new HttpError(
        400,
        `Document produced ${chunks.length} chunks, exceeding the 1500-chunk safety cap.`,
      );
    }

    // Generate embeddings server-side via Gemini
    const { embeddings, estimatedInputTokens } = await embedTexts(
      chunks.map((c) => c.content),
      'RETRIEVAL_DOCUMENT',
    );

    // Insert all chunks in batches (idempotent because stale chunks were cleared first)
    for (let i = 0; i < chunks.length; i += INSERT_BATCH_SIZE) {
      const slice = chunks.slice(i, i + INSERT_BATCH_SIZE).map((chunk, offset) => ({
        document_id: doc.id,
        content: chunk.content,
        page_number: chunk.pageNumber,
        section_title: chunk.sectionTitle,
        chunk_index: chunk.chunkIndex,
        embedding: embeddings[i + offset],
      }));

      const { error: insertErr } = await auth.adminClient
        .from('document_chunks')
        .insert(slice);

      if (insertErr) {
        throw new HttpError(500, `Failed to persist document chunks: ${insertErr.message}`);
      }
    }

    // Mark Ready ONLY after 100% of chunks & embeddings succeed
    const { error: readyErr } = await auth.adminClient
      .from('documents')
      .update({ status: 'ready', error_message: null })
      .eq('id', doc.id);

    if (readyErr) {
      throw new HttpError(500, 'Failed to finalize document Ready status.');
    }

    await logUsage(auth.adminClient, {
      userId: auth.user.id,
      requestType: 'embed',
      inputTokens: estimatedInputTokens,
      outputTokens: 0,
    });

    return jsonResponse(
      {
        documentId: doc.id,
        status: 'ready',
        chunksCreated: chunks.length,
        segmentsExtracted: segments.length,
      },
      200,
      origin,
    );
  } catch (err) {
    const safeMessage =
      err instanceof Error ? err.message.slice(0, 280) : 'Document processing failed.';

    // Remove partial chunks immediately so failed docs are never searchable
    if (documentIdForCleanup && adminClientForCleanup) {
      await adminClientForCleanup
        .from('document_chunks')
        .delete()
        .eq('document_id', documentIdForCleanup);

      await adminClientForCleanup
        .from('documents')
        .update({ status: 'failed', error_message: safeMessage })
        .eq('id', documentIdForCleanup);
    }

    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }

    console.error('process-document error:', safeMessage);
    return errorResponse(safeMessage, 422, origin);
  }
});
