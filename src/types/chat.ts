export type AnswerStatus = 'answered' | 'not_found' | 'out_of_scope' | 'system_notice';

export interface Citation {
  documentId: string;
  title: string;
  pageNumber?: number | null;
  sectionTitle?: string | null;
  chunkId: string;
}

export type MessageSourceType = 'rag' | 'image';

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  status?: AnswerStatus;
  sourceType?: MessageSourceType;
  citations?: Citation[];
  imageId?: string | null;
  imageName?: string | null;
  imagePreviewUrl?: string | null;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  isTemporary: boolean;
  updatedAt: string;
}

export type RetrievalScopeMode = 'all_permitted' | 'private_only' | 'selected';

export interface RetrievalScope {
  mode: RetrievalScopeMode;
  selectedDocumentIds: string[];
}

export interface ChatRequest {
  conversationId?: string;
  message: string;
  selectedDocumentIds?: string[];
  languagePreference?: string;
  temporaryChat?: boolean;
  detailLevel?: 'concise' | 'detailed';
}

export interface ChatResponse {
  answer: string;
  status: Exclude<AnswerStatus, 'system_notice'>;
  citations: Citation[];
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export type ThemeMode = 'light' | 'dark';
