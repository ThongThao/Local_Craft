import { apiClient, ApiResponse } from './client';
import { CancelWithRefundPayload, RefundPolicyPreviewDto, RefundSummaryDto } from './orders';

export interface BookingDto {
  booking_id: number;
  booking_code: string;
  session: number;
  workshop_name: string;
  workshop_slug?: string;
  workshop_code?: string;
  workshop_image?: string;
  workshop_description?: string;
  duration_minutes?: number;
  village_name?: string;
  village_province?: string;
  artisan_name: string;
  artisan_bio?: string;
  artisan_experience_years?: number;
  artisan_avatar?: string;
  start_at: string;
  end_at: string;
  session_capacity?: number;
  shift_label?: string;
  session_focus?: string;
  location_address: string;
  station_badge?: string;
  takeaway_summary?: string;
  included_items?: Array<string | { label: string; badge?: string }>;
  booking_policy_note?: string;
  participant_count: number;
  unit_price: string;
  total_amount: string;
  status: string;
  payment_status?: 'PAID' | 'UNPAID' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | string;
  payment_method?: string;
  payment_code?: string;
  payment_paid_at?: string | null;
  provider_transaction_id?: string;
  refund?: RefundSummaryDto | null;
  refund_policy_preview?: RefundPolicyPreviewDto | null;
  has_review?: boolean;
  contact_name?: string;
  contact_phone?: string;
  contact_email?: string;
  special_request?: string;
  expires_at?: string | null;
  cancelled_at?: string;
  created_at: string;
  updated_at?: string;
}

export interface CreateBookingPayload {
  workshop_id?: number;
  session_id?: number;
  participant_count: number;
  contact_name?: string;
  contact_phone?: string;
  contact_email?: string;
  special_request?: string;
}

export interface CreateWorkshopReviewPayload {
  booking: number;
  rating: number;
  title?: string;
  content: string;
  image_urls?: string[];
}

export const bookingsApi = {
  createBooking: async (payload: CreateBookingPayload): Promise<ApiResponse<BookingDto>> => {
    return apiClient('/bookings/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getMyBookings: async (): Promise<ApiResponse<BookingDto[]>> => {
    return apiClient('/bookings/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getBookingDetail: async (id: number): Promise<ApiResponse<BookingDto>> => {
    return apiClient(`/bookings/${id}/`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  cancelBooking: async (
    id: number,
    payload?: CancelWithRefundPayload
  ): Promise<ApiResponse<BookingDto>> => {
    return apiClient(`/bookings/${id}/cancel/`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
      requiresAuth: true,
    });
  },

  submitReview: async (payload: CreateWorkshopReviewPayload): Promise<ApiResponse<any>> => {
    return apiClient('/reviews/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },
};
