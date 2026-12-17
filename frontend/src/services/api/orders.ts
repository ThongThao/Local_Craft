import { apiClient, ApiResponse } from './client';

export interface CartItemDto {
  cart_item_id: number;
  variant: number;
  product_id?: number;
  product_slug?: string;
  product_name: string;
  product_image?: string | null;
  variant_name: string;
  variant_color?: string | null;
  variant_size?: string | null;
  village_id?: number;
  village_name?: string;
  village_slug?: string;
  village_district?: string | null;
  village_province?: string | null;
  artisan_name?: string;
  sellable_quantity?: number;
  is_available?: boolean;
  price: string;
  quantity: number;
  line_total: string;
  updated_at: string;
}

export interface CartDto {
  cart_id: number;
  items: CartItemDto[];
  total_items: number;
  total_amount: string;
  updated_at: string;
}

export interface OrderItemDto {
  order_item_id: number;
  order?: number;
  variant: number;
  vendor_order_id?: number;
  product_id?: number;
  product_slug?: string;
  product_image?: string | null;
  product_name_snapshot: string;
  variant_name_snapshot: string;
  sku_snapshot: string;
  is_reviewed?: boolean;
  unit_price: string;
  quantity: number;
  line_total: string;
}

export type ShippingMethodCode = 'STANDARD' | 'EXPRESS';
export type OrderPaymentMethod = 'VNPAY' | 'COD';

export interface CancelWithRefundPayload {
  reason?: string;
  bank_name?: string;
  bank_account_number?: string;
  bank_account_holder?: string;
}

export interface RefundPolicyPreviewDto {
  policy_id?: number | null;
  policy_name: string;
  refund_percentage: number;
  estimated_refund_amount: string;
  summary: string;
  tiers?: Array<{
    policy_id?: number | null;
    policy_name: string;
    hours_before_start?: number | null;
    refund_percentage: number;
    fixed_fee?: string;
    description?: string;
  }>;
}

export interface RefundSummaryDto {
  refund_id: number;
  refund_code: string;
  status: string;
  amount_requested: string;
  amount_approved?: string | null;
  reason: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  transfer_proof_url?: string | null;
  admin_note?: string | null;
  requested_at?: string | null;
  processed_at?: string | null;
}

export interface PaymentBriefDto {
  payment_id: number;
  payment_code: string;
  payment_method: string;
  amount: string;
  currency: string;
  status: string;
  provider_transaction_id?: string;
  paid_at?: string;
  created_at: string;
}

export interface RefundBriefDto {
  refund_id: number;
  refund_code: string;
  payment_id: number;
  amount_requested: string;
  amount_approved?: string;
  reason: string;
  admin_note?: string;
  status: string;
  requested_by_email?: string;
  requested_at: string;
  processed_at?: string;
}

export interface VendorOrderDto {
  vendor_order_id: number;
  vendor_order_code: string;
  order: number;
  order_id?: number;
  order_code?: string;
  village: number;
  village_name: string;
  customer_id?: number;
  customer_name?: string;
  customer_email?: string;
  parent_order_status?: string;
  parent_payment_status?: string;
  parent_subtotal?: string;
  parent_shipping_fee?: string;
  parent_discount_amount?: string;
  parent_total_amount?: string;
  order_placed_at?: string;
  subtotal: string;
  shipping_fee: string;
  discount_amount: string;
  total_amount: string;
  status: string;
  payment_method?: string;
  payment_status: string;
  recipient_name: string;
  recipient_phone: string;
  shipping_address: string;
  shipping_note?: string;
  tracking_code?: string;
  shipped_at?: string;
  delivered_at?: string;
  created_at: string;
  updated_at: string;
  items?: OrderItemDto[];
  payments?: PaymentBriefDto[];
  refunds?: RefundBriefDto[];
}

