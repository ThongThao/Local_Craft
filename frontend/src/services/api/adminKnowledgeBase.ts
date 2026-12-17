import { apiClient, ApiResponse, getAccessToken } from './client';

export interface KnowledgeSummaryDto {
  total_documents: number;
  indexed_documents: number;
  processing_documents: number;
  error_documents: number;
  total_chunks: number;
}

export interface KnowledgeSourceGroupDto {
  key: string;
  label: string;
  description: string;
  document_count: number;
  is_active: boolean;
  last_synced_at?: string | null;
  sync_mode: 'LIVE_DB' | 'MANAGED_KB';
}

export interface KnowledgeChunkDto {
  chunk_id: number;
  chunk_index: number;
  content: string;
  token_count: number;
  content_hash: string;
}

export interface KnowledgeDocumentDto {
  knowledge_source_id: number;
  title: string;
  description?: string;
  category: string;
  category_label: string;
  source_type: string;
  file_type: 'PDF' | 'DOCX' | 'TXT' | 'MD' | 'FAQ' | 'DB_SYNC' | 'TEXT' | string;
  version?: number;
  source_url: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'ARCHIVED' | string;
  is_active: boolean;
  index_status: 'UPLOADED' | 'PROCESSING' | 'INDEXED' | 'FAILED' | 'NEEDS_REINDEX' | 'DISABLED' | string;
  chunk_count: number;
  effective_from?: string | null;
  effective_until?: string | null;
  last_indexed_at?: string | null;
  processing_log?: string;
  created_by_name?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  content?: string;
  chunks?: KnowledgeChunkDto[];
}

export interface QdrantConnectionDto {
  connected: boolean;
  status: 'CONNECTED' | 'STANDBY_HYBRID' | string;
  status_label: string;
  qdrant_url: string;
  detail: string;
}

export interface KnowledgeRagConfigDto {
  embedding_model: string;
  vector_db: string;
  qdrant_url: string;
  qdrant_collection: string;
  chunk_size: number;
  chunk_overlap: number;
  top_k: number;
  similarity_threshold: number;
  source_toggles: Record<string, boolean>;
  last_synced_at?: string | null;
  qdrant_connection: QdrantConnectionDto;
  secrets_status: {
    groq_api_key_configured: boolean;
    groq_api_key_masked: string;
    qdrant_api_key_configured: boolean;
    qdrant_api_key_masked: string;
    managed_via: string;
  };
}

export interface KnowledgeOverviewDto {
  summary: KnowledgeSummaryDto;
  source_groups: KnowledgeSourceGroupDto[];
  recent_documents: KnowledgeDocumentDto[];
  rag_status: {
    embedding_model: string;
    vector_db: string;
    qdrant: QdrantConnectionDto;
    last_synced_at?: string | null;
    groq_configured: boolean;
  };
  business_rules: string[];
}

export interface PlaygroundRetrievedDocDto {
  doc_id: string;
  title: string;
  source_type: string;
  url: string;
  score: number;
  chunk_content: string;
}

export interface PlaygroundResultDto {
  evaluation_id: string;
  question: string;
  intent?: 'KNOWLEDGE' | 'TRANSACTIONAL' | 'RECOMMENDATION' | string;
  tools_used?: string[];
  context_sent_to_llm?: string;
  answer: string;
  provider: string;
  model: string;
  response_time_ms: number;
  semantic_active: boolean;
  corpus_size: number;
  retrieved_docs: PlaygroundRetrievedDocDto[];
  is_accurate: boolean | null;
  note: string;
  created_at: string;
}

const BASE_URL =
  import.meta.env.VITE_API_BASE_URL !== undefined
    ? import.meta.env.VITE_API_BASE_URL
    : 'http://localhost:8000';

