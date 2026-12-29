import { useEffect, useRef } from 'react';
import { Clock3, Languages, Loader2, Menu, PanelLeftOpen } from 'lucide-react';
import type {
  ChatMessage,
  Citation,
  RetrievalScope,
} from '../../types/chat';
import type { DocumentRecord } from '../../types/database';
import { ON_DEVICE_LANGUAGES } from '../../lib/indianLanguages';
import type {
  EngineAvailability,
  TranslationProgress,
} from '../../lib/onDeviceTranslation';
import type { TranslatedEntry } from '../../hooks/useLocalTranslation';
import { WelcomeState } from './WelcomeState';
import { MessageBubble } from './MessageBubble';
import { Composer, type SelectedChatImage } from './Composer';

interface ChatViewProps {
  title: string;
  messages: ChatMessage[];
  isTemporaryChat: boolean;
  onToggleTemporaryChat: () => void;
  scope: RetrievalScope;
  onScopeChange: (scope: RetrievalScope) => void;
  availableDocuments?: DocumentRecord[];
  onSendMessage: (content: string, image?: SelectedChatImage | null) => void;
  isSending?: boolean;
  loadingLabel?: string;
  onAttachClick: () => void;
  onExplainMore?: (message: ChatMessage) => void;
  onSelectCitation?: (citation: Citation) => void;
  onFeedback?: (message: ChatMessage, rating: 'up' | 'down', comment?: string) => void;
  // On-device Indian language translation props
  selectedLanguage: string;
  onSelectedLanguageChange: (code: string) => void;
  translationAvailability?: EngineAvailability | null;
  translations?: Record<string, TranslatedEntry>;
  translatingMessageId?: string | null;
  translationProgress?: TranslationProgress | null;
  translationNotice?: string | null;
  onDismissTranslationNotice?: () => void;
  hasPendingModelDownload?: boolean;
  onConfirmModelDownload?: () => void;
  onCancelModelDownload?: () => void;
  onTranslate?: (message: ChatMessage, targetLanguage: string) => void;
  onToggleOriginal?: (messageId: string) => void;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

export function ChatView({
  title,
  messages,
  isTemporaryChat,
  onToggleTemporaryChat,
  scope,
  onScopeChange,
  availableDocuments,
  onSendMessage,
  isSending = false,
  loadingLabel = 'Searching authorized documents...',
  onAttachClick,
  onExplainMore,
  onSelectCitation,
  onFeedback,
  selectedLanguage,
  onSelectedLanguageChange,
  translationAvailability,
  translations = {},
  translatingMessageId,
  translationProgress,
  translationNotice,
  onDismissTranslationNotice,
  hasPendingModelDownload = false,
  onConfirmModelDownload,
  onCancelModelDownload,
  onTranslate,
  onToggleOriginal,
  onOpenMobileMenu,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
}: ChatViewProps) {
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top minimal chat header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink lg:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          {isSidebarCollapsed && (
            <button
              type="button"
              onClick={onToggleSidebarCollapse}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-elevated hover:text-ink lg:flex"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <h2 className="truncate text-sm font-semibold text-ink sm:text-[15px]">
            {title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Native-script on-device Indian language selector */}
          <label htmlFor="chat-lang-selector" className="sr-only">
            Select on-device translation language
          </label>
          <div className="relative flex items-center">
            <Languages
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-accent"
              aria-hidden="true"
            />
            <select
              id="chat-lang-selector"
              value={selectedLanguage}
              onChange={(e) => onSelectedLanguageChange(e.target.value)}
              title={
                translationAvailability
                  ? `${translationAvailability.label}: ${translationAvailability.detail}`
                  : '100% on-device translation (no cloud API)'
              }
              className="h-8 max-w-[130px] rounded-full border border-border bg-surface pl-7 pr-2.5 text-xs font-medium text-ink transition hover:border-accent/40 sm:max-w-[160px]"
            >
              {ON_DEVICE_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeName}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onToggleTemporaryChat}
            aria-pressed={isTemporaryChat}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium transition sm:px-3 ${
              isTemporaryChat
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-border bg-surface text-ink-muted hover:bg-surface-elevated hover:text-ink'
            }`}
          >
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {isTemporaryChat ? 'Temp chat on' : 'Temporary'}
            </span>
          </button>
        </div>
      </header>

      {/* Temporary chat notice banner */}
      {isTemporaryChat && (
        <div
          role="status"
          className="border-b border-amber-500/20 bg-amber-500/5 px-4 py-2 text-center text-xs text-amber-800 dark:text-amber-200"
        >
          Temporary Chat is active: messages are not saved to history and temporary uploads/images are deleted when the session ends or expires.
        </div>
      )}

      {/* Local translation progress / model confirmation banner */}
      {(translationProgress || translationNotice) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-elevated px-4 py-2 text-xs text-ink"
        >
          <span className="flex items-center gap-2">
            {translationProgress && (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-hidden="true" />
            )}
            <span>{translationProgress?.message ?? translationNotice}</span>
          </span>

          <div className="flex items-center gap-2">
            {hasPendingModelDownload && (
              <>
                <button
                  type="button"
                  onClick={onConfirmModelDownload}
                  className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover"
                >
                  Download model locally
                </button>
                <button
                  type="button"
                  onClick={onCancelModelDownload}
                  className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-ink-muted hover:text-ink"
                >
                  Cancel
                </button>
              </>
            )}
            {!hasPendingModelDownload && translationNotice && onDismissTranslationNotice && (
              <button
                type="button"
                onClick={onDismissTranslationNotice}
                className="font-medium text-ink-muted hover:text-ink"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Conversation area */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {messages.length === 0 ? (
          <WelcomeState
            onSelectPrompt={(prompt) => onSendMessage(prompt)}
            isTemporaryChat={isTemporaryChat}
          />
        ) : (
          <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-6 sm:px-6">
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                translation={translations[message.id]}
                isTranslating={translatingMessageId === message.id}
                onExplainMore={onExplainMore}
                onSelectCitation={onSelectCitation}
                onFeedback={onFeedback}
                onTranslate={onTranslate}
                onToggleOriginal={onToggleOriginal}
              />
            ))}
            {isSending && (
              <div className="flex items-center gap-2.5 text-sm text-ink-muted" role="status">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                </span>
                <span>{loadingLabel}</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 bg-surface">
        <Composer
          onSend={onSendMessage}
          scope={scope}
          onScopeChange={onScopeChange}
          availableDocuments={availableDocuments}
          onAttachClick={onAttachClick}
          disabled={isSending}
          isTemporaryChat={isTemporaryChat}
        />
      </div>
    </div>
  );
}
