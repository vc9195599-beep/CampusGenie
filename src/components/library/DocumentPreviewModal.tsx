import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Download,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import type { DocumentRecord } from '../../types/database';
import { formatFileSize } from '../../lib/fileValidation';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { DocumentStatusBadge, ShareStatusBadge } from './StatusBadge';
import { MarkdownRenderer } from '../ui/MarkdownRenderer';

interface VerifiedChunkInfo {
  id: string;
  content: string;
  page_number: number | null;
  section_title: string | null;
  chunk_index: number;
}

interface DocumentPreviewModalProps {
  document: DocumentRecord | null;
  initialPage?: number | null;
  initialSection?: string | null;
  chunkId?: string | null;
  onClose: () => void;
  getSignedUrl: (filePath: string) => Promise<{ url: string | null; error: string | null }>;
}

export function DocumentPreviewModal({
  document: doc,
  initialPage,
  initialSection,
  chunkId,
  onClose,
  getSignedUrl,
}: DocumentPreviewModalProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [verifiedChunk, setVerifiedChunk] = useState<VerifiedChunkInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const highlightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!doc) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSignedUrl(null);
    setTextContent(null);
    setVerifiedChunk(null);

    const supabase = getSupabaseClient();
    const chunkPromise =
      chunkId && supabase
        ? supabase
            .from('document_chunks')
            .select('id, content, page_number, section_title, chunk_index')
            .eq('id', chunkId)
            .eq('document_id', doc.id)
            .maybeSingle()
        : Promise.resolve({ data: null });

    Promise.all([getSignedUrl(doc.file_path), chunkPromise]).then(
      async ([urlRes, chunkRes]) => {
        if (!active) return;

        if (chunkRes.data) {
          setVerifiedChunk(chunkRes.data as VerifiedChunkInfo);
        }

        if (urlRes.error || !urlRes.url) {
          setError(urlRes.error ?? 'Unable to open document preview.');
          setLoading(false);
          return;
        }

        setSignedUrl(urlRes.url);

        if (doc.file_type === 'txt' || doc.file_type === 'md') {
          try {
            const response = await fetch(urlRes.url);
            if (!response.ok) throw new Error('Could not fetch text preview.');
            const text = await response.text();
            if (active) setTextContent(text);
          } catch (err) {
            if (active) {
              setError(err instanceof Error ? err.message : 'Preview load failed.');
            }
          }
        }
        if (active) setLoading(false);
      },
    );

    return () => {
      active = false;
    };
  }, [doc, chunkId, getSignedUrl]);

  useEffect(() => {
    if (!loading && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, textContent, verifiedChunk]);

  useEffect(() => {
    if (!doc) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [doc, onClose]);

  const effectivePage = verifiedChunk?.page_number ?? initialPage ?? null;
  const effectiveSection = verifiedChunk?.section_title ?? initialSection ?? null;

  // Split TXT content around the verified cited excerpt or section title for safe highlight & auto-scroll.
  const splitTxt = useMemo(() => {
    if (!textContent || doc?.file_type !== 'txt') return null;
    const snippet = verifiedChunk?.content?.trim().slice(0, 120) || effectiveSection?.trim();
    if (!snippet) return null;
    const idx = textContent.toLowerCase().indexOf(snippet.toLowerCase());
    if (idx === -1) return null;
    return {
      before: textContent.slice(0, idx),
      match: textContent.slice(idx, idx + (verifiedChunk?.content?.length ? Math.min(verifiedChunk.content.length, 600) : snippet.length)),
      after: textContent.slice(idx + (verifiedChunk?.content?.length ? Math.min(verifiedChunk.content.length, 600) : snippet.length)),
    };
  }, [textContent, doc?.file_type, verifiedChunk, effectiveSection]);

  if (!doc) return null;

  const pdfViewerUrl =
    signedUrl && doc.file_type === 'pdf'
      ? effectivePage && effectivePage >= 1
        ? `${signedUrl}#page=${effectivePage}`
        : signedUrl
      : null;

  const locatorLabel =
    doc.file_type === 'pdf' && effectivePage
      ? `Page ${effectivePage}`
      : effectiveSection
        ? `Section: ${effectiveSection}`
        : verifiedChunk
          ? `Chunk #${verifiedChunk.chunk_index + 1}`
          : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-title"
    >
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="doc-preview-title"
                className="truncate text-base font-semibold text-ink"
              >
                {doc.title}
              </h2>
              <DocumentStatusBadge status={doc.status} />
              <ShareStatusBadge
                shareStatus={doc.share_status}
                isTemporary={doc.is_temporary}
              />
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              {doc.category} · {doc.file_type.toUpperCase()} · {formatFileSize(doc.file_size)}
              {locatorLabel ? ` · ${locatorLabel}` : ''}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {signedUrl && (
              <a
                href={signedUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                download
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/40 hover:text-accent"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Verified cited excerpt panel (always sourced from DB under RLS) */}
        {verifiedChunk && (
          <div className="shrink-0 border-b border-accent/25 bg-accent-soft px-4 py-3 sm:px-5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-accent">
              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Verified cited passage{locatorLabel ? ` (${locatorLabel})` : ''}
              </span>
            </div>
            <p className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg bg-surface/80 px-3 py-2 text-xs leading-relaxed text-ink">
              {verifiedChunk.content}
            </p>
          </div>
        )}

        {/* Status messages */}
        {(doc.error_message || doc.rejection_reason) && (
          <div className="shrink-0 space-y-1 border-b border-border bg-amber-500/5 px-5 py-2 text-xs text-amber-800 dark:text-amber-200">
            {doc.error_message && <p>Processing note: {doc.error_message}</p>}
            {doc.rejection_reason && <p>Rejection reason: {doc.rejection_reason}</p>}
          </div>
        )}

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-surface-elevated">
          {loading ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-ink-muted">
              <Loader2 className="h-6 w-6 animate-spin text-accent" aria-hidden="true" />
              <span>Loading authorized preview...</span>
            </div>
          ) : error ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <AlertCircle className="h-7 w-7 text-red-500" aria-hidden="true" />
              <p className="text-sm font-medium text-ink">Preview unavailable</p>
              <p className="max-w-md text-xs text-ink-muted">{error}</p>
            </div>
          ) : pdfViewerUrl ? (
            <iframe
              title={`Preview of ${doc.title}`}
              src={pdfViewerUrl}
              referrerPolicy="no-referrer"
              className="h-full w-full flex-1 border-0 bg-white"
            />
          ) : doc.file_type === 'md' && textContent !== null ? (
            <div className="mx-auto w-full max-w-3xl bg-surface p-6 shadow-xs sm:my-4 sm:rounded-xl sm:border sm:border-border">
              <MarkdownRenderer content={textContent} />
            </div>
          ) : doc.file_type === 'txt' && textContent !== null ? (
            <div className="mx-auto w-full max-w-3xl bg-surface p-6 shadow-xs sm:my-4 sm:rounded-xl sm:border sm:border-border">
              {splitTxt ? (
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-ink">
                  {splitTxt.before}
                  <mark
                    ref={highlightRef}
                    className="rounded bg-accent-soft px-1 py-0.5 text-ink ring-1 ring-accent/40"
                  >
                    {splitTxt.match}
                  </mark>
                  {splitTxt.after}
                </pre>
              ) : (
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-ink">
                  {textContent}
                </pre>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <FileText className="h-10 w-10 text-accent" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">
                In-browser preview is not available for DOCX files
              </p>
              <p className="max-w-md text-xs leading-relaxed text-ink-muted">
                {verifiedChunk
                  ? 'The exact cited passage from the database is shown above. Download the original DOCX to inspect full formatting.'
                  : 'Text inside DOCX files is extracted server-side for RAG search and section citations. Use the Download button above to open the original file locally.'}
              </p>
              {signedUrl && (
                <a
                  href={signedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  download
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download {doc.file_type.toUpperCase()}
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
