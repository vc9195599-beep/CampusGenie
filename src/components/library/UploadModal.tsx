import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileUp,
  FolderLock,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORIES,
  formatFileSize,
  validateDocumentFile,
  type ValidatedFileInfo,
} from '../../lib/fileValidation';
import { computeFileSha256 } from '../../lib/fileHash';
import type {
  DocumentCategory,
  DocumentRecord,
  FolderRecord,
} from '../../types/database';
import type { UploadDocumentParams, UploadResult } from '../../hooks/useDocuments';

interface QueueItem {
  id: string;
  file: File;
  info?: ValidatedFileInfo;
  fileHash?: string;
  category: DocumentCategory;
  state: 'validating' | 'duplicate_warning' | 'uploading' | 'done' | 'error';
  message?: string;
  duplicateOfTitle?: string;
}

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** When opened from chat composer, prompts the user to choose permanent vs temporary. */
  fromChat?: boolean;
  defaultTemporary?: boolean;
  tempSessionToken?: string | null;
  folders: FolderRecord[];
  findDuplicateByHash: (hash: string) => DocumentRecord | undefined;
  uploadSingleDocument: (params: UploadDocumentParams) => Promise<UploadResult>;
  onUploadComplete?: (uploaded: DocumentRecord[], isTemporary: boolean) => void;
}

export function UploadModal({
  isOpen,
  onClose,
  fromChat = false,
  defaultTemporary = false,
  tempSessionToken = null,
  folders,
  findDuplicateByHash,
  uploadSingleDocument,
  onUploadComplete,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isTemporary, setIsTemporary] = useState(defaultTemporary);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);

  useEffect(() => {
    setIsTemporary(defaultTemporary);
  }, [defaultTemporary, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const executeUpload = async (item: QueueItem) => {
    if (!item.info || !item.fileHash) return;
    updateItem(item.id, { state: 'uploading', message: 'Uploading to private storage...' });

    const result = await uploadSingleDocument({
      file: item.file,
      info: item.info,
      fileHash: item.fileHash,
      category: item.category,
      folderId: isTemporary ? null : selectedFolderId || null,
      isTemporary,
      tempSessionToken,
    });

    if (result.error) {
      updateItem(item.id, { state: 'error', message: result.error });
    } else {
      updateItem(item.id, {
        state: 'done',
        message: 'Uploaded. Processing starts automatically when Stage 5 pipeline is live.',
      });
      if (result.document) {
        onUploadComplete?.([result.document], isTemporary);
      }
    }
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const newItems: QueueItem[] = files.map((file) => ({
      id: crypto.randomUUID(),
      file,
      category: 'General',
      state: 'validating',
      message: 'Validating file type and size...',
    }));

    setQueue((prev) => [...newItems, ...prev]);

    for (const item of newItems) {
      const validation = await validateDocumentFile(item.file);
      if (!validation.valid) {
        updateItem(item.id, { state: 'error', message: validation.error });
        continue;
      }

      const fileHash = await computeFileSha256(item.file);
      const duplicate = findDuplicateByHash(fileHash);

      if (duplicate) {
        updateItem(item.id, {
          info: validation.info,
          fileHash,
          category: validation.info.suggestedCategory,
          state: 'duplicate_warning',
          duplicateOfTitle: duplicate.title,
          message: `Matches an existing document: "${duplicate.title}".`,
        });
        continue;
      }

      const readyItem: QueueItem = {
        ...item,
        info: validation.info,
        fileHash,
        category: validation.info.suggestedCategory,
      };
      updateItem(item.id, {
        info: validation.info,
        fileHash,
        category: validation.info.suggestedCategory,
      });
      await executeUpload(readyItem);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleClose = () => {
    setQueue([]);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        <div className="flex shrink-0 items-start justify-between border-b border-border px-5 py-4">
          <div>
            <h2 id="upload-modal-title" className="text-base font-semibold text-ink">
              Upload documents
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Text-based PDF, DOCX, TXT, or MD · Max 20 MB per file · No scanned-PDF OCR in MVP
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink"
            aria-label="Close upload dialog"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Save permanently vs Use temporarily choice */}
          {fromChat && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-ink">
                Where should these uploads be saved?
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setIsTemporary(false)}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                    !isTemporary
                      ? 'border-accent bg-accent-soft'
                      : 'border-border bg-surface hover:bg-surface-elevated'
                  }`}
                >
                  <FolderLock className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-ink">Save to private library</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                      Persists across future chats until you delete it. Private by default.
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setIsTemporary(true)}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                    isTemporary
                      ? 'border-amber-500 bg-amber-500/10'
                      : 'border-border bg-surface hover:bg-surface-elevated'
                  }`}
                >
                  <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-ink">Use temporarily</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                      Current chat session only. Removed when session ends or expires.
                    </p>
                  </div>
                </button>
              </div>
            </fieldset>
          )}

          {/* Optional folder selector (permanent only) */}
          {!isTemporary && folders.length > 0 && (
            <div>
              <label
                htmlFor="upload-folder-select"
                className="mb-1 block text-xs font-medium text-ink-muted"
              >
                Save to folder (optional)
              </label>
              <select
                id="upload-folder-select"
                value={selectedFolderId}
                onChange={(e) => setSelectedFolderId(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface-elevated px-3 py-2 text-xs text-ink"
              >
                <option value="">No folder (root library)</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
              isDragging
                ? 'border-accent bg-accent-soft'
                : 'border-border bg-surface-elevated hover:border-accent/50'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              className="sr-only"
              onChange={(e) => {
                if (e.target.files) {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <FileUp className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-medium text-ink">
              Drop files here, or click to browse
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Supports multiple PDF, DOCX, TXT, and MD files (TXT prioritized)
            </p>
          </div>

          {/* Queue */}
          {queue.length > 0 && (
            <div className="space-y-2.5" aria-label="Upload queue">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-border bg-surface p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-ink">
                        {item.file.name}
                      </p>
                      <p className="text-[11px] text-ink-subtle">
                        {formatFileSize(item.file.size)}
                        {item.info ? ` · ${item.info.fileType.toUpperCase()}` : ''}
                      </p>
                    </div>
                    {item.state === 'validating' || item.state === 'uploading' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
                    ) : item.state === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                    ) : item.state === 'duplicate_warning' ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                    ) : (
                      <Upload className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
                    )}
                  </div>

                  {item.message && (
                    <p
                      className={`mt-1.5 text-[11px] leading-snug ${
                        item.state === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : item.state === 'duplicate_warning'
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-ink-muted'
                      }`}
                    >
                      {item.message}
                    </p>
                  )}

                  {item.state === 'duplicate_warning' && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Category for duplicate upload"
                        value={item.category}
                        onChange={(e) =>
                          updateItem(item.id, {
                            category: e.target.value as DocumentCategory,
                          })
                        }
                        className="rounded-lg border border-border bg-surface-elevated px-2 py-1 text-[11px] text-ink"
                      >
                        {DOCUMENT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void executeUpload(item)}
                        className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover"
                      >
                        Continue anyway
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setQueue((prev) => prev.filter((q) => q.id !== item.id))
                        }
                        className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {item.state === 'error' && item.info && item.fileHash && (
                    <button
                      type="button"
                      onClick={() => void executeUpload(item)}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/40"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Retry upload
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg bg-surface-elevated px-4 py-1.5 text-xs font-medium text-ink transition hover:bg-sidebar-hover"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
