import { apiClient, ApiResponse } from './client';

export interface VillageDto {
  village_id: number;
  village_name: string;
  slug: string;
  tagline?: string | null;
  heritage_badge?: string | null;
  founded_era?: string | null;
  about_headline?: string | null;
  description: string;
  craft_specialty?: string | null;
  craft_specialty_note?: string | null;
  location_highlight?: string | null;
  signature_feature?: string | null;
  signature_feature_note?: string | null;
  best_visit_time?: string | null;
  opening_hours?: string | null;
  travel_guide?: string | null;
  nearby_landmarks?: string | null;
  province: string;
  district?: string;
  address?: string;
  latitude?: string | number | null;
  longitude?: string | number | null;
  cover_image_url?: string;
  status: string;
  moderation_note?: string | null;
  artisan_count?: number;
  story_count?: number;
  product_count?: number;
  workshop_count?: number;
  has_workshop?: boolean;
  craft_categories?: string[];
  average_rating?: number | null;
  review_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface VillageDetailDto extends VillageDto {
  artisans: ArtisanDto[];
  products: ProductDto[];
  workshops: WorkshopDto[];
  stories: CraftStoryDto[];
}

export interface CategoryDto {
  category_id: number;
  parent_category?: number | null;
  category_name: string;
  slug: string;
  description?: string;
  status: string;
}

export interface ArtisanDto {
  artisan_id: number;
  avatar_url?: string;
  village: number;
  village_name?: string;
  village_province?: string;
  display_name: string;
  bio: string;
  experience_years: number;
  verification_status: string;
  product_count?: number;
  workshop_count?: number;
}

export interface ProductSpecItem {
  icon?: string;
  label: string;
  title: string;
  detail: string;
}

export interface ProductCraftingStep {
  step: string;
  title: string;
  duration?: string;
  description: string;
}

export interface ProductCareGuide {
  title: string;
  description: string;
  do_note?: string;
}

export interface ProductHeritageMetric {
  value: string;
  label: string;
}

export interface ProductDetailInfoDto {
  detail_id: number;
  heritage_code?: string | null;
  craft_subtitle?: string | null;
  compare_at_price?: string | null;
  gift_packaging_note?: string | null;
  artisan_craft_note?: string | null;
  shipping_note?: string | null;
  variant_option_label?: string | null;
  specs_tab_label?: string | null;
  process_tab_label?: string | null;
  care_tab_label?: string | null;
  specifications?: ProductSpecItem[];
  crafting_steps?: ProductCraftingStep[];
  care_guides?: ProductCareGuide[];
  heritage_metrics?: ProductHeritageMetric[];
}

export interface ProductDto {
  product_id: number;
  village: number;
  village_name: string;
  village_slug?: string;
  village_province?: string;
  artisan?: number | null;
  artisan_name?: string | null;
  category: number;
  category_name: string;
  category_slug?: string;
  product_name: string;
  slug: string;
  description: string;
  base_price: string;
  cover_image_url?: string;
  status: string;
  average_rating?: number | null;
  review_count?: number;
  total_stock?: number;
  in_stock?: boolean;
  is_unique_piece?: boolean;
  craft_badge?: { label: string; tone: 'terracotta' | 'moss' | 'parchment' | 'coral' | 'sage' };
  images?: Array<{ product_image_id: number; image_url: string; alt_text?: string; is_primary: boolean }>;
  variants?: Array<{
    variant_id: number;
    sku: string;
    variant_name: string;
    color?: string | null;
    size?: string | null;
    weight_gram?: number | null;
    price: string;
    sellable_quantity: number;
  }>;
}

export interface ProductDetailDto extends ProductDto {
  detail?: ProductDetailInfoDto | null;
  village_info?: {
    village_id: number;
    village_name: string;
    slug: string;
    province: string;
    district?: string | null;
    address?: string | null;
    description?: string | null;
    cover_image_url?: string | null;
    about_headline?: string | null;
    heritage_badge?: string | null;
    founded_era?: string | null;
  } | null;
  artisan_info?: {
    artisan_id: number;
    display_name: string;
    avatar_url?: string | null;
    bio?: string | null;
    experience_years: number;
    verification_status: string;
    village_name?: string;
    product_count?: number;
    workshop_count?: number;
  } | null;
  related_products?: ProductDto[];
  refund_policy?: {
    source: string;
    summary: string;
    policy_id?: number | null;
    policy_name?: string;
    refund_percentage?: number;
    fixed_fee?: string;
  } | null;
}

export interface WorkshopSessionDto {
  session_id: number;
  workshop: number;
  start_at: string;
  end_at: string;
  capacity: number;
  booked_participants: number;
  price_per_person: string;
  shift_label?: string;
  session_focus?: string;
  status: string;
  remaining_seats: number;
}

export interface WorkshopGalleryItem {
  url: string;
  caption?: string;
}

export interface WorkshopAgendaStep {
  step: string;
  title: string;
  description: string;
  duration?: string;
  highlighted?: boolean;
}

export interface WorkshopPrepNote {
  icon?: string;
  title: string;
  description: string;
}

export interface WorkshopIncludedItem {
  label: string;
  badge: string;
}

export interface WorkshopDetailInfoDto {
  detail_id: number;
  workshop_code?: string | null;
  experience_badge?: string | null;
  heritage_cert_label?: string | null;
  gallery_tags?: string[];
  gallery_images?: WorkshopGalleryItem[];
  takeaway_summary?: string | null;
  price_badge?: string | null;
  included_summary?: string | null;
  process_subtitle?: string | null;
  agenda_steps?: WorkshopAgendaStep[];
  preparation_notes?: WorkshopPrepNote[];
  artisan_quote?: string | null;
  artisan_lineage?: string | null;
  artisan_specialty?: string | null;
  distance_note?: string | null;
  participant_eligibility?: string | null;
  station_badge?: string | null;
  included_items?: WorkshopIncludedItem[];
  booking_policy_note?: string | null;
}

export interface WorkshopDto {
  workshop_id: number;
  village: number;
  village_name: string;
  village_slug?: string;
  village_province?: string;
  artisan?: number | null;
  artisan_name?: string | null;
  artisan_avatar?: string | null;
  category?: number | null;
  category_name: string;
  category_slug?: string;
  workshop_name: string;
  slug: string;
  description: string;
  duration_minutes: number;
  price_per_person: string;
  min_participants: number;
  location_address: string;
  cover_image_url?: string;
  status: string;
  remaining_seats?: number;
  max_capacity?: number;
  open_sessions_count?: number;
  next_session_at?: string | null;
  average_rating?: number | null;
  review_count?: number;
  sessions?: WorkshopSessionDto[];
}

export interface WorkshopDetailDto extends WorkshopDto {
  detail?: WorkshopDetailInfoDto | null;
  village_info?: {
    village_id: number;
    village_name: string;
    slug: string;
    province: string;
    district?: string | null;
    address?: string | null;
    description?: string | null;
    cover_image_url?: string | null;
    about_headline?: string | null;
    heritage_badge?: string | null;
    location_highlight?: string | null;
  } | null;
  artisan_info?: {
    artisan_id: number;
    display_name: string;
    avatar_url?: string | null;
    bio?: string | null;
    experience_years: number;
    verification_status: string;
    village_name?: string;
    product_count?: number;
    workshop_count?: number;
  } | null;
  related_workshops?: WorkshopDto[];
  refund_policy?: {
    source: string;
    summary: string;
    tiers?: Array<{
      policy_id?: number | null;
      policy_name: string;
      hours_before_start?: number | null;
      refund_percentage: number;
      fixed_fee?: string;
      description?: string;
    }>;
  } | null;
}

export interface CraftStoryDto {
  story_id: number;
  village: number;
  village_name: string;
  artisan_name: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  cover_image_url?: string;
}

const buildQuery = (params?: Record<string, string | number | undefined>) => {
  if (!params) return '';
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  });
  const q = sp.toString();
  return q ? `?${q}` : '';
};

