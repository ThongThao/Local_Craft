import { apiClient, ApiResponse, getAccessToken } from './client';

export interface FavoriteItemDto {
  favorite_id: number;
  user: number;
  target_type: 'PRODUCT' | 'WORKSHOP' | 'VILLAGE' | 'STORY';
  target_id: number;
  target_data?: {
    title: string;
    slug?: string;
    image?: string;
    price?: string;
    village_name?: string;
    province?: string;
    district?: string;
    category_name?: string;
    duration_minutes?: number;
  } | null;
  created_at: string;
}

export interface RecommendationMatch {
  id: number;
  type: 'workshop' | 'product' | 'village';
  title: string;
  artisan: string;
  village: string;
  location: string;
  price: number;
  formatted_price: string;
  image: string;
  match_score: number;
  match_label: string;
  reason: string;
}

export interface RecommendationResponse {
  query: string;
  matches: RecommendationMatch[];
  total_matches: number;
}

export interface UserPreferencesDto {
  preference_id?: number;
  preferred_categories?: string[] | null;
  preferred_activities?: string[] | null;
  preferred_provinces?: string[] | null;
  min_budget?: string | number | null;
  max_budget?: string | number | null;
  preferred_language?: string;
  allow_behavior_personalization?: boolean;
  onboarding_completed?: boolean;
  updated_at?: string;
}

export interface RecommendedItemDto {
  id: number;
  target_type: 'WORKSHOP' | 'PRODUCT' | 'VILLAGE';
  slug: string;
  title: string;
  subtitle?: string;
  category_name?: string;
  village_id?: number;
  village_name?: string;
  artisan_name?: string;
  location?: string;
  price?: number | null;
  duration_minutes?: number;
  remaining_seats?: number;
  next_session_at?: string | null;
  in_stock?: boolean;
  product_count?: number;
  workshop_count?: number;
  average_rating?: number | null;
  review_count?: number;
  image_url?: string;
  detail_url: string;
  reason: string;
  scores?: {
    hybrid: number;
    initial: number;
    behavior: number;
    quality: number;
  };
}

export interface RecommendationMetaDto {
  algorithm_version: string;
  mode: string;
  alpha: number;
  beta: number;
  allow_behavior_personalization: boolean;
  has_initial_preferences: boolean;
  has_behavior_signals: boolean;
}

export interface PersonalizedRecommendationsDto {
  meta: RecommendationMetaDto;
  for_you: RecommendedItemDto[];
  workshops: RecommendedItemDto[];
  products: RecommendedItemDto[];
  villages: RecommendedItemDto[];
  totals: {
    for_you: number;
    workshops: number;
    products: number;
    villages: number;
  };
}

