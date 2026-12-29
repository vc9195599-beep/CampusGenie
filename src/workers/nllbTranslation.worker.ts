/**
 * Dedicated Web Worker for 100% local in-browser translation using Meta's
 * NLLB-200 quantized ONNX model via @huggingface/transformers.
 *
 * Optimizations:
 * - Prefers WebGPU when available, falling back automatically to WASM.
 * - Supports batched `texts[]` translation so multi-line markdown runs far fewer passes.
 * - Uses greedy decoding (`num_beams: 1`) and dynamic `max_new_tokens` for 3–5x faster output.
 *
 * PRIVACY: Only public model weights are downloaded once into browser cache/IndexedDB.
 * Conversation text is NEVER transmitted to any external translation API.
 */
import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'Xenova/nllb-200-distilled-600M';

interface TranslationPipelineLike {
  (
    text: string | string[],
    options: {
      src_lang: string;
      tgt_lang: string;
      max_new_tokens?: number;
      num_beams?: number;
    },
  ): Promise<Array<{ translation_text?: string }>>;
}

type WorkerRequest =
  | { type: 'load'; id: string }
  | {
      type: 'translate';
      id: string;
      text: string;
      srcLang: string;
      tgtLang: string;
    }
  | {
      type: 'translate_batch';
      id: string;
      texts: string[];
      srcLang: string;
      tgtLang: string;
    };

let translatorPromise: Promise<TranslationPipelineLike> | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';

async function canUseWebGpu(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function createPipelineWithDevice(
  requestId: string,
  device: 'webgpu' | 'wasm',
): Promise<TranslationPipelineLike> {
  const pipe = await pipeline('translation', MODEL_ID, {
    dtype: 'q8',
    device,
    progress_callback: (progress: {
      status?: string;
      file?: string;
      progress?: number;
    }) => {
      if (typeof progress.progress === 'number') {
        self.postMessage({
          type: 'progress',
          id: requestId,
          percent: Math.round(progress.progress),
          file: progress.file ?? '',
          status: progress.status ?? 'downloading',
        });
      }
    },
  });
  activeDevice = device;
  return pipe as unknown as TranslationPipelineLike;
}

async function ensureModel(requestId: string): Promise<TranslationPipelineLike> {
  if (!translatorPromise) {
    translatorPromise = (async () => {
      try {
        const useGpu = await canUseWebGpu();
        if (useGpu) {
          try {
            return await createPipelineWithDevice(requestId, 'webgpu');
          } catch {
            // Fall back safely to WASM if WebGPU shaders/VRAM fail on this device.
          }
        }
        return await createPipelineWithDevice(requestId, 'wasm');
      } catch (err) {
        translatorPromise = null;
        throw err;
      }
    })();
  }
  return translatorPromise;
}

function estimateMaxNewTokens(text: string): number {
  return Math.min(512, Math.max(48, Math.ceil(text.length * 1.6)));
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  try {
    if (msg.type === 'load') {
      await ensureModel(msg.id);
      self.postMessage({ type: 'ready', id: msg.id, device: activeDevice });
      return;
    }

    if (msg.type === 'translate') {
      const pipe = await ensureModel(msg.id);
      const output = await pipe(msg.text, {
        src_lang: msg.srcLang,
        tgt_lang: msg.tgtLang,
        max_new_tokens: estimateMaxNewTokens(msg.text),
        num_beams: 1,
      });
      const translatedText = output?.[0]?.translation_text ?? msg.text;
      self.postMessage({
        type: 'result',
        id: msg.id,
        text: translatedText,
        device: activeDevice,
      });
      return;
    }

    if (msg.type === 'translate_batch') {
      const pipe = await ensureModel(msg.id);
      const results: string[] = new Array(msg.texts.length);
      const MICRO_BATCH = 4;

      for (let i = 0; i < msg.texts.length; i += MICRO_BATCH) {
        const chunk = msg.texts.slice(i, i + MICRO_BATCH);
        const maxLen = Math.max(...chunk.map((t) => t.length), 1);
        const output = await pipe(chunk, {
          src_lang: msg.srcLang,
          tgt_lang: msg.tgtLang,
          max_new_tokens: estimateMaxNewTokens('x'.repeat(maxLen)),
          num_beams: 1,
        });
        for (let j = 0; j < chunk.length; j++) {
          results[i + j] = output?.[j]?.translation_text ?? chunk[j];
        }
        self.postMessage({
          type: 'progress',
          id: msg.id,
          percent: Math.round(((i + chunk.length) / msg.texts.length) * 100),
          status: 'translating',
          done: i + chunk.length,
          total: msg.texts.length,
        });
      }

      self.postMessage({
        type: 'batch_result',
        id: msg.id,
        texts: results,
        device: activeDevice,
      });
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Local translation worker failed.';
    self.postMessage({ type: 'error', id: msg.id, error: raw });
  }
};
