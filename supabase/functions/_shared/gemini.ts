import { HttpError } from './auth.ts';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export function getGeminiConfig() {
  const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  if (!apiKey) {
    throw new HttpError(500, 'Server Gemini API key is not configured.');
  }

  // Models are configurable via Edge Function secrets so deployments can adopt
  // newly recommended identifiers without changing application code.
  // Verify available models for your key via: GET /v1beta/models
  const generationModel =
    Deno.env.get('GEMINI_GENERATION_MODEL')?.trim() || 'gemini-2.5-flash-lite';
  const embeddingModel =
    Deno.env.get('GEMINI_EMBEDDING_MODEL')?.trim() || 'gemini-embedding-001';
  const rawDim = Number(Deno.env.get('GEMINI_EMBEDDING_DIMENSIONS') ?? '768');
  const embeddingDimensions = Number.isFinite(rawDim) && rawDim >= 128 && rawDim <= 3072
    ? rawDim
    : 768;

  return { apiKey, generationModel, embeddingModel, embeddingDimensions };
}

export interface GeminiUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * Generates document or query embeddings via Gemini's REST API.
 * Strictly server-side: GEMINI_API_KEY never leaves Edge Functions.
 */
export async function embedTexts(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
): Promise<{ embeddings: number[][]; estimatedInputTokens: number }> {
  if (texts.length === 0) return { embeddings: [], estimatedInputTokens: 0 };

  const { apiKey, embeddingModel, embeddingDimensions } = getGeminiConfig();
  const normalizedModel = embeddingModel.startsWith('models/')
    ? embeddingModel
    : `models/${embeddingModel}`;

  const BATCH_SIZE = 50;
  const allEmbeddings: number[][] = [];
  let totalChars = 0;

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    totalChars += batch.reduce((sum, t) => sum + t.length, 0);

    const response = await fetch(
      `${GEMINI_BASE_URL}/${normalizedModel}:batchEmbedContents`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          requests: batch.map((text) => ({
            model: normalizedModel,
            content: { parts: [{ text }] },
            taskType,
            outputDimensionality: embeddingDimensions,
          })),
        }),
      },
    );

    if (!response.ok) {
      if (response.status === 429) {
        throw new HttpError(429, 'Embedding service rate limit reached. Please retry shortly.');
      }
      const errText = await response.text().catch(() => '');
      console.error('Gemini embedding error:', response.status, errText.slice(0, 300));
      throw new HttpError(502, `Embedding generation failed (status ${response.status}).`);
    }

    const payload = (await response.json()) as {
      embeddings?: Array<{ values?: number[] }>;
    };

    if (!payload.embeddings || payload.embeddings.length !== batch.length) {
      throw new HttpError(502, 'Embedding API returned an unexpected vector count.');
    }

    for (const item of payload.embeddings) {
      if (!Array.isArray(item.values) || item.values.length !== embeddingDimensions) {
        throw new HttpError(
          502,
          `Embedding dimension mismatch: expected ${embeddingDimensions}. Check GEMINI_EMBEDDING_DIMENSIONS and DB vector column.`,
        );
      }
      allEmbeddings.push(item.values);
    }
  }

  return {
    embeddings: allEmbeddings,
    estimatedInputTokens: Math.ceil(totalChars / 4),
  };
}

/**
 * Generates text using Gemini with explicit safety settings, system instructions,
 * token caps, and provider-reported usage metadata.
 */
export async function generateText(params: {
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: 'text/plain' | 'application/json';
}): Promise<{ text: string; usage: GeminiUsage }> {
  const { apiKey, generationModel } = getGeminiConfig();
  const normalizedModel = generationModel.startsWith('models/')
    ? generationModel
    : `models/${generationModel}`;

  const response = await fetch(
    `${GEMINI_BASE_URL}/${normalizedModel}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: params.systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: params.userPrompt }],
          },
        ],
        generationConfig: {
          temperature: params.temperature ?? 0.1,
          maxOutputTokens: params.maxOutputTokens ?? 1024,
          ...(params.responseMimeType ? { responseMimeType: params.responseMimeType } : {}),
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
        ],
      }),
    },
  );

  if (!response.ok) {
    if (response.status === 429) {
      throw new HttpError(429, 'AI service quota temporarily reached. Please try again shortly.');
    }
    const errText = await response.text().catch(() => '');
    console.error('Gemini generation error:', response.status, errText.slice(0, 300));
    throw new HttpError(502, `AI generation failed (status ${response.status}).`);
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
    };
  };

  const text =
    payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('')
      .trim() ?? '';

  if (!text) {
    throw new HttpError(502, 'AI service returned an empty response (possibly blocked by safety filter).');
  }

  return {
    text,
    usage: {
      inputTokens: payload.usageMetadata?.promptTokenCount ?? Math.ceil((params.systemInstruction.length + params.userPrompt.length) / 4),
      outputTokens: payload.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
    },
  };
}

/**
 * Generates a grounded visual understanding / OCR answer using Gemini Vision
 * with inline base64 image data, timeout protection, safety filters, and usage tracking.
 */
export async function generateWithImage(params: {
  systemInstruction: string;
  userPrompt: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<{ text: string; usage: GeminiUsage }> {
  const { apiKey, generationModel } = getGeminiConfig();
  const normalizedModel = generationModel.startsWith('models/')
    ? generationModel
    : `models/${generationModel}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 45000);

  try {
    const response = await fetch(
      `${GEMINI_BASE_URL}/${normalizedModel}:generateContent`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: params.systemInstruction }],
          },
          contents: [
            {
              role: 'user',
              parts: [
                { text: params.userPrompt },
                {
                  inline_data: {
                    mime_type: params.mimeType,
                    data: params.base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: params.temperature ?? 0.1,
            maxOutputTokens: params.maxOutputTokens ?? 1200,
          },
          safetySettings: [
            { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
            { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
            { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
            { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          ],
        }),
      },
    );

    if (!response.ok) {
      if (response.status === 429) {
        throw new HttpError(429, 'AI service quota temporarily reached. Please try again shortly.');
      }
      const errText = await response.text().catch(() => '');
      console.error('Gemini vision error:', response.status, errText.slice(0, 300));
      throw new HttpError(502, `Image understanding failed (status ${response.status}).`);
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
      };
    };

    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('')
        .trim() ?? '';

    if (!text) {
      throw new HttpError(
        502,
        'AI service returned an empty response (the image may be blocked by safety filters or unreadable).',
      );
    }

    return {
      text,
      usage: {
        inputTokens: payload.usageMetadata?.promptTokenCount ?? 500,
        outputTokens: payload.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      },
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new HttpError(504, 'Image processing timed out. Please try a clearer or smaller image.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
