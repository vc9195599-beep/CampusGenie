/**
 * Dual-engine 100% ON-DEVICE translation service (performance-tuned).
 *
 * Optimizations:
 * - Batched prose translation (avoids dozens of slow sequential worker calls).
 * - Deduplicates repeated lines/headings/table cells inside each message.
 * - In-memory segment cache keyed by `engine:src->tgt:text` (cleared on sign-out).
 * - Pre-warming helper for Chrome's built-in Translator API on language selection.
 * - Bounded parallel execution inside Chrome built-in Translator API.
 * - WebGPU + micro-batching + greedy decoding inside local NLLB-200 Web Worker.
 *
 * STRICT PRIVACY: NEVER calls Gemini API or any cloud translation service.
 */
import { getLanguageByCode } from './indianLanguages';
import { translateMarkdownBatchPreservingStructure } from './markdownPreserver';

export type LocalEngineKind = 'chrome_builtin' | 'local_nllb_worker' | 'unavailable';

export interface EngineAvailability {
  engine: LocalEngineKind;
  status: 'available' | 'downloadable' | 'downloading' | 'unavailable';
  requiresLargeDownload: boolean;
  label: string;
  detail: string;
}

export interface TranslationProgress {
  percent: number;
  message: string;
}

interface ChromeTranslatorInstance {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
}

interface ChromeTranslatorCtor {
  availability: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
  }) => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (monitor: {
      addEventListener: (
        event: 'downloadprogress',
        cb: (e: { loaded: number }) => void,
      ) => void;
    }) => void;
  }) => Promise<ChromeTranslatorInstance>;
}

function getChromeTranslatorCtor(): ChromeTranslatorCtor | null {
  if (typeof window === 'undefined') return null;
  const globalObj = globalThis as unknown as { Translator?: ChromeTranslatorCtor };
  if (
    globalObj.Translator &&
    typeof globalObj.Translator.availability === 'function' &&
    typeof globalObj.Translator.create === 'function'
  ) {
    return globalObj.Translator;
  }
  return null;
}

const chromeTranslatorCache = new Map<string, ChromeTranslatorInstance>();
const segmentCache = new Map<string, string>();
const MAX_SEGMENT_CACHE = 400;

let nllbWorker: Worker | null = null;
let nllbLoaded = false;

export function clearLocalSegmentCache(): void {
  segmentCache.clear();
}

function setSegmentCache(key: string, value: string): void {
  if (segmentCache.size >= MAX_SEGMENT_CACHE) {
    const oldest = segmentCache.keys().next().value;
    if (oldest) segmentCache.delete(oldest);
  }
  segmentCache.set(key, value);
}

function getOrCreateWorker(): Worker {
  if (!nllbWorker) {
    nllbWorker = new Worker(
      new URL('../workers/nllbTranslation.worker.ts', import.meta.url),
      { type: 'module' },
    );
  }
  return nllbWorker;
}

export async function checkLocalTranslationAvailability(
  sourceLang: string,
  targetLang: string,
): Promise<EngineAvailability> {
  if (sourceLang === targetLang) {
    return {
      engine: 'chrome_builtin',
      status: 'available',
      requiresLargeDownload: false,
      label: 'Original language',
      detail: 'No translation needed.',
    };
  }

  const ctor = getChromeTranslatorCtor();
  if (ctor) {
    try {
      const avail = await ctor.availability({
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
      });
      if (avail !== 'unavailable') {
        return {
          engine: 'chrome_builtin',
          status: avail,
          requiresLargeDownload: false,
          label: 'On-device (Chrome AI)',
          detail:
            avail === 'available'
              ? 'Ready locally on this device — fast & works offline.'
              : 'Browser will download a small on-device language pack on first use.',
        };
      }
    } catch {
      // Fall through to local NLLB worker check.
    }
  }

  if (typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined') {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline && !nllbLoaded) {
      return {
        engine: 'local_nllb_worker',
        status: 'unavailable',
        requiresLargeDownload: true,
        label: 'Offline (model not cached)',
        detail:
          'You are offline and the local NLLB-200 translation model has not been downloaded yet.',
      };
    }

    return {
      engine: 'local_nllb_worker',
      status: nllbLoaded ? 'available' : 'downloadable',
      requiresLargeDownload: !nllbLoaded,
      label: nllbLoaded ? 'On-device (NLLB-200)' : 'On-device (NLLB-200, ~1.1 GB once)',
      detail: nllbLoaded
        ? 'Loaded locally in browser — works offline with zero cloud translation calls.'
        : 'Runs 100% locally in a Web Worker using Meta NLLB-200 (quantized ONNX, cached in browser storage after a one-time ~1.1 GB download).',
    };
  }

  return {
    engine: 'unavailable',
    status: 'unavailable',
    requiresLargeDownload: false,
    label: 'Unavailable',
    detail:
      'This browser does not support on-device translation (requires Chrome 138+ desktop or WebAssembly Web Workers).',
  };
}

