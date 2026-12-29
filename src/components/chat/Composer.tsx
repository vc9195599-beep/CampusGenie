import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  ImagePlus,
  Lock,
  Mic,
  MicOff,
  Paperclip,
  X,
} from 'lucide-react';
import type { RetrievalScope, RetrievalScopeMode } from '../../types/chat';
import type { DocumentRecord } from '../../types/database';
import { useSpeechInput } from '../../hooks/useSpeechInput';
import { validateImageFile, type ValidatedImageInfo } from '../../lib/imageValidation';
import { formatFileSize } from '../../lib/fileValidation';

export interface SelectedChatImage {
  file: File;
  info: ValidatedImageInfo;
  previewUrl: string;
}

interface ComposerProps {
  onSend: (message: string, image?: SelectedChatImage | null) => void;
  scope: RetrievalScope;
  onScopeChange: (scope: RetrievalScope) => void;
  availableDocuments?: DocumentRecord[];
  onAttachClick: () => void;
  disabled?: boolean;
  isTemporaryChat: boolean;
}

const SCOPE_OPTIONS: {
  mode: RetrievalScopeMode;
  label: string;
  description: string;
}[] = [
  {
    mode: 'all_permitted',
    label: 'All permitted docs',
    description: 'Your private docs + approved shared college resources',
  },
  {
    mode: 'private_only',
    label: 'Private library only',
    description: 'Search only documents you uploaded',
  },
  {
    mode: 'selected',
    label: 'Selected documents',
    description: 'Narrow scope to specific Ready documents',
  },
];

