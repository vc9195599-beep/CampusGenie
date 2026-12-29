import { useEffect, useRef, useState } from 'react';
import {
  BookOpenCheck,
  Globe,
  Image as ImageIcon,
  Info,
  Languages,
  Loader2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import type { ChatMessage, Citation } from '../../types/chat';
import { getLanguageByCode, ON_DEVICE_LANGUAGES } from '../../lib/indianLanguages';
import type { TranslatedEntry } from '../../hooks/useLocalTranslation';
import { MarkdownRenderer } from '../ui/MarkdownRenderer';

interface MessageBubbleProps {
  message: ChatMessage;
  translation?: TranslatedEntry;
  isTranslating?: boolean;
  onExplainMore?: (message: ChatMessage) => void;
  onSelectCitation?: (citation: Citation) => void;
  onFeedback?: (message: ChatMessage, rating: 'up' | 'down', comment?: string) => void;
  onTranslate?: (message: ChatMessage, targetLanguage: string) => void;
  onToggleOriginal?: (messageId: string) => void;
}

export function MessageBubble({
  message,
  translation,
  isTranslating = false,
  onExplainMore,
  onSelectCitation,
  onFeedback,
  onTranslate,
  onToggleOriginal,
}: MessageBubbleProps) {
  const [selectedRating, setSelectedRating] = useState<'up' | 'down' | null>(null);
  const [showTranslateMenu, setShowTranslateMenu] = useState(false);
  const [showDownFeedbackForm, setShowDownFeedbackForm] = useState(false);
  const [downComment, setDownComment] = useState('');
  const translateMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showTranslateMenu) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        translateMenuRef.current &&
        !translateMenuRef.current.contains(event.target as Node)
      ) {
        setShowTranslateMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowTranslateMenu(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showTranslateMenu]);

  const showingTranslated = Boolean(translation && !translation.showOriginal);
  const displayedText = showingTranslated ? translation!.text : message.content;
  const activeLangMeta = showingTranslated
    ? getLanguageByCode(translation!.targetLang)
    : getLanguageByCode('en');

  if (message.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1">
        <div
          dir={activeLangMeta.dir}
          className="max-w-[85%] space-y-2 rounded-2xl rounded-br-md bg-user-bubble px-4 py-2.5 text-[15px] leading-relaxed text-ink sm:max-w-[75%]"
        >
          {message.imagePreviewUrl && (
            <img
              src={message.imagePreviewUrl}
              alt={message.imageName ? `Uploaded image: ${message.imageName}` : 'Uploaded image'}
              referrerPolicy="no-referrer"
              className="max-h-60 w-auto rounded-xl object-contain ring-1 ring-border"
            />
          )}
          <p className="whitespace-pre-wrap break-words">{displayedText}</p>
        </div>

        {/* Allow translating user-visible message locally too */}
        {translation && (
          <div className="flex items-center gap-1.5 text-[10px] text-ink-subtle">
            <span>
              {showingTranslated
                ? `On-device (${activeLangMeta.nativeName})`
                : 'Original'}
            </span>
            <button
              type="button"
              onClick={() => onToggleOriginal?.(message.id)}
              className="font-medium text-accent hover:underline"
            >
              {showingTranslated ? 'Show original' : `Show ${getLanguageByCode(translation.targetLang).nativeName}`}
            </button>
          </div>
        )}
      </div>
    );
  }

  const isSystemNotice = message.status === 'system_notice';
  const hasCitations = Boolean(message.citations && message.citations.length > 0);
  const canShowActions = !isSystemNotice && message.status === 'answered';
  const isImageAnswer = message.sourceType === 'image';

  return (
    <div className="flex items-start gap-3">
      <div
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
          isSystemNotice
            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
            : 'bg-accent-soft text-accent'
        }`}
        aria-hidden="true"
      >
        {isSystemNotice ? (
          <Info className="h-4 w-4" />
        ) : isImageAnswer ? (
          <ImageIcon className="h-4 w-4" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-2.5">
        {/* Source kind pill (image vision vs document RAG) */}
        {canShowActions && isImageAnswer && (
          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/25 bg-accent-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
            <ImageIcon className="h-3 w-3" aria-hidden="true" />
            Image analysis
          </span>
        )}

        {/* Active on-device translation indicator */}
        {translation && (
          <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1 text-[11px] text-emerald-800 dark:text-emerald-200">
            <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {showingTranslated
                ? `${activeLangMeta.nativeName} · On-device (${translation.engineUsed === 'chrome_builtin' ? 'Chrome AI' : 'Local NLLB-200'})`
                : 'Showing original English'}
            </span>
            <button
              type="button"
              onClick={() => onToggleOriginal?.(message.id)}
              className="font-semibold underline underline-offset-2 hover:opacity-80"
            >
              {showingTranslated ? 'Show original' : `Show ${getLanguageByCode(translation.targetLang).nativeName}`}
            </button>
          </div>
        )}

        <div dir={activeLangMeta.dir}>
          {isSystemNotice ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-sm leading-relaxed text-ink">
              {message.content}
            </div>
          ) : (
            <MarkdownRenderer content={displayedText} />
          )}
        </div>

        {/* Verified DB citations stay completely untouched even after translation */}
        {hasCitations && (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
              Sources ({message.citations?.length})
            </p>
            <div className="flex flex-wrap gap-1.5" aria-label="Verified source citations">
              {message.citations?.map((citation) => {
                const locator = citation.pageNumber
                  ? `p. ${citation.pageNumber}`
                  : citation.sectionTitle
                    ? citation.sectionTitle
                    : null;
                const accessibleLabel = locator
                  ? `Open source ${citation.title}, ${locator}`
                  : `Open source ${citation.title}`;
                return (
                  <button
                    key={citation.chunkId}
                    type="button"
                    onClick={() => onSelectCitation?.(citation)}
                    aria-label={accessibleLabel}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent"
                  >
                    <BookOpenCheck className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                    <span className="truncate">{citation.title}</span>
                    {locator && (
                      <span className="shrink-0 text-ink-subtle">· {locator}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {canShowActions && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5 text-xs text-ink-subtle">
            <button
              type="button"
              onClick={() => onExplainMore?.(message)}
              className="rounded-md px-2 py-1 font-medium transition hover:bg-surface-elevated hover:text-ink"
            >
              Explain in detail
            </button>

            {onTranslate && (
              <div className="relative" ref={translateMenuRef}>
                <button
                  type="button"
                  disabled={isTranslating}
                  onClick={() => setShowTranslateMenu((prev) => !prev)}
                  aria-expanded={showTranslateMenu}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition hover:bg-surface-elevated hover:text-ink disabled:opacity-60"
                >
                  {isTranslating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
                  ) : (
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Translate locally
                </button>
                {showTranslateMenu && (
                  <div
                    role="menu"
                    aria-label="Translate on-device into Indian language"
                    className="absolute bottom-8 left-0 z-20 max-h-64 w-48 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-lg"
                  >
                    <p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
                      On-device (private)
                    </p>
                    {ON_DEVICE_LANGUAGES.map((lang) => (
                      <button
                        key={lang.code}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowTranslateMenu(false);
                          onTranslate(message, lang.code);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-ink hover:bg-surface-elevated"
                      >
                        <span className="font-medium">{lang.nativeName}</span>
                        <span className="text-[10px] text-ink-subtle">{lang.englishName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <span className="mx-1 h-3 w-px bg-border" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                setSelectedRating('up');
                setShowDownFeedbackForm(false);
                onFeedback?.(message, 'up');
              }}
              aria-pressed={selectedRating === 'up'}
              className={`rounded-md p-1 transition ${
                selectedRating === 'up'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'hover:bg-surface-elevated hover:text-ink'
              }`}
              aria-label="Helpful response"
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setShowDownFeedbackForm((prev) => !prev)}
              aria-pressed={selectedRating === 'down'}
              aria-expanded={showDownFeedbackForm}
              className={`rounded-md p-1 transition ${
                selectedRating === 'down'
                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                  : 'hover:bg-surface-elevated hover:text-ink'
              }`}
              aria-label="Unhelpful response"
            >
              <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {canShowActions && showDownFeedbackForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSelectedRating('down');
              setShowDownFeedbackForm(false);
              onFeedback?.(message, 'down', downComment.trim() || undefined);
              setDownComment('');
            }}
            className="flex max-w-md flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-elevated p-2"
          >
            <label htmlFor={`fb-${message.id}`} className="sr-only">
              Optional feedback comment
            </label>
            <input
              id={`fb-${message.id}`}
              type="text"
              maxLength={1000}
              value={downComment}
              onChange={(e) => setDownComment(e.target.value)}
              placeholder="Optional: what could be improved?"
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-ink"
            />
            <button
              type="submit"
              className="rounded-lg bg-accent px-2.5 py-1 text-xs font-medium text-white hover:bg-accent-hover"
            >
              Send
            </button>
            <button
              type="button"
              onClick={() => {
                setShowDownFeedbackForm(false);
                setDownComment('');
              }}
              className="rounded-lg px-2 py-1 text-xs text-ink-muted hover:text-ink"
            >
              Cancel
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