export interface VendorOrdersSummaryDto {
  total_orders: number;
  total_vendor_orders: number;
  total_parent_orders: number;
  total_items_quantity: number;
  pending_orders: number;
  confirmed_orders: number;
  cancel_requested_orders?: number;
  processing_orders: number;
  shipped_orders: number;
  delivered_orders: number;
  completed_orders: number;
  cancelled_orders: number;
  total_subtotal: number;
  total_shipping_fee: number;
  total_discount_amount: number;
  total_order_amount: number;
  total_paid_amount: number;
  total_refunded_amount: number;
  net_realized_revenue: number;
  total_village_revenue: number;
}

export interface OrderDto {
  order_id: number;
  order_code: string;
  village?: number | null;
  village_name?: string;
  village_slug?: string;
  artisan_name?: string;
  subtotal: string;
  shipping_fee: string;
  total_amount: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_email?: string;
  shipping_address: string;
  shipping_note?: string;
  shipping_method?: ShippingMethodCode;
  packaging_note?: string;
  payment_method?: OrderPaymentMethod;
  status: string;
  payment_status: string;
  tracking_code?: string | null;
  placed_at?: string | null;
  expires_at?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  refund?: RefundSummaryDto | null;
  refund_policy_preview?: RefundPolicyPreviewDto | null;
  items: OrderItemDto[];
  created_at: string;
  updated_at?: string;
}

export interface ReviewDto {
  review_id: number;
  user: number;
  user_name: string;
  user_avatar?: string | null;
  product?: number | null;
  booking?: number | null;
  rating: number;
  title?: string | null;
  content?: string | null;
  image_urls?: string[] | null;
  status: string;
  reply_content?: string | null;
  replied_by_name?: string | null;
  replied_at?: string | null;
  is_replied?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface CreateOrderResultDto {
  orders: OrderDto[];
  order_count: number;
  total_amount: string;
}

export interface CreateOrderPayload {
  recipient_name: string;
  recipient_phone: string;
  shipping_address: string;
  shipping_note?: string;
  payment_method?: OrderPaymentMethod;
  vendor_shipping_methods?: Record<string, ShippingMethodCode>;
  variant_id?: number;
  quantity?: number;
  cart_item_ids?: number[];
}

const emitCartUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lc:cart-updated'));
  }
};

export interface VendorOrderQueryParams {
  status?: string;
  payment_status?: string;
  search?: string;
  order_code?: string;
  from_date?: string;
  to_date?: string;
}

