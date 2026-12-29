import { useCallback, useEffect, useState } from 'react';
import {
  checkLocalTranslationAvailability,
  clearLocalSegmentCache,
  translateLocally,
  warmUpLocalTranslator,
  type EngineAvailability,
  type LocalEngineKind,
  type TranslationProgress,
} from '../lib/onDeviceTranslation';
import { getLanguageByCode } from '../lib/indianLanguages';

export interface TranslatedEntry {
  text: string;
  targetLang: string;
  engineUsed: LocalEngineKind;
  showOriginal: boolean;
}

export function useLocalTranslation(isSignedIn: boolean) {
  const [selectedLanguage, setSelectedLanguage] = useState('en');
  const [availability, setAvailability] = useState<EngineAvailability | null>(null);
  const [translations, setTranslations] = useState<Record<string, TranslatedEntry>>({});
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [progress, setProgress] = useState<TranslationProgress | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDownload, setPendingDownload] = useState<{
    messageId: string;
    text: string;
    sourceLang: string;
    targetLang: string;
  } | null>(null);

  // Clear cached translations & segment cache on sign-out so previous account prose never persists in memory.
  useEffect(() => {
    if (!isSignedIn) {
      setTranslations({});
      clearLocalSegmentCache();
      setNotice(null);
      setPendingDownload(null);
    }
  }, [isSignedIn]);

  useEffect(() => {
    let active = true;
    if (selectedLanguage === 'en') {
      setAvailability(null);
      return;
    }
    checkLocalTranslationAvailability('en', selectedLanguage).then((res) => {
      if (active) setAvailability(res);
      if (res.engine === 'chrome_builtin' && res.status === 'available') {
        void warmUpLocalTranslator('en', selectedLanguage);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedLanguage]);

  const translateMessage = useCallback(
    async (
      messageId: string,
      originalText: string,
      targetLang: string,
      sourceLang = 'en',
      allowLargeModelDownload = false,
    ): Promise<string | null> => {
      if (targetLang === sourceLang) {
        setTranslations((prev) => {
          const next = { ...prev };
          delete next[messageId];
          return next;
        });
        return originalText;
      }

      // Return instantly from local memory cache if already translated into this language.
      const existing = translations[messageId];
      if (existing && existing.targetLang === targetLang) {
        setTranslations((prev) => ({
          ...prev,
          [messageId]: { ...existing, showOriginal: false },
        }));
        return existing.text;
      }

      setActiveMessageId(messageId);
      setNotice(null);
      setProgress(null);

      try {
        const result = await translateLocally({
          text: originalText,
          sourceLang,
          targetLang,
          allowLargeModelDownload,
          onProgress: (p) => setProgress(p),
        });

        setTranslations((prev) => ({
          ...prev,
          [messageId]: {
            text: result.translatedText,
            targetLang,
            engineUsed: result.engineUsed,
            showOriginal: false,
          },
        }));
        setPendingDownload(null);
        setProgress(null);
        return result.translatedText;
      } catch (err) {
        setProgress(null);
        const message = err instanceof Error ? err.message : 'Local translation failed.';
        if (message === 'LARGE_MODEL_CONFIRM_REQUIRED') {
          setPendingDownload({ messageId, text: originalText, sourceLang, targetLang });
          setNotice(
            `${getLanguageByCode(targetLang).nativeName} requires a one-time local NLLB-200 model download (~1.1 GB, cached in your browser for offline use). Confirm to download — zero text is sent to any cloud server.`,
          );
          return null;
        }
        setNotice(message);
        return null;
      } finally {
        setActiveMessageId(null);
      }
    },
    [translations],
  );

  const confirmLargeModelDownload = useCallback(async () => {
    if (!pendingDownload) return;
    const { messageId, text, sourceLang, targetLang } = pendingDownload;
    setPendingDownload(null);
    await translateMessage(messageId, text, targetLang, sourceLang, true);
  }, [pendingDownload, translateMessage]);

  const toggleOriginal = useCallback((messageId: string) => {
    setTranslations((prev) => {
      const entry = prev[messageId];
      if (!entry) return prev;
      return {
        ...prev,
        [messageId]: { ...entry, showOriginal: !entry.showOriginal },
      };
    });
  }, []);

  const clearTranslation = useCallback((messageId: string) => {
    setTranslations((prev) => {
      const next = { ...prev };
      delete next[messageId];
      return next;
    });
  }, []);

  return {
    selectedLanguage,
    setSelectedLanguage,
    availability,
    translations,
    activeMessageId,
    progress,
    notice,
    clearNotice: () => setNotice(null),
    pendingDownload,
    confirmLargeModelDownload,
    cancelLargeModelDownload: () => {
      setPendingDownload(null);
      setNotice(null);
    },
    translateMessage,
    toggleOriginal,
    clearTranslation,
  };
}
