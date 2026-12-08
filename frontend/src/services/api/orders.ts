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
  admin_note?: string | null;
  requested_at?: string | null;
  processed_at?: string | null;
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