function callWorkerBatch(
  texts: string[],
  srcLang: string,
  tgtLang: string,
  onProgress?: (progress: TranslationProgress) => void,
  timeoutMs = 180000,
): Promise<string[]> {
  if (texts.length === 0) return Promise.resolve([]);
  const worker = getOrCreateWorker();
  const id = crypto.randomUUID();

  return new Promise<string[]>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('message', handleMessage);
      reject(new Error('Local translation timed out. Try a shorter message or a lighter browser tab.'));
    }, timeoutMs);

    const handleMessage = (event: MessageEvent) => {
      const data = event.data as {
        type: string;
        id: string;
        percent?: number;
        status?: string;
        done?: number;
        total?: number;
        texts?: string[];
        error?: string;
      };
      if (data.id !== id) return;

      if (data.type === 'progress') {
        const message =
          data.status === 'translating' && data.done && data.total
            ? `Translating locally (${data.done}/${data.total})...`
            : `Downloading local model (${data.percent ?? 0}%)...`;
        onProgress?.({ percent: data.percent ?? 0, message });
        return;
      }

      clearTimeout(timer);
      worker.removeEventListener('message', handleMessage);

      if (data.type === 'batch_result') {
        nllbLoaded = true;
        resolve(data.texts ?? texts);
      } else if (data.type === 'error') {
        const msg = data.error ?? 'Local translation failed.';
        if (/memory|oom|allocation/i.test(msg)) {
          reject(
            new Error(
              'Insufficient device memory to run the local translation model. Close other tabs or use Chrome on desktop.',
            ),
          );
        } else {
          reject(new Error(`On-device translation failed: ${msg}`));
        }
      }
    };

    worker.addEventListener('message', handleMessage);
    worker.postMessage({ type: 'translate_batch', id, texts, srcLang, tgtLang });
  });
}

async function getChromeTranslator(
  sourceLang: string,
  targetLang: string,
  onProgress?: (progress: TranslationProgress) => void,
): Promise<ChromeTranslatorInstance> {
  const key = `${sourceLang}->${targetLang}`;
  const cached = chromeTranslatorCache.get(key);
  if (cached) return cached;

  const ctor = getChromeTranslatorCtor();
  if (!ctor) {
    throw new Error('Built-in Chrome Translator API is unavailable in this browser.');
  }

  const instance = await ctor.create({
    sourceLanguage: sourceLang,
    targetLanguage: targetLang,
    monitor(monitor) {
      monitor.addEventListener('downloadprogress', (e) => {
        const pct = Math.round((e.loaded ?? 0) * 100);
        onProgress?.({
          percent: pct,
          message: `Downloading on-device ${getLanguageByCode(targetLang).englishName} pack (${pct}%)...`,
        });
      });
    },
  });

  chromeTranslatorCache.set(key, instance);
  return instance;
}

