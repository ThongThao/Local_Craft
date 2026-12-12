import { apiClient, ApiResponse } from './client';
import { BookingDto } from './bookings';

export type PaymentMethodCode = 'VNPAY' | 'MOMO' | 'VIETQR' | 'COD';
export type VnpayBankCode = '' | 'VNPAYQR' | 'VNBANK' | 'INTCARD';

export interface PaymentDto {
  payment_id: number;
  payment_code: string;
  order?: number | null;
  booking?: number | null;
  payment_method: string;
  amount: string;
  currency: string;
  status: string;
  provider_transaction_id?: string | null;
  paid_at?: string | null;
  created_at: string;
}

export interface CreatePaymentPayload {
  order_id?: number;
  order_ids?: number[];
  booking_id?: number;
  payment_method: PaymentMethodCode | string;
}

export interface CreateVnpayUrlPayload {
  order_id?: number;
  order_ids?: number[];
  booking_id?: number;
  bank_code?: VnpayBankCode | string;
  locale?: 'vn' | 'en';
  return_url?: string;
}

export interface CreateVnpayUrlData {
  payment: PaymentDto;
  payment_url: string;
  gateway_mode: 'VNPAY_GATEWAY' | 'DEV_SIMULATOR';
  vnp_txn_ref: string;
  expires_at: string;
  configured: boolean;
}

export interface RefundDto {
  refund_id: number;
  refund_code: string;
  payment?: number;
  payment_code?: string;
  payment_method?: string;
  order_id?: number | null;
  order_code?: string | null;
  booking_id?: number | null;
  booking_code?: string | null;
  requester_name?: string;
  requester_email?: string;
  amount_requested: string;
  amount_approved?: string | null;
  reason: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  transfer_proof_url?: string | null;
  admin_note?: string | null;
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | string;
  requested_at?: string | null;
  processed_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CreateRefundRequestPayload {
  order_id?: number;
  booking_id?: number;
  reason: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
}

export interface AdminReviewRefundPayload {
  status: 'PROCESSING' | 'COMPLETED' | 'REJECTED';
  amount_approved?: number | string;
  admin_note?: string;
  provider_refund_id?: string;
  transfer_proof_url?: string;
}

export interface VnpayReturnData {
  is_success: boolean;
  refund_required?: boolean;
  refund_amount?: string;
  succeeded_amount?: string;
  payment_outcome?: string;
  response_code: string;
  response_message: string;
  bank_code: string;
  card_type: string;
  vnp_transaction_no: string;
  pay_date: string;
  payment: PaymentDto;
  booking?: BookingDto | null;
  order?: {
    order_id: number;
    order_code: string;
    village_name?: string;
    total_amount: string;
    status: string;
    payment_status: string;
    refund_required?: boolean;
  } | null;
  orders?: Array<{
    order_id: number;
    order_code: string;
    village_name?: string;
    total_amount: string;
    status: string;
    payment_status: string;
    refund_required?: boolean;
  }>;
}

export const paymentsApi = {
  createPayment: async (payload: CreatePaymentPayload): Promise<ApiResponse<PaymentDto>> => {
    return apiClient('/payments/create/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  verifyPayment: async (paymentCode: string): Promise<ApiResponse<PaymentDto>> => {
    return apiClient('/payments/verify/', {
      method: 'POST',
      body: JSON.stringify({ payment_code: paymentCode }),
      requiresAuth: true,
    });
  },

  createVnpayUrl: async (
    payload: CreateVnpayUrlPayload
  ): Promise<ApiResponse<CreateVnpayUrlData>> => {
    return apiClient('/payments/vnpay/create-url/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  verifyVnpayReturn: async (queryString: string): Promise<ApiResponse<VnpayReturnData>> => {
    const cleanQuery = queryString.startsWith('?') ? queryString : `?${queryString}`;
    return apiClient(`/payments/vnpay/return/${cleanQuery}`, {
      method: 'GET',
      requiresAuth: false,
    });
  },

  simulateVnpaySign: async (
    paymentCode: string,
    responseCode: string = '00',
    bankCode: string = 'NCB'
  ): Promise<ApiResponse<{ params: Record<string, string> }>> => {
    return apiClient('/payments/vnpay/simulate-sign/', {
      method: 'POST',
      body: JSON.stringify({
        payment_code: paymentCode,
        response_code: responseCode,
        bank_code: bankCode,
      }),
      requiresAuth: false,
    });
  },

  getRefunds: async (statusFilter?: string): Promise<ApiResponse<RefundDto[]>> => {
    const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    return apiClient(`/payments/refunds/${qs}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  createRefundRequest: async (payload: CreateRefundRequestPayload): Promise<ApiResponse<RefundDto>> => {
    return apiClient('/payments/refunds/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  reviewRefund: async (
    refundId: number,
    payload: AdminReviewRefundPayload
  ): Promise<ApiResponse<RefundDto>> => {
    return apiClient(`/payments/refunds/${refundId}/review/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },
};
