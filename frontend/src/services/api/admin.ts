import { apiClient, ApiResponse } from './client';

export type AdminDashboardRange = '7d' | '30d' | '12m';

export interface AdminDashboardKpis {
  total_accounts: number;
  new_accounts_month: number;
  account_growth_pct: number;
  total_artisans: number;
  pending_artisans: number;
  total_villages: number;
  pending_villages: number;
  approved_products: number;
  approved_workshops: number;
  total_transactions: number;
  monthly_successful_transactions: number;
  transaction_growth_pct: number;
  total_revenue: number;
  order_revenue?: number;
  workshop_revenue?: number;
  monthly_revenue?: number;
  revenue_growth_pct?: number;
}

export interface AdminTransactionPoint {
  label: string;
  orders: number;
  bookings: number;
  total: number;
  revenue: number;
}

export interface AdminRoleSlice {
  code: 'TOURIST' | 'CRAFT_VILLAGE' | 'ADMIN' | string;
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface AdminContentStats {
  villages_approved: number;
  villages_pending: number;
  products_visible: number;
  products_pending: number;
  workshops_active: number;
  workshops_pending: number;
  total_reviews: number;
}

export interface AdminRecentTransaction {
  id: string;
  code: string;
  payment_code: string;
  actor_name: string;
  actor_email: string;
  transaction_type: 'ORDER' | 'WORKSHOP';
  transaction_type_label: string;
  target_title: string;
  amount: number;
  payment_method: string;
  status: 'SUCCESS' | 'PENDING' | 'FAILED' | 'REFUNDED';
  raw_status: string;
  created_at: string;
  target_id: number;
}

export interface AdminRecentActivity {
  id: string;
  kind:
    | 'ARTISAN_PENDING'
    | 'VILLAGE_PENDING'
    | 'PRODUCT_PENDING'
    | 'WORKSHOP_PENDING'
    | 'REFUND_PENDING'
    | 'SUPPORT_PENDING';
  title_prefix: string;
  subject: string;
  created_at: string;
  action_label: string;
  action_variant: 'outline' | 'primary' | 'clay';
  target_section: string;
  target_id: number;
}

export interface AdminSidebarBadges {
  artisans: number;
  villages: number;
  products: number;
  workshops: number;
  transactions: number;
  settlements?: number;
  support_requests?: number;
  total_pending: number;
}

export interface AdminDashboardDto {
  range: AdminDashboardRange;
  updated_at: string;
  kpis: AdminDashboardKpis;
  transaction_series: AdminTransactionPoint[];
  role_distribution: AdminRoleSlice[];
  content_stats: AdminContentStats;
  recent_transactions: AdminRecentTransaction[];
  recent_activities: AdminRecentActivity[];
  sidebar_badges: AdminSidebarBadges;
}

export type AdminUserRoleCode = 'TOURIST' | 'CRAFT_VILLAGE' | 'ADMIN';
export type AdminUserStatusCode = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface AdminUserDto {
  user_id: number;
  email: string;
  full_name: string;
  phone?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  address?: string | null;
  avatar_url?: string | null;
  status: AdminUserStatusCode;
  role_code: AdminUserRoleCode;
  role_name: string;
  email_verified: boolean;
  email_verified_at?: string | null;
  last_login?: string | null;
  created_at?: string | null;
  orders_count: number;
  bookings_count: number;
  reviews_count: number;
  managed_village_name?: string | null;
  managed_village_status?: string | null;
}

export interface AdminUserRecentActivityDto {
  id: string;
  type: 'ORDER' | 'WORKSHOP';
  code: string;
  title: string;
  amount: number;
  status: string;
  payment_status: string;
  created_at: string;
}

export interface AdminUserSuspiciousActivityDto {
  id: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  detail: string;
  detected_at?: string | null;
}

export interface AdminUserPendingSupportDto {
  request_id: number;
  ticket_code: string;
  category: string;
  category_label: string;
  subject: string;
  requested_email?: string | null;
  status: 'PENDING' | 'IN_PROGRESS' | string;
  status_label: string;
  created_at?: string | null;
}

export interface AdminUserDetailDto extends AdminUserDto {
  password_changed_at?: string | null;
  updated_at?: string | null;
  favorites_count: number;
  total_spent: number;
  spent_breakdown?: {
    orders_spent: number;
    bookings_spent: number;
    refunded_total: number;
  };
  managed_village_info?: {
    village_id: number;
    village_name: string;
    province: string;
    status: string;
    products_count: number;
    workshops_count: number;
  } | null;
  recent_activities: AdminUserRecentActivityDto[];
  risk_level?: 'SAFE' | 'LOW' | 'MEDIUM' | 'HIGH';
  suspicious_activities: AdminUserSuspiciousActivityDto[];
  pending_support_requests?: AdminUserPendingSupportDto[];
  total_support_requests_count?: number;
}

export interface AdminUsersSummaryDto {
  total: number;
  active: number;
  inactive: number;
  suspended: number;
  tourists: number;
  craft_villages: number;
  admins: number;
  new_30d: number;
}

export interface AdminUsersResponseDto {
  summary: AdminUsersSummaryDto;
  users: AdminUserDto[];
}

export type AdminVillageStatusCode = 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'REJECTED';

export interface AdminVillageManagerDto {
  user_id: number;
  full_name: string;
  email: string;
  phone?: string | null;
  avatar_url?: string | null;
  status: string;
  last_login?: string | null;
  created_at?: string | null;
}

export interface AdminVillageDetailFieldsDto {
  tagline?: string;
  heritage_badge?: string;
  founded_era?: string;
  about_headline?: string;
  craft_specialty?: string;
  craft_specialty_note?: string;
  location_highlight?: string;
  signature_feature?: string;
  signature_feature_note?: string;
  best_visit_time?: string;
  opening_hours?: string;
  travel_guide?: string;
  nearby_landmarks?: string;
}

export interface AdminVillageDto {
  village_id: number;
  village_name: string;
  slug: string;
  description: string;
  province: string;
  district: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
  cover_image_url: string;
  status: AdminVillageStatusCode;
  moderation_note?: string;
  manager_user: AdminVillageManagerDto | null;
  detail: AdminVillageDetailFieldsDto | null;
  craft_specialty: string;
  artisans_count: number;
  products_count: number;
  products_approved_count: number;
  products_pending_count: number;
  workshops_count: number;
  workshops_approved_count: number;
  workshops_pending_count: number;
  stories_count: number;
  transactions_count: number;
  total_revenue: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface AdminVillageMetricsDto {
  orders_revenue: number;
  bookings_revenue: number;
  refunded_total: number;
  total_revenue: number;
  orders_total: number;
  orders_completed: number;
  orders_pending: number;
  orders_cancelled: number;
  bookings_total: number;
  bookings_confirmed: number;
  bookings_cancelled: number;
  reviews_count: number;
  avg_rating: number;
}

export interface AdminVillageArtisanItemDto {
  artisan_id: number;
  display_name: string;
  avatar_url: string;
  bio: string;
  experience_years: number;
  verification_status: string;
  verification_note: string;
  created_at?: string | null;
}

export interface AdminVillageProductItemDto {
  product_id: number;
  product_name: string;
  slug: string;
  category_name: string;
  artisan_name: string;
  base_price: number;
  variants_count: number;
  cover_image_url: string;
  status: string;
  moderation_note: string;
  published_at?: string | null;
  created_at?: string | null;
}

export interface AdminVillageWorkshopItemDto {
  workshop_id: number;
  workshop_name: string;
  slug: string;
  category_name: string;
  artisan_name: string;
  price_per_person: number;
  duration_minutes: number;
  min_participants: number;
  location_address: string;
  sessions_count: number;
  open_sessions_count: number;
  cover_image_url: string;
  status: string;
  created_at?: string | null;
}

export interface AdminVillageStoryItemDto {
  story_id: number;
  title: string;
  slug: string;
  summary: string;
  content?: string;
  artisan_name: string;
  cover_image_url: string;
  status: string;
  published_at?: string | null;
  created_at?: string | null;
}

export interface AdminVillageTransactionItemDto {
  id: string;
  type: 'ORDER' | 'WORKSHOP';
  code: string;
  customer_name: string;
  customer_email: string;
  title: string;
  amount: number;
  status: string;
  payment_status: string;
  created_at?: string | null;
}

export interface AdminVillageDetailDto extends AdminVillageDto {
  metrics?: AdminVillageMetricsDto;
  artisans?: AdminVillageArtisanItemDto[];
  products?: AdminVillageProductItemDto[];
  workshops?: AdminVillageWorkshopItemDto[];
  stories?: AdminVillageStoryItemDto[];
  recent_transactions?: AdminVillageTransactionItemDto[];
}

export interface AdminVillagesSummaryDto {
  total: number;
  active: number;
  pending: number;
  rejected: number;
  inactive: number;
  total_products: number;
  total_workshops: number;
  total_revenue: number;
}

export interface AdminVillagesListResponseDto {
  summary: AdminVillagesSummaryDto;
  provinces: string[];
  villages: AdminVillageDto[];
}

export const adminApi = {
  getDashboard: async (
    range: AdminDashboardRange = '30d'
  ): Promise<ApiResponse<AdminDashboardDto>> => {
    return apiClient<AdminDashboardDto>(`/admin/dashboard/?range=${encodeURIComponent(range)}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getUsers: async (params?: {
    search?: string;
    role?: string;
    status?: string;
    ordering?: string;
  }): Promise<ApiResponse<AdminUsersResponseDto>> => {
    const query = new URLSearchParams();
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.role && params.role !== 'ALL') query.set('role', params.role);
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.ordering) query.set('ordering', params.ordering);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient<AdminUsersResponseDto>(`/admin/users/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getUserDetail: async (userId: number): Promise<ApiResponse<AdminUserDetailDto>> => {
    return apiClient<AdminUserDetailDto>(`/admin/users/${userId}/`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  updateUser: async (
    userId: number,
    payload: { status: AdminUserStatusCode }
  ): Promise<ApiResponse<AdminUserDto>> => {
    return apiClient<AdminUserDto>(`/admin/users/${userId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getVillages: async (params?: {
    search?: string;
    status?: string;
    province?: string;
    ordering?: string;
  }): Promise<ApiResponse<AdminVillagesListResponseDto>> => {
    const query = new URLSearchParams();
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.province && params.province !== 'ALL') query.set('province', params.province);
    if (params?.ordering) query.set('ordering', params.ordering);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient<AdminVillagesListResponseDto>(`/admin/villages/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getVillageDetail: async (villageId: number): Promise<ApiResponse<AdminVillageDetailDto>> => {
    return apiClient<AdminVillageDetailDto>(`/admin/villages/${villageId}/`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  updateVillageStatus: async (
    villageId: number,
    status: 'ACTIVE' | 'INACTIVE' | 'REJECTED',
    moderationNote?: string
  ): Promise<ApiResponse<AdminVillageDetailDto>> => {
    const body: Record<string, string> = { status };
    if (moderationNote !== undefined) {
      body.moderation_note = moderationNote;
    }
    return apiClient<AdminVillageDetailDto>(`/admin/villages/${villageId}/`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      requiresAuth: true,
    });
  },

  getProducts: async (params?: {
    search?: string;
    status?: string;
    village_id?: number | string;
    category_id?: number | string;
    ordering?: string;
  }): Promise<ApiResponse<AdminProductsListResponseDto>> => {
    const query = new URLSearchParams();
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.village_id && params.village_id !== 'ALL') {
      query.set('village_id', String(params.village_id));
    }
    if (params?.category_id && params.category_id !== 'ALL') {
      query.set('category_id', String(params.category_id));
    }
    if (params?.ordering) query.set('ordering', params.ordering);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient<AdminProductsListResponseDto>(`/admin/products/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getProductDetail: async (productId: number): Promise<ApiResponse<AdminProductDetailDto>> => {
    return apiClient<AdminProductDetailDto>(`/admin/products/${productId}/`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  moderateProduct: async (
    productId: number,
    action: AdminProductModerationAction,
    moderationNote?: string
  ): Promise<ApiResponse<AdminProductDetailDto>> => {
    const body: Record<string, string> = { action };
    if (moderationNote !== undefined) {
      body.moderation_note = moderationNote;
    }
    return apiClient<AdminProductDetailDto>(`/admin/products/${productId}/`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      requiresAuth: true,
    });
  },

  getWorkshops: async (params?: {
    search?: string;
    status?: string;
    village_id?: number | string;
    category_id?: number | string;
    ordering?: string;
  }): Promise<ApiResponse<AdminWorkshopsListResponseDto>> => {
    const query = new URLSearchParams();
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.village_id && params.village_id !== 'ALL') {
      query.set('village_id', String(params.village_id));
    }
    if (params?.category_id && params.category_id !== 'ALL') {
      query.set('category_id', String(params.category_id));
    }
    if (params?.ordering) query.set('ordering', params.ordering);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient<AdminWorkshopsListResponseDto>(`/admin/workshops/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getWorkshopDetail: async (workshopId: number): Promise<ApiResponse<AdminWorkshopDetailDto>> => {
    return apiClient<AdminWorkshopDetailDto>(`/admin/workshops/${workshopId}/`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  moderateWorkshop: async (
    workshopId: number,
    action: AdminProductModerationAction,
    moderationNote?: string
  ): Promise<ApiResponse<AdminWorkshopDetailDto>> => {
    const body: Record<string, string> = { action };
    if (moderationNote !== undefined) {
      body.moderation_note = moderationNote;
    }
    return apiClient<AdminWorkshopDetailDto>(`/admin/workshops/${workshopId}/`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      requiresAuth: true,
    });
  },

  getTransactions: async (params?: {
    search?: string;
    payment_status?: string;
    payment_method?: string;
    transaction_type?: string;
    refund_status?: string;
    from_date?: string;
    to_date?: string;
  }): Promise<ApiResponse<AdminTransactionsListResponseDto>> => {
    const query = new URLSearchParams();
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.payment_status && params.payment_status !== 'ALL') {
      query.set('payment_status', params.payment_status);
    }
    if (params?.payment_method && params.payment_method !== 'ALL') {
      query.set('payment_method', params.payment_method);
    }
    if (params?.transaction_type && params.transaction_type !== 'ALL') {
      query.set('transaction_type', params.transaction_type);
    }
    if (params?.refund_status && params.refund_status !== 'ALL') {
      query.set('refund_status', params.refund_status);
    }
    if (params?.from_date) query.set('from_date', params.from_date);
    if (params?.to_date) query.set('to_date', params.to_date);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient<AdminTransactionsListResponseDto>(`/admin/transactions/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },
};

export type AdminProductStatusCode = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'HIDDEN';
export type AdminProductModerationAction = 'APPROVE' | 'REJECT' | 'HIDE' | 'UNHIDE';

export interface AdminProductsSummaryDto {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  hidden: number;
  draft: number;
}

export interface AdminProductImageDto {
  product_image_id: number;
  image_url: string;
  sort_order: number;
}

export interface AdminProductVariantDto {
  variant_id: number;
  sku: string;
  variant_name: string;
  color: string;
  size: string;
  price: number;
  weight_gram?: number | null;
  is_active: boolean;
  attributes: Record<string, string>;
  stock_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
}

export interface AdminProductDto {
  product_id: number;
  product_name: string;
  slug: string;
  base_price: number;
  min_price: number;
  max_price: number;
  cover_image_url?: string | null;
  status: AdminProductStatusCode;
  moderation_note: string;
  published_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  village_id: number;
  village_name: string;
  village_slug: string;
  village_status: string;
  village_province: string;
  artisan_id?: number | null;
  artisan_name: string;
  category_id: number;
  category_name: string;
  variants_count: number;
  active_variants_count: number;
  total_stock: number;
  total_available: number;
  images_count: number;
  sold_count: number;
  average_rating: number;
  reviews_count: number;
}

export interface AdminProductDetailMetaDto {
  heritage_code: string;
  craft_subtitle: string;
  compare_at_price?: number | null;
  gift_packaging_note: string;
  artisan_craft_note: string;
  shipping_note: string;
  specifications: Array<Record<string, any> | string>;
  crafting_steps: Array<Record<string, any> | string>;
  care_guides: Array<Record<string, any> | string>;
  heritage_metrics: Array<Record<string, any> | string>;
}

export interface AdminProductRecentOrderDto {
  order_id: number;
  order_code: string;
  customer_name: string;
  variant_name: string;
  quantity: number;
  line_total: number;
  order_status: string;
  payment_status: string;
  created_at?: string | null;
}

export interface AdminDetailReviewDto {
  review_id: number;
  user_name: string;
  rating: number;
  title: string;
  content: string;
  status: string;
  reply_content: string;
  created_at?: string | null;
}

export interface AdminProductDetailDto extends AdminProductDto {
  description: string;
  artisan_avatar_url?: string | null;
  artisan_verification_status?: string | null;
  artisan_bio?: string;
  artisan_experience_years?: number;
  detail?: AdminProductDetailMetaDto;
  images: AdminProductImageDto[];
  variants: AdminProductVariantDto[];
  revenue_total?: number;
  recent_orders?: AdminProductRecentOrderDto[];
  recent_reviews?: AdminDetailReviewDto[];
}

export interface AdminProductsListResponseDto {
  summary: AdminProductsSummaryDto;
  villages: Array<{ village_id: number; village_name: string }>;
  categories: Array<{ category_id: number; category_name: string }>;
  products: AdminProductDto[];
}

export type AdminWorkshopStatusCode = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'HIDDEN';

export interface AdminWorkshopsSummaryDto {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  hidden: number;
  draft: number;
}

export interface AdminWorkshopSessionDto {
  session_id: number;
  start_at?: string | null;
  end_at?: string | null;
  capacity: number;
  booked_participants: number;
  remaining_seats: number;
  price_per_person: number;
  shift_label: string;
  session_focus: string;
  status: string;
}

export interface AdminWorkshopDto {
  workshop_id: number;
  workshop_name: string;
  slug: string;
  duration_minutes: number;
  price_per_person: number;
  min_participants: number;
  location_address: string;
  cover_image_url?: string | null;
  status: AdminWorkshopStatusCode;
  created_at?: string | null;
  updated_at?: string | null;
  village_id: number;
  village_name: string;
  village_slug: string;
  village_status: string;
  village_province: string;
  artisan_id?: number | null;
  artisan_name: string;
  category_id?: number | null;
  category_name: string;
  sessions_count: number;
  open_upcoming_sessions_count: number;
  next_session_at?: string | null;
  total_bookings: number;
  total_participants: number;
  average_rating: number;
  reviews_count: number;
}

export interface AdminWorkshopDetailMetaDto {
  workshop_code: string;
  experience_badge: string;
  heritage_cert_label: string;
  price_badge: string;
  process_subtitle: string;
  agenda_steps: Array<Record<string, any> | string>;
  preparation_notes: Array<Record<string, any> | string>;
  included_items: Array<Record<string, any> | string>;
  artisan_quote: string;
  artisan_lineage: string;
  artisan_specialty: string;
  distance_note: string;
  booking_policy_note: string;
}

export interface AdminWorkshopRecentBookingDto {
  booking_id: number;
  booking_code: string;
  customer_name: string;
  customer_phone: string;
  session_start_at?: string | null;
  participant_count: number;
  total_amount: number;
  status: string;
  created_at?: string | null;
}

export interface AdminWorkshopDetailDto extends AdminWorkshopDto {
  description: string;
  artisan_avatar_url?: string | null;
  artisan_verification_status?: string | null;
  artisan_bio?: string;
  artisan_experience_years?: number;
  takeaway_summary: string;
  included_summary: string;
  participant_eligibility: string;
  gallery_images: string[];
  detail?: AdminWorkshopDetailMetaDto;
  session_stats?: {
    total: number;
    open: number;
    full: number;
    completed: number;
    cancelled: number;
  };
  sessions: AdminWorkshopSessionDto[];
  revenue_total?: number;
  recent_bookings?: AdminWorkshopRecentBookingDto[];
  recent_reviews?: AdminDetailReviewDto[];
}

export interface AdminWorkshopsListResponseDto {
  summary: AdminWorkshopsSummaryDto;
  villages: Array<{ village_id: number; village_name: string }>;
  categories: Array<{ category_id: number; category_name: string }>;
  workshops: AdminWorkshopDto[];
}

export interface AdminTransactionSummaryDto {
  total_payments: number;
  success_payments: number;
  pending_payments: number;
  failed_payments: number;
  refunded_payments: number;
  gross_revenue: number;
  total_refunded_amount: number;
  net_revenue: number;
  refunds_total: number;
  refunds_requested: number;
  refunds_processing: number;
  refunds_completed: number;
  refunds_rejected: number;
  pending_refund_amount: number;
}

export interface AdminPaymentTransactionDto {
  payment_id: number;
  payment_code: string;
  provider_transaction_id: string;
  checkout_group: string;
  payment_method: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
  paid_at?: string | null;
  created_at?: string | null;
  transaction_type: 'ORDER' | 'WORKSHOP';
  reference_code: string;
  village_name: string;
  customer_name: string;
  customer_email: string;
  refund_count: number;
  refunded_amount: number;
  latest_refund_status?: string | null;
  latest_refund_code?: string | null;
}

export interface AdminRefundItemDto {
  refund_id: number;
  refund_code: string;
  status: 'REQUESTED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED';
  amount_requested: number;
  amount_approved?: number | null;
  reason: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  transfer_proof_url?: string;
  admin_note: string;
  requested_at?: string | null;
  processed_at?: string | null;
  created_at?: string | null;
  payment_id?: number | null;
  payment_code: string;
  payment_method: string;
  payment_amount: number;
  provider_transaction_id: string;
  transaction_type: 'ORDER' | 'WORKSHOP';
  reference_code: string;
  village_name: string;
  customer_name: string;
  customer_email: string;
  policy_name: string;
  policy_percentage?: number | null;
}

export interface AdminTransactionsListResponseDto {
  summary: AdminTransactionSummaryDto;
  payments: AdminPaymentTransactionDto[];
  refunds: AdminRefundItemDto[];
}
