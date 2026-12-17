import { apiClient, ApiResponse, getAccessToken } from './client';

export interface ChatbotCitation {
  title: string;
  type: 'KNOWLEDGE' | 'STORY' | 'VILLAGE' | 'WORKSHOP' | 'PRODUCT' | string;
  url: string;
  score?: number;
}

export interface ChatbotQueryResponse {
  session_id: number;
  message: string;
  sources?: string[];
  citations?: ChatbotCitation[];
  provider?: 'groq' | 'rag_fallback' | string;
  model?: string;
}

export interface ChatMessageDto {
  chat_message_id: number;
  sender_type: 'USER' | 'ASSISTANT' | 'SYSTEM';
  message_content: string;
  metadata?: {
    sources?: string[];
    citations?: ChatbotCitation[];
    provider?: string;
    model?: string;
  } | null;
  created_at: string;
}

export interface ChatSessionDto {
  chat_session_id: number;
  session_title: string;
  status: string;
  messages: ChatMessageDto[];
  created_at: string;
  updated_at: string;
}

export const chatbotApi = {
  query: async (message: string, sessionId?: number | null): Promise<ApiResponse<ChatbotQueryResponse>> => {
    return apiClient('/chatbot/query/', {
      method: 'POST',
      body: JSON.stringify({ message, session_id: sessionId || null }),
      requiresAuth: Boolean(getAccessToken()),
    });
  },

  getSessions: async (): Promise<ApiResponse<ChatSessionDto[]>> => {
    return apiClient('/chatbot/sessions/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  deleteSession: async (sessionId: number): Promise<ApiResponse<null>> => {
    return apiClient(`/chatbot/sessions/${sessionId}/`, {
      method: 'DELETE',
      requiresAuth: true,
    });
  },
};
