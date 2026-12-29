import { checkRateLimit, HttpError, logUsage, readBoundedJson, requireAuth } from '../_shared/auth.ts';
import { errorResponse, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import { embedTexts, generateText } from '../_shared/gemini.ts';
import {
  buildContextPrompt,
  buildGroundedSystemPrompt,
  buildVerifiedCitations,
  EXACT_NOT_FOUND_MESSAGE,
  EXACT_OUT_OF_SCOPE_MESSAGE,
  isClearlyOutOfScope,
  normalizeLanguagePreference,
  parseGroundedModelOutput,
  validateUuidArray,
  type RetrievedChunk,
} from '../_shared/rag.ts';

const MAX_MESSAGE_LENGTH = 2000;

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const origin = req.headers.get('Origin');

  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const auth = await requireAuth(req);
    await checkRateLimit(auth.adminClient, auth.user.id, 'chat', 40, 10);

    const body = await readBoundedJson<{
      conversationId?: string | null;
      message?: string;
      selectedDocumentIds?: unknown;
      privateOnly?: boolean;
      languagePreference?: string;
      temporaryChat?: boolean;
      tempSessionToken?: string | null;
      detailLevel?: 'concise' | 'detailed';
    }>(req, 65536);

    const message = (body.message ?? '').trim();
    if (!message) {
      throw new HttpError(400, 'Message cannot be empty.');
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      throw new HttpError(400, `Message exceeds maximum length (${MAX_MESSAGE_LENGTH} characters).`);
    }

    let selectedDocumentIds: string[] = [];
    try {
      selectedDocumentIds = validateUuidArray(body.selectedDocumentIds);
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : 'Invalid selectedDocumentIds.');
    }

    const temporaryChat = Boolean(body.temporaryChat);
    const detailLevel = body.detailLevel === 'detailed' ? 'detailed' : 'concise';
    const languagePreference = normalizeLanguagePreference(body.languagePreference);
    const tempSessionToken =
      typeof body.tempSessionToken === 'string' &&
      /^[a-zA-Z0-9-]{8,64}$/.test(body.tempSessionToken.trim())
        ? body.tempSessionToken.trim()
        : null;

    // Ensure conversation persistence ONLY when Temporary Chat is OFF
    let activeConversationId: string | null = null;
    if (!temporaryChat) {
      if (body.conversationId) {
        const { data: existingConv } = await auth.userClient
          .from('conversations')
          .select('id')
          .eq('id', body.conversationId)
          .eq('user_id', auth.user.id)
          .maybeSingle();
        activeConversationId = existingConv?.id ?? null;
      }

      if (!activeConversationId) {
        const autoTitle = message.replace(/\s+/g, ' ').slice(0, 64) || 'New chat';
        const { data: newConv } = await auth.userClient
          .from('conversations')
          .insert({
            user_id: auth.user.id,
            title: autoTitle,
            is_temporary: false,
          })
          .select('id')
          .single();
        activeConversationId = newConv?.id ?? null;
      }

      if (activeConversationId) {
        await auth.userClient.from('chat_messages').insert({
          conversation_id: activeConversationId,
          user_id: auth.user.id,
          role: 'user',
          content: message,
        });
      }
    }

    const persistAssistantMessage = async (
      content: string,
      status: 'answered' | 'not_found' | 'out_of_scope',
      citations: unknown[],
    ): Promise<string | null> => {
      if (temporaryChat || !activeConversationId) return null;
      const { data } = await auth.userClient
        .from('chat_messages')
        .insert({
          conversation_id: activeConversationId,
          user_id: auth.user.id,
          role: 'assistant',
          content,
          status,
          citations,
        })
        .select('id')
        .single();
      await auth.userClient
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', activeConversationId);
      return data?.id ?? null;
    };

    // 1. Fast-path out-of-scope guardrail (saves Gemini quota & enforces exact string)
    if (isClearlyOutOfScope(message)) {
      const messageId = await persistAssistantMessage(
        EXACT_OUT_OF_SCOPE_MESSAGE,
        'out_of_scope',
        [],
      );
      await logUsage(auth.adminClient, {
        userId: auth.user.id,
        requestType: 'chat',
        inputTokens: 0,
        outputTokens: 0,
      });
      return jsonResponse(
        {
          conversationId: activeConversationId,
          messageId,
          answer: EXACT_OUT_OF_SCOPE_MESSAGE,
          status: 'out_of_scope',
          citations: [],
        },
        200,
        origin,
      );
    }

    // 2. Embed the query via server-side Gemini
    const { embeddings, estimatedInputTokens: embedTokens } = await embedTexts(
      [message],
      'RETRIEVAL_QUERY',
    );
    const queryEmbedding = embeddings[0];

    // 3. Authorized pgvector retrieval using caller's JWT (RLS enforced in PostgreSQL!)
    const threshold = Number(Deno.env.get('RAG_SIMILARITY_THRESHOLD') ?? '0.35');
    const topK = Number(Deno.env.get('RAG_TOP_K') ?? '8');

    const { data: matchedRows, error: rpcErr } = await auth.userClient.rpc(
      'match_document_chunks',
      {
        query_embedding: queryEmbedding,
        match_threshold: Number.isFinite(threshold) ? threshold : 0.35,
        match_count: Number.isFinite(topK) ? Math.min(Math.max(topK, 1), 20) : 8,
        selected_document_ids: selectedDocumentIds.length > 0 ? selectedDocumentIds : null,
        private_only: Boolean(body.privateOnly),
        temp_session_token: tempSessionToken,
      },
    );

    if (rpcErr) {
      throw new HttpError(500, `Retrieval query failed: ${rpcErr.message}`);
    }

    const chunks = (matchedRows ?? []) as RetrievedChunk[];

    // 4. If no adequate evidence meets threshold, bypass generation and return exact fallback!
    if (chunks.length === 0) {
      const messageId = await persistAssistantMessage(
        EXACT_NOT_FOUND_MESSAGE,
        'not_found',
        [],
      );
      await logUsage(auth.adminClient, {
        userId: auth.user.id,
        requestType: 'chat',
        inputTokens: embedTokens,
        outputTokens: 0,
      });
      return jsonResponse(
        {
          conversationId: activeConversationId,
          messageId,
          answer: EXACT_NOT_FOUND_MESSAGE,
          status: 'not_found',
          citations: [],
          usage: { inputTokens: embedTokens, outputTokens: 0 },
        },
        200,
        origin,
      );
    }

    // 5. Build prompt with strict untrusted-data boundaries
    const systemInstruction = buildGroundedSystemPrompt({
      detailLevel,
      languagePreference,
    });
    const { prompt, refMap } = buildContextPrompt(message, chunks, 10000);

    // 6. Generate grounded response
    const { text, usage } = await generateText({
      systemInstruction,
      userPrompt: prompt,
      temperature: 0.1,
      maxOutputTokens: detailLevel === 'detailed' ? 1600 : 750,
      responseMimeType: 'application/json',
    });

    const grounded = parseGroundedModelOutput(text);
    const verifiedCitations =
      grounded.status === 'answered'
        ? buildVerifiedCitations(grounded.usedChunkRefs, refMap)
        : [];

    // Extra safety gate: never return an "answered" response with zero verified DB citations
    const finalStatus =
      grounded.status === 'answered' && verifiedCitations.length === 0
        ? 'not_found'
        : grounded.status;
    const finalAnswer =
      finalStatus === 'not_found'
        ? EXACT_NOT_FOUND_MESSAGE
        : finalStatus === 'out_of_scope'
          ? EXACT_OUT_OF_SCOPE_MESSAGE
          : grounded.answer;
    const finalCitations = finalStatus === 'answered' ? verifiedCitations : [];

    const messageId = await persistAssistantMessage(
      finalAnswer,
      finalStatus,
      finalCitations,
    );

    const totalInputTokens = embedTokens + usage.inputTokens;
    await logUsage(auth.adminClient, {
      userId: auth.user.id,
      requestType: 'chat',
      inputTokens: totalInputTokens,
      outputTokens: usage.outputTokens,
    });

    return jsonResponse(
      {
        conversationId: activeConversationId,
        messageId,
        answer: finalAnswer,
        status: finalStatus,
        citations: finalCitations,
        usage: {
          inputTokens: totalInputTokens,
          outputTokens: usage.outputTokens,
        },
      },
      200,
      origin,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, origin);
    }
    console.error('chat function error:', err instanceof Error ? err.message : 'unknown');
    return errorResponse('An error occurred while answering your question.', 500, origin);
  }
});