export async function warmUpLocalTranslator(
  sourceLang: string,
  targetLang: string,
): Promise<void> {
  if (sourceLang === targetLang) return;
  const ctor = getChromeTranslatorCtor();
  if (!ctor) return;
  try {
    const avail = await ctor.availability({ sourceLanguage: sourceLang, targetLanguage: targetLang });
    if (avail === 'available') {
      await getChromeTranslator(sourceLang, targetLang);
    }
  } catch {
    // Non-blocking warm-up
  }
}

export async function translateLocally(params: {
  text: string;
  sourceLang: string;
  targetLang: string;
  allowLargeModelDownload?: boolean;
  onProgress?: (progress: TranslationProgress) => void;
}): Promise<{ translatedText: string; engineUsed: LocalEngineKind }> {
  const { text, sourceLang, targetLang, allowLargeModelDownload = false, onProgress } = params;

  if (!text.trim() || sourceLang === targetLang) {
    return { translatedText: text, engineUsed: 'chrome_builtin' };
  }

  const availability = await checkLocalTranslationAvailability(sourceLang, targetLang);
  if (availability.engine === 'unavailable' || availability.status === 'unavailable') {
    throw new Error(availability.detail);
  }

  if (availability.engine === 'chrome_builtin') {
    const translator = await getChromeTranslator(sourceLang, targetLang, onProgress);

    const translatedText = await translateMarkdownBatchPreservingStructure(text, async (segments) => {
      const output: string[] = new Array(segments.length);
      const missIndices: number[] = [];
      const missTexts: string[] = [];

      segments.forEach((seg, idx) => {
        const key = `chrome:${sourceLang}->${targetLang}:${seg}`;
        const hit = segmentCache.get(key);
        if (hit !== undefined) {
          output[idx] = hit;
        } else {
          missIndices.push(idx);
          missTexts.push(seg);
        }
      });

      if (missTexts.length > 0) {
        let done = 0;
        onProgress?.({
          percent: 0,
          message: `Translating locally (0/${missTexts.length})...`,
        });

        const WAVE = 6;
        for (let i = 0; i < missTexts.length; i += WAVE) {
          const slice = missTexts.slice(i, i + WAVE);
          const translatedSlice = await Promise.all(slice.map((seg) => translator.translate(seg)));
          translatedSlice.forEach((res, j) => {
            const origIdx = missIndices[i + j];
            output[origIdx] = res;
            setSegmentCache(`chrome:${sourceLang}->${targetLang}:${slice[j]}`, res);
          });
          done += slice.length;
          onProgress?.({
            percent: Math.round((done / missTexts.length) * 100),
            message: `Translating locally (${done}/${missTexts.length})...`,
          });
        }
      }

      return output;
    });

    return { translatedText, engineUsed: 'chrome_builtin' };
  }

  if (availability.requiresLargeDownload && !allowLargeModelDownload) {
    throw new Error('LARGE_MODEL_CONFIRM_REQUIRED');
  }

  const srcNllb = getLanguageByCode(sourceLang).nllbCode;
  const tgtNllb = getLanguageByCode(targetLang).nllbCode;

  onProgress?.({ percent: 0, message: 'Translating locally with NLLB-200...' });
  const translatedText = await translateMarkdownBatchPreservingStructure(text, async (segments) => {
    const output: string[] = new Array(segments.length);
    const missIndices: number[] = [];
    const missTexts: string[] = [];

    segments.forEach((seg, idx) => {
      const key = `nllb:${srcNllb}->${tgtNllb}:${seg}`;
      const hit = segmentCache.get(key);
      if (hit !== undefined) {
        output[idx] = hit;
      } else {
        missIndices.push(idx);
        missTexts.push(seg);
      }
    });

    if (missTexts.length > 0) {
      const batchRes = await callWorkerBatch(missTexts, srcNllb, tgtNllb, onProgress, 180000);
      batchRes.forEach((res, j) => {
        const origIdx = missIndices[j];
        output[origIdx] = res;
        setSegmentCache(`nllb:${srcNllb}->${tgtNllb}:${missTexts[j]}`, res);
      });
    }

    return output;
  });

  return { translatedText, engineUsed: 'local_nllb_worker' };
}