export const adminKnowledgeApi = {
  getOverview: async (): Promise<ApiResponse<KnowledgeOverviewDto>> => {
    return apiClient('/admin/knowledge-base/overview/', { method: 'GET', requiresAuth: true });
  },

  getDocuments: async (params?: {
    category?: string;
    status?: string;
    doc_type?: string;
    search?: string;
  }): Promise<ApiResponse<KnowledgeDocumentDto[]>> => {
    const sp = new URLSearchParams();
    if (params?.category && params.category !== 'ALL') sp.set('category', params.category);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    if (params?.doc_type && params.doc_type !== 'ALL') sp.set('doc_type', params.doc_type);
    if (params?.search?.trim()) sp.set('search', params.search.trim());
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiClient(`/admin/knowledge-base/documents/${qs}`, { method: 'GET', requiresAuth: true });
  },

  getDocumentDetail: async (sourceId: number): Promise<ApiResponse<KnowledgeDocumentDto>> => {
    return apiClient(`/admin/knowledge-base/documents/${sourceId}/`, { method: 'GET', requiresAuth: true });
  },

  createDocumentOrFaq: async (payload: {
    title?: string;
    category: string;
    content?: string;
    question?: string;
    answer?: string;
    source_url?: string;
    auto_approve?: boolean;
  }): Promise<ApiResponse<KnowledgeDocumentDto>> => {
    return apiClient('/admin/knowledge-base/documents/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  uploadDocumentFile: async (formData: FormData): Promise<ApiResponse<KnowledgeDocumentDto>> => {
    const token = getAccessToken();
    const res = await fetch(`${BASE_URL}/api/v1/admin/knowledge-base/documents/`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.message || 'Tải lên tài liệu thất bại.');
    }
    return data;
  },

  updateDocument: async (
    sourceId: number,
    payload: {
      title?: string;
      category?: string;
      content?: string;
      source_url?: string;
      is_active?: boolean;
      status?: string;
    }
  ): Promise<ApiResponse<KnowledgeDocumentDto>> => {
    return apiClient(`/admin/knowledge-base/documents/${sourceId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  deleteDocument: async (sourceId: number): Promise<ApiResponse<{ deleted_id: number }>> => {
    return apiClient(`/admin/knowledge-base/documents/${sourceId}/`, {
      method: 'DELETE',
      requiresAuth: true,
    });
  },

  reindexDocument: async (sourceId: number): Promise<ApiResponse<KnowledgeDocumentDto>> => {
    return apiClient(`/admin/knowledge-base/documents/${sourceId}/reindex/`, {
      method: 'POST',
      requiresAuth: true,
    });
  },

  syncKnowledgeBase: async (sourceGroup: string = 'ALL'): Promise<ApiResponse<any>> => {
    return apiClient('/admin/knowledge-base/sync/', {
      method: 'POST',
      body: JSON.stringify({ source_group: sourceGroup }),
      requiresAuth: true,
    });
  },

  getRagConfig: async (): Promise<ApiResponse<KnowledgeRagConfigDto>> => {
    return apiClient('/admin/knowledge-base/rag-config/', { method: 'GET', requiresAuth: true });
  },

  saveRagConfig: async (
    payload: Partial<KnowledgeRagConfigDto> & { action?: 'reset' }
  ): Promise<ApiResponse<KnowledgeRagConfigDto>> => {
    return apiClient('/admin/knowledge-base/rag-config/', {
      method: 'PUT',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  runPlayground: async (payload: {
    question: string;
    top_k?: number;
    similarity_threshold?: number;
  }): Promise<ApiResponse<PlaygroundResultDto>> => {
    return apiClient('/admin/knowledge-base/playground/', {
      method: 'POST',
      body: JSON.stringify({ action: 'query', ...payload }),
      requiresAuth: true,
    });
  },

  ratePlaygroundAnswer: async (payload: {
    evaluation_id: string;
    is_accurate: boolean;
    note?: string;
  }): Promise<ApiResponse<any>> => {
    return apiClient('/admin/knowledge-base/playground/', {
      method: 'POST',
      body: JSON.stringify({ action: 'rate', ...payload }),
      requiresAuth: true,
    });
  },
};