export function Composer({
  onSend,
  scope,
  onScopeChange,
  availableDocuments = [],
  onAttachClick,
  disabled = false,
  isTemporaryChat,
}: ComposerProps) {
  const [value, setValue] = useState('');
  const [isScopeOpen, setIsScopeOpen] = useState(false);
  const [selectedImage, setSelectedImage] = useState<SelectedChatImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scopeMenuRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const speech = useSpeechInput((transcript) => {
    setValue((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
    textareaRef.current?.focus();
  });

  // Auto-resize textarea cleanly up to ~180px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  // Revoke object URL on unmount to avoid leaking image preview memory
  useEffect(() => {
    return () => {
      if (selectedImage?.previewUrl) {
        URL.revokeObjectURL(selectedImage.previewUrl);
      }
    };
  }, [selectedImage]);

  // Close scope dropdown on outside click or Escape
  useEffect(() => {
    if (!isScopeOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        scopeMenuRef.current &&
        !scopeMenuRef.current.contains(event.target as Node)
      ) {
        setIsScopeOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setIsScopeOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isScopeOpen]);

  const handleImagePick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImageError(null);
    const result = await validateImageFile(file);
    if (!result.valid) {
      setImageError(result.error);
      return;
    }

    if (selectedImage?.previewUrl) {
      URL.revokeObjectURL(selectedImage.previewUrl);
    }

    const previewUrl = URL.createObjectURL(file);
    setSelectedImage({ file, info: result.info, previewUrl });
    textareaRef.current?.focus();
  };

  const clearSelectedImage = () => {
    if (selectedImage?.previewUrl) {
      URL.revokeObjectURL(selectedImage.previewUrl);
    }
    setSelectedImage(null);
    setImageError(null);
  };

  const submit = () => {
    const trimmed = value.trim();
    if ((!trimmed && !selectedImage) || disabled) return;

    const imageToSend = selectedImage;
    onSend(trimmed, imageToSend);
    setValue('');
    setSelectedImage(null);
    setImageError(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const handleVoiceClick = () => {
    speech.toggle();
  };

  const activeScopeOption =
    SCOPE_OPTIONS.find((opt) => opt.mode === scope.mode) ?? SCOPE_OPTIONS[0];

  const readyDocs = availableDocuments.filter((d) => d.status === 'ready');
  const scopeLabel =
    scope.mode === 'selected' && scope.selectedDocumentIds.length > 0
      ? `${scope.selectedDocumentIds.length} selected`
      : activeScopeOption.label;

  const toggleDocSelection = (docId: string) => {
    const exists = scope.selectedDocumentIds.includes(docId);
    const nextIds = exists
      ? scope.selectedDocumentIds.filter((id) => id !== docId)
      : [...scope.selectedDocumentIds, docId];
    onScopeChange({ mode: 'selected', selectedDocumentIds: nextIds });
  };

  const canSend = Boolean((value.trim() || selectedImage) && !disabled);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 sm:px-6">
      {imageError && (
        <div
          role="alert"
          className="mb-2 flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-1.5 text-xs text-red-700 dark:text-red-300"
        >
          <span>{imageError}</span>
          <button
            type="button"
            onClick={() => setImageError(null)}
            className="ml-3 font-medium hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {(speech.notice || speech.isListening) && (
        <div
          role="status"
          className={`mb-2 flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs ${
            speech.isListening
              ? 'border-accent/40 bg-accent-soft text-accent'
              : 'border-border bg-surface-elevated text-ink-muted'
          }`}
        >
          <span>
            {speech.isListening
              ? 'Listening... speak your question (click mic to stop).'
              : speech.notice}
          </span>
          {speech.notice && (
            <button
              type="button"
              onClick={speech.clearNotice}
              className="ml-3 font-medium text-ink hover:underline"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-surface shadow-sm transition focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15">
        {/* Selected image preview chip */}
        {selectedImage && (
          <div className="px-3.5 pt-3">
            <div className="inline-flex max-w-full items-center gap-2.5 rounded-xl border border-border bg-surface-elevated p-2">
              <img
                src={selectedImage.previewUrl}
                alt={`Preview of ${selectedImage.info.displayName}`}
                className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-border"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-ink">
                  {selectedImage.info.displayName}
                </p>
                <p className="text-[10px] text-ink-subtle">
                  {selectedImage.info.ext.toUpperCase()} · {formatFileSize(selectedImage.file.size)} · Vision Q&amp;A
                </p>
              </div>
              <button
                type="button"
                onClick={clearSelectedImage}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition hover:bg-sidebar-hover hover:text-ink"
                aria-label="Remove selected image"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <label htmlFor="chat-composer" className="sr-only">
          Ask a question about your documents or uploaded image
        </label>
        <textarea
          id="chat-composer"
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder={
            selectedImage
              ? 'Ask about this image (or send without a question to extract text)...'
              : isTemporaryChat
                ? 'Ask in temporary chat (not saved)...'
                : 'Ask about your documents or upload a notice, timetable, or note image...'
          }
          className="block max-h-[180px] w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-[15px] leading-relaxed text-ink placeholder:text-ink-subtle focus:outline-none disabled:opacity-60"
        />

        <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          <div className="flex min-w-0 items-center gap-1">
            {/* Hidden image picker */}
            <input
              ref={imageInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => void handleImagePick(e)}
            />

            {/* Image attachment button */}
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={disabled}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-accent disabled:opacity-50"
              aria-label="Upload image for analysis (JPG, PNG, WEBP, max 10 MB)"
              title="Upload image (JPG, PNG, WEBP, max 10 MB)"
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Document attachment button (RAG library) */}
            <button
              type="button"
              onClick={onAttachClick}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink"
              aria-label="Attach documents (PDF, DOCX, TXT, MD)"
              title="Attach documents for RAG (PDF, DOCX, TXT, MD)"
            >
              <Paperclip className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Scope selector (only shown when asking document RAG questions) */}
            {!selectedImage && (
              <div className="relative" ref={scopeMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsScopeOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={isScopeOpen}
                  aria-label="Select document retrieval scope"
                  className="flex h-8 max-w-[200px] items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-xs font-medium text-ink-muted transition hover:border-border hover:bg-surface-elevated hover:text-ink"
                >
                  {scope.mode === 'private_only' ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                  )}
                  <span className="truncate">{scopeLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                </button>

                {isScopeOpen && (
                  <div
                    role="listbox"
                    aria-label="Document scope options"
                    className="absolute bottom-10 left-0 z-30 w-80 rounded-xl border border-border bg-surface p-1.5 shadow-lg"
                  >
                    {SCOPE_OPTIONS.map((option) => {
                      const selected = scope.mode === option.mode;
                      return (
                        <button
                          key={option.mode}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            onScopeChange({
                              mode: option.mode,
                              selectedDocumentIds:
                                option.mode === 'selected'
                                  ? scope.selectedDocumentIds
                                  : [],
                            });
                            if (option.mode !== 'selected') {
                              setIsScopeOpen(false);
                            }
                          }}
                          className={`w-full rounded-lg px-3 py-2 text-left transition ${
                            selected
                              ? 'bg-accent-soft text-accent'
                              : 'text-ink hover:bg-surface-elevated'
                          }`}
                        >
                          <p className="text-xs font-semibold">{option.label}</p>
                          <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                            {option.description}
                          </p>
                        </button>
                      );
                    })}

                    {scope.mode === 'selected' && (
                      <div className="mt-1.5 border-t border-border pt-1.5">
                        {readyDocs.length === 0 ? (
                          <p className="px-3 py-2 text-[11px] text-ink-subtle">
                            No Ready documents yet. Only Ready documents can be selected for retrieval.
                          </p>
                        ) : (
                          <div className="max-h-40 space-y-0.5 overflow-y-auto px-1">
                            {readyDocs.map((doc) => {
                              const isChecked = scope.selectedDocumentIds.includes(doc.id);
                              return (
                                <button
                                  key={doc.id}
                                  type="button"
                                  onClick={() => toggleDocSelection(doc.id)}
                                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface-elevated"
                                >
                                  <span
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                      isChecked
                                        ? 'border-accent bg-accent text-white'
                                        : 'border-border bg-surface'
                                    }`}
                                  >
                                    {isChecked && <Check className="h-3 w-3" aria-hidden="true" />}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate text-ink">
                                    {doc.title}
                                  </span>
                                  <span className="shrink-0 text-[10px] text-ink-subtle">
                                    {doc.visibility === 'shared' ? 'Shared' : 'Private'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Voice-to-text button */}
            <button
              type="button"
              onClick={handleVoiceClick}
              aria-pressed={speech.isListening}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                speech.isListening
                  ? 'animate-pulse bg-red-500/15 text-red-600 dark:text-red-400'
                  : 'text-ink-muted hover:bg-surface-elevated hover:text-ink'
              }`}
              aria-label={
                speech.isListening
                  ? 'Stop voice input'
                  : speech.isSupported
                    ? 'Start voice input (speech-to-text)'
                    : 'Voice input unavailable in this browser'
              }
              title={
                speech.isSupported
                  ? speech.isListening
                    ? 'Stop listening'
                    : 'Voice input (speech-to-text)'
                  : 'Voice input unavailable — use text input'
              }
            >
              {speech.isSupported ? (
                <Mic className="h-4 w-4" aria-hidden="true" />
              ) : (
                <MicOff className="h-4 w-4 opacity-60" aria-hidden="true" />
              )}
            </button>

            {/* Send button */}
            <button
              type="submit"
              onClick={submit}
              disabled={!canSend}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-border disabled:text-ink-subtle"
              aria-label="Send message"
            >
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-ink-subtle">
        Document Q&amp;A uses your authorized RAG library. Uploaded images use private Gemini Vision analysis. Translation runs 100% locally on your device.
      </p>
    </div>
  );
}