export interface RecommendationSectionListDto {
  meta: RecommendationMetaDto;
  section: 'workshops' | 'products' | 'villages';
  results: RecommendedItemDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface TrackInteractionPayload {
  target_type: 'PRODUCT' | 'WORKSHOP' | 'VILLAGE' | 'STORY';
  target_id?: number;
  action_type: 'VIEW' | 'SEARCH' | 'CLICK' | 'FAVORITE' | 'ADD_TO_CART' | 'REVIEW' | 'BOOKING' | 'PURCHASE';
  metadata?: Record<string, any>;
}

export interface RecommendationFeedbackPayload {
  target_type: 'PRODUCT' | 'WORKSHOP' | 'VILLAGE' | 'STORY';
  target_id: number;
  feedback_type: 'NOT_INTERESTED' | 'CLICKED' | 'HELPFUL' | 'CONVERTED';
  reason?: string;
}

const buildRecQuery = (params?: {
  limit?: number;
  page?: number;
  location?: string;
  min_budget?: number;
  max_budget?: number;
  refresh?: boolean;
}): string => {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.limit) q.set('limit', String(params.limit));
  if (params.page) q.set('page', String(params.page));
  if (params.location?.trim()) q.set('location', params.location.trim());
  if (params.min_budget !== undefined) q.set('min_budget', String(params.min_budget));
  if (params.max_budget !== undefined) q.set('max_budget', String(params.max_budget));
  if (params.refresh) q.set('refresh', '1');
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const recommendationsApi = {
  getFavorites: async (targetType?: string): Promise<ApiResponse<FavoriteItemDto[]>> => {
    const query = targetType ? `?target_type=${encodeURIComponent(targetType)}` : '';
    return apiClient(`/favorites/${query}`, { requiresAuth: true });
  },

  toggleFavorite: async (
    targetType: 'PRODUCT' | 'WORKSHOP' | 'VILLAGE' | 'STORY',
    targetId: number
  ): Promise<ApiResponse<{ is_favorite: boolean; favorite_id?: number }>> => {
    return apiClient('/favorites/', {
      method: 'POST',
      body: JSON.stringify({ target_type: targetType, target_id: targetId }),
      requiresAuth: true,
    });
  },

  queryRecommendations: async (payload: {
    query: string;
    min_budget?: number;
    max_budget?: number;
    location?: string;
  }): Promise<ApiResponse<RecommendationResponse>> => {
    return apiClient('/query/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
  },

  getUserPreferences: async (): Promise<ApiResponse<UserPreferencesDto>> => {
    return apiClient('/recommendations/preferences/', { requiresAuth: true });
  },

  updateUserPreferences: async (
    payload: Partial<UserPreferencesDto>
  ): Promise<ApiResponse<UserPreferencesDto>> => {
    return apiClient('/recommendations/preferences/', {
      method: 'PUT',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getPersonalized: async (params?: {
    limit?: number;
    location?: string;
    min_budget?: number;
    max_budget?: number;
    refresh?: boolean;
  }): Promise<ApiResponse<PersonalizedRecommendationsDto>> => {
    return apiClient(`/recommendations/personalized/${buildRecQuery(params)}`, {
      method: 'GET',
      requiresAuth: false,
      optionalAuth: true,
    });
  },

  getRecommendedWorkshops: async (params?: {
    limit?: number;
    page?: number;
    location?: string;
    min_budget?: number;
    max_budget?: number;
    refresh?: boolean;
  }): Promise<ApiResponse<RecommendationSectionListDto>> => {
    return apiClient(`/recommendations/workshops/${buildRecQuery(params)}`, {
      method: 'GET',
      requiresAuth: false,
      optionalAuth: true,
    });
  },

  getRecommendedProducts: async (params?: {
    limit?: number;
    page?: number;
    location?: string;
    min_budget?: number;
    max_budget?: number;
    refresh?: boolean;
  }): Promise<ApiResponse<RecommendationSectionListDto>> => {
    return apiClient(`/recommendations/products/${buildRecQuery(params)}`, {
      method: 'GET',
      requiresAuth: false,
      optionalAuth: true,
    });
  },

  getRecommendedVillages: async (params?: {
    limit?: number;
    page?: number;
    location?: string;
    refresh?: boolean;
  }): Promise<ApiResponse<RecommendationSectionListDto>> => {
    return apiClient(`/recommendations/villages/${buildRecQuery(params)}`, {
      method: 'GET',
      requiresAuth: false,
      optionalAuth: true,
    });
  },

  trackInteraction: async (
    payload: TrackInteractionPayload
  ): Promise<ApiResponse<{ recorded: boolean }> | null> => {
    if (!getAccessToken()) return null;
    try {
      return await apiClient('/recommendations/interactions/', {
        method: 'POST',
        body: JSON.stringify(payload),
        requiresAuth: true,
      });
    } catch {
      return null;
    }
  },

  submitFeedback: async (
    payload: RecommendationFeedbackPayload
  ): Promise<ApiResponse<any>> => {
    return apiClient('/recommendations/feedback/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },
};
