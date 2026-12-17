import { apiClient, ApiResponse } from './client';

export type AdminReportRange = '7d' | '30d' | '90d' | '12m' | 'all';

export interface AdminReportSummaryDto {
  net_revenue: number;
  order_revenue: number;
  workshop_revenue: number;
  revenue_growth_pct: number;
  total_orders: number;
  total_bookings: number;
  total_users: number;
  new_users_period: number;
  user_growth_pct: number;
  active_buyers_period: number;
  active_villages_with_sales: number;
  total_villages: number;
  refund_rate_pct: number;
  total_refunded_amount: number;
}

export interface AdminReportRevenuePointDto {
  label: string;
  order_revenue: number;
  workshop_revenue: number;
  total_revenue: number;
  orders_count: number;
  bookings_count: number;
}

export interface AdminReportUserPointDto {
  label: string;
  new_tourists: number;
  new_villages: number;
  total_new: number;
}

export interface AdminVillagePerformanceDto {
  village_id: number;
  village_name: string;
  province: string;
  status: string;
  orders_count: number;
  bookings_count: number;
  order_revenue: number;
  workshop_revenue: number;
  net_revenue: number;
  vnpay_revenue: number;
  cod_revenue: number;
  avg_rating: number;
  reviews_count: number;
}

export interface AdminReportsAnalyticsDto {
  range: AdminReportRange;
  updated_at: string;
  summary: AdminReportSummaryDto;
  revenue_breakdown: {
    gross_total_revenue: number;
    total_refunded_amount: number;
    pending_refund_amount: number;
    net_order_revenue: number;
    net_workshop_revenue: number;
    vnpay_net_revenue: number;
    cod_net_revenue: number;
    series: AdminReportRevenuePointDto[];
  };
  user_growth: {
    total_users: number;
    total_tourists: number;
    total_villages_role: number;
    new_users_period: number;
    active_buyers_period: number;
    series: AdminReportUserPointDto[];
  };
  village_performance: AdminVillagePerformanceDto[];
}

export type SettlementStatus = 'REQUESTED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';

export interface VillageSettlementDto {
  settlement_id: number;
  settlement_code: string;
  village_id: number;
  village_name: string;
  village_province: string;
  period_label: string;
  period_start: string | null;
  period_end: string | null;
  gross_revenue: number;
  cod_revenue: number;
  total_settlement_base: number;
  platform_fee_rate: number;
  platform_fee_amount: number;
  payout_amount: number;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  transfer_proof_url: string;
  note: string;
  admin_note: string;
  status: SettlementStatus;
  requested_by_name: string;
  settled_by_name: string;
  settled_at: string | null;
  created_at: string | null;
}

export interface AdminSettlementListDto {
  summary: {
    total_settlements: number;
    requested_count: number;
    processing_count: number;
    completed_count: number;
    rejected_count: number;
    pending_payout_total: number;
    total_settled_payout: number;
    total_platform_fee_collected: number;
  };
  settlements: VillageSettlementDto[];
}

export interface VillageSettlementBalanceDto {
  completed_order_vnpay_revenue: number;
  completed_orders_count: number;
  completed_order_cod_revenue: number;
  completed_cod_orders_count: number;
  completed_workshop_revenue: number;
  completed_bookings_count: number;
  eligible_vnpay_revenue: number;
  eligible_total_revenue: number;
  pending_completion_order_revenue: number;
  pending_completion_workshop_revenue: number;
  pending_completion_revenue: number;
  cod_revenue: number;
  settled_gross: number;
  settled_payout: number;
  in_progress_gross: number;
  in_progress_payout: number;
  available_vnpay_gross: number;
  available_cod_gross: number;
  available_gross: number;
  platform_fee_rate: number;
  estimated_fee: number;
  available_payout: number;
  cod_fee_debt: number;
}

export interface VillageSettlementOverviewDto {
  village_id: number;
  village_name: string;
  balance: VillageSettlementBalanceDto;
  settlements: VillageSettlementDto[];
}

export const adminReportsApi = {
  getAnalytics(range: AdminReportRange = '30d'): Promise<ApiResponse<AdminReportsAnalyticsDto>> {
    return apiClient<AdminReportsAnalyticsDto>(
      `/admin/reports/analytics/?range=${encodeURIComponent(range)}`,
      { method: 'GET', requiresAuth: true }
    );
  },
};

export const adminSettlementsApi = {
  list(params?: { status?: string; search?: string }): Promise<ApiResponse<AdminSettlementListDto>> {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiClient<AdminSettlementListDto>(`/admin/settlements/${suffix}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  action(
    settlementId: number,
    payload: { action: 'APPROVE' | 'COMPLETE' | 'REJECT'; transfer_proof_url?: string; admin_note?: string }
  ): Promise<ApiResponse<VillageSettlementDto>> {
    return apiClient<VillageSettlementDto>(`/admin/settlements/${settlementId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },
};

export const villageSettlementsApi = {
  getOverview(): Promise<ApiResponse<VillageSettlementOverviewDto>> {
    return apiClient<VillageSettlementOverviewDto>('/villages/settlements/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  createRequest(payload: {
    gross_revenue?: number;
    period_label?: string;
    bank_name: string;
    bank_account_number: string;
    bank_account_holder: string;
    note?: string;
  }): Promise<ApiResponse<VillageSettlementDto>> {
    return apiClient<VillageSettlementDto>('/villages/settlements/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  cancelRequest(settlementId: number): Promise<ApiResponse<VillageSettlementDto>> {
    return apiClient<VillageSettlementDto>(`/villages/settlements/${settlementId}/`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'CANCEL' }),
      requiresAuth: true,
    });
  },
};
