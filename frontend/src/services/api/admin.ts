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
};