export interface VillageProfilePayload {
  village_name: string;
  slug?: string;
  province: string;
  district?: string | null;
  address?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
  cover_image_url?: string | null;
  description?: string | null;
  tagline?: string | null;
  heritage_badge?: string | null;
  founded_era?: string | null;
  about_headline?: string | null;
  craft_specialty?: string | null;
  craft_specialty_note?: string | null;
  location_highlight?: string | null;
  signature_feature?: string | null;
  signature_feature_note?: string | null;
  best_visit_time?: string | null;
  opening_hours?: string | null;
  travel_guide?: string | null;
  nearby_landmarks?: string | null;
}

export const discoveryApi = {
  getCategories: async (): Promise<ApiResponse<CategoryDto[]>> => {
    return apiClient('/products/categories/', { requiresAuth: false });
  },

  getVillages: async (params?: {
    province?: string;
    search?: string;
    has_workshop?: string;
    category?: string;
  }): Promise<ApiResponse<VillageDto[]>> => {
    return apiClient(`/villages/${buildQuery(params)}`, { requiresAuth: false });
  },

  createVillage: async (payload: VillageProfilePayload): Promise<ApiResponse<VillageDto>> => {
    return apiClient('/villages/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getMyVillage: async (): Promise<ApiResponse<VillageDto>> => {
    return apiClient('/villages/my-village/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  updateMyVillage: async (
    payload: Partial<VillageProfilePayload>
  ): Promise<ApiResponse<VillageDto>> => {
    return apiClient('/villages/my-village/', {
      method: 'PUT',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getVillageDetail: async (idOrSlug: string | number): Promise<ApiResponse<VillageDetailDto>> => {
    const endpoint = typeof idOrSlug === 'number' || !isNaN(Number(idOrSlug))
      ? `/villages/${idOrSlug}/`
      : `/villages/slug/${idOrSlug}/`;
    return apiClient(endpoint, { requiresAuth: false });
  },

  getArtisans: async (params?: { village_id?: number; search?: string }): Promise<ApiResponse<ArtisanDto[]>> => {
    return apiClient(`/artisans/${buildQuery(params)}`, { requiresAuth: false });
  },

  getArtisanDetail: async (id: number): Promise<ApiResponse<ArtisanDto>> => {
    return apiClient(`/artisans/${id}/`, { requiresAuth: false });
  },

  getProducts: async (params?: {
    category?: string;
    search?: string;
    village_id?: number;
    province?: string;
    min_price?: number;
    max_price?: number;
    in_stock?: string;
    unique_only?: string;
    sort?: string;
  }): Promise<ApiResponse<ProductDto[]>> => {
    return apiClient(`/products/${buildQuery(params)}`, { requiresAuth: false });
  },

  getProductDetail: async (idOrSlug: string | number): Promise<ApiResponse<ProductDetailDto>> => {
    const endpoint =
      typeof idOrSlug === 'number' || !isNaN(Number(idOrSlug))
        ? `/products/${idOrSlug}/`
        : `/products/slug/${idOrSlug}/`;
    return apiClient(endpoint, { requiresAuth: false });
  },

  getWorkshops: async (params?: {
    search?: string;
    village_id?: number;
    province?: string;
    category?: string;
    min_price?: number;
    max_price?: number;
    date?: string;
    sort?: string;
  }): Promise<ApiResponse<WorkshopDto[]>> => {
    return apiClient(`/workshops/${buildQuery(params)}`, { requiresAuth: false });
  },

  getWorkshopDetail: async (idOrSlug: string | number): Promise<ApiResponse<WorkshopDetailDto>> => {
    const endpoint =
      typeof idOrSlug === 'number' || !isNaN(Number(idOrSlug))
        ? `/workshops/${idOrSlug}/`
        : `/workshops/slug/${idOrSlug}/`;
    return apiClient(endpoint, { requiresAuth: false });
  },

  getWorkshopSessions: async (workshopId: number): Promise<ApiResponse<WorkshopSessionDto[]>> => {
    return apiClient(`/workshops/${workshopId}/sessions/`, { requiresAuth: false });
  },

  getStories: async (params?: { village_id?: number; artisan_id?: number }): Promise<ApiResponse<CraftStoryDto[]>> => {
    return apiClient(`/stories/${buildQuery(params)}`, { requiresAuth: false });
  },
};