export const ordersApi = {
  getCart: async (): Promise<ApiResponse<CartDto>> => {
    return apiClient('/cart/', { requiresAuth: true });
  },

  addToCart: async (payload: { variant_id?: number; product_id?: number; quantity?: number }): Promise<ApiResponse<CartDto>> => {
    const res = await apiClient<CartDto>('/cart/items/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
    emitCartUpdated();
    return res;
  },

  updateCartItem: async (itemId: number, quantity: number): Promise<ApiResponse<CartDto>> => {
    const res = await apiClient<CartDto>(`/cart/items/${itemId}/`, {
      method: 'PUT',
      body: JSON.stringify({ quantity }),
      requiresAuth: true,
    });
    emitCartUpdated();
    return res;
  },

  removeCartItem: async (itemId: number): Promise<ApiResponse<CartDto>> => {
    const res = await apiClient<CartDto>(`/cart/items/${itemId}/`, {
      method: 'DELETE',
      requiresAuth: true,
    });
    emitCartUpdated();
    return res;
  },

  createOrder: async (payload: CreateOrderPayload): Promise<ApiResponse<CreateOrderResultDto>> => {
    const res = await apiClient<CreateOrderResultDto>('/orders/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
    if (!payload.variant_id) {
      emitCartUpdated();
    }
    return res;
  },

  getMyOrders: async (): Promise<ApiResponse<OrderDto[]>> => {
    return apiClient('/orders/', { requiresAuth: true });
  },

  getOrderDetail: async (id: number): Promise<ApiResponse<OrderDto>> => {
    return apiClient(`/orders/${id}/`, { requiresAuth: true });
  },

  cancelOrder: async (
    id: number,
    payload?: CancelWithRefundPayload
  ): Promise<ApiResponse<OrderDto>> => {
    return apiClient(`/orders/${id}/cancel/`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
      requiresAuth: true,
    });
  },

  confirmReceived: async (id: number): Promise<ApiResponse<OrderDto>> => {
    return apiClient(`/orders/${id}/confirm-received/`, {
      method: 'POST',
      requiresAuth: true,
    });
  },

  getVillageOrders: async (params?: { status?: string }): Promise<ApiResponse<OrderDto[]>> => {
    const qs = params?.status ? `?status=${encodeURIComponent(params.status)}` : '';
    return apiClient(`/orders/village/${qs}`, { requiresAuth: true });
  },

  getVendorOrders: async (params?: VendorOrderQueryParams): Promise<ApiResponse<VendorOrderDto[]>> => {
    const searchParams = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') searchParams.append('status', params.status);
    if (params?.payment_status && params.payment_status !== 'ALL') searchParams.append('payment_status', params.payment_status);
    if (params?.search) searchParams.append('search', params.search);
    if (params?.order_code) searchParams.append('order_code', params.order_code);
    if (params?.from_date) searchParams.append('from_date', params.from_date);
    if (params?.to_date) searchParams.append('to_date', params.to_date);

    const qs = searchParams.toString();
    return apiClient(`/vendor-orders/${qs ? `?${qs}` : ''}`, { requiresAuth: true });
  },

  getVendorOrdersSummary: async (): Promise<ApiResponse<VendorOrdersSummaryDto>> => {
    return apiClient('/vendor-orders/summary/', { requiresAuth: true });
  },

  getVendorOrderDetail: async (id: number): Promise<ApiResponse<VendorOrderDto>> => {
    return apiClient(`/vendor-orders/${id}/`, { requiresAuth: true });
  },

  updateVendorOrderStatus: async (
    id: number,
    payload: { status: string; tracking_code?: string; shipping_note?: string; reject_note?: string }
  ): Promise<ApiResponse<VendorOrderDto>> => {
    return apiClient(`/vendor-orders/${id}/status/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  updateOrderStatus: async (id: number, payload: { status: string; tracking_code?: string }): Promise<ApiResponse<OrderDto>> => {
    return apiClient(`/orders/${id}/status/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  getReviews: async (params: {
    product_id?: number;
    workshop_id?: number;
    booking_id?: number;
  }): Promise<ApiResponse<ReviewDto[]>> => {
    const query = new URLSearchParams();
    if (params.product_id) query.set('product_id', String(params.product_id));
    if (params.workshop_id) query.set('workshop_id', String(params.workshop_id));
    if (params.booking_id) query.set('booking_id', String(params.booking_id));
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiClient(`/reviews/${qs}`, {
      method: 'GET',
      requiresAuth: false,
    });
  },

  getMyReviews: async (params?: {
    product_id?: number;
    workshop_id?: number;
    booking_id?: number;
  }): Promise<ApiResponse<ReviewDto[]>> => {
    const query = new URLSearchParams();
    query.set('mine', '1');
    if (params?.product_id) query.set('product_id', String(params.product_id));
    if (params?.workshop_id) query.set('workshop_id', String(params.workshop_id));
    if (params?.booking_id) query.set('booking_id', String(params.booking_id));
    return apiClient(`/reviews/?${query.toString()}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  submitProductReview: async (payload: {
    product: number;
    rating: number;
    title: string;
    content: string;
    image_urls?: string[];
  }): Promise<ApiResponse<any>> => {
    return apiClient('/reviews/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  updateReview: async (
    reviewId: number,
    payload: { rating?: number; title?: string; content?: string; image_urls?: string[] }
  ): Promise<ApiResponse<ReviewDto>> => {
    return apiClient(`/reviews/${reviewId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  deleteReview: async (reviewId: number): Promise<ApiResponse<null>> => {
    return apiClient(`/reviews/${reviewId}/`, {
      method: 'DELETE',
      requiresAuth: true,
    });
  },
};
