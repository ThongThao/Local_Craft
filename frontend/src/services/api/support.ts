import { apiClient, ApiResponse } from './client';

export type SupportRequestCategory =
  | 'EMAIL_CHANGE'
  | 'ACCOUNT'
  | 'ORDER_WORKSHOP'
  | 'PAYMENT_REFUND'
  | 'OTHER';

export type SupportRequestStatus = 'PENDING' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED';

export interface SupportRequestDto {
  request_id: number;
  ticket_code: string;
  category: SupportRequestCategory;
  category_label: string;
  subject: string;
  description: string;
  current_email_snapshot: string;
  requested_email?: string | null;
  email_applied: boolean;
  status: SupportRequestStatus;
  status_label: string;
  admin_note?: string | null;
  handled_by_name?: string | null;
  handled_at?: string | null;
  created_at: string;
  updated_at?: string | null;
  // Admin-side user fields
  user_id?: number;
  user_full_name?: string;
  user_email?: string;
  user_phone?: string | null;
  user_avatar_url?: string | null;
  user_role_code?: string;
  user_role_name?: string;
}

export interface CreateSupportRequestPayload {
  category: SupportRequestCategory;
  subject: string;
  description: string;
  requested_email?: string;
}

export interface AdminSupportSummaryDto {
  total: number;
  pending: number;
  in_progress: number;
  resolved: number;
  rejected: number;
  email_change_pending: number;
}

export interface AdminSupportListResponseDto {
  summary: AdminSupportSummaryDto;
  requests: SupportRequestDto[];
}

export const supportApi = {
  getMyRequests: async (): Promise<ApiResponse<SupportRequestDto[]>> => {
    return apiClient<SupportRequestDto[]>('/support-requests/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  createRequest: async (
    payload: CreateSupportRequestPayload
  ): Promise<ApiResponse<SupportRequestDto>> => {
    return apiClient<SupportRequestDto>('/support-requests/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getAdminRequests: async (params?: {
    search?: string;
    status?: string;
    category?: string;
  }): Promise<ApiResponse<AdminSupportListResponseDto>> => {
    const query = new URLSearchParams();
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.category && params.category !== 'ALL') query.set('category', params.category);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient<AdminSupportListResponseDto>(`/admin/support-requests/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  updateAdminRequest: async (
    requestId: number,
    payload: {
      status?: SupportRequestStatus;
      admin_note?: string;
      apply_email_change?: boolean;
    }
  ): Promise<ApiResponse<SupportRequestDto>> => {
    return apiClient<SupportRequestDto>(`/admin/support-requests/${requestId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },
};
