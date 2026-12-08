import React, { useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import {
  AdminDashboardDto,
  AdminDashboardRange,
  AdminRecentTransaction,
} from '@/services/api';
import { AdminSectionKey } from './types';

interface AdminDashboardScreenProps {
  adminName?: string;
  data: AdminDashboardDto | null;
  isLoading: boolean;
  error: string | null;
  activeRange: AdminDashboardRange;
  onRangeChange: (range: AdminDashboardRange) => void;
  onRetry: () => void;
  onNavigateSection: (section: AdminSectionKey) => void;
}

type TxQuickFilter = 'ALL' | 'SUCCESS' | 'PENDING' | 'REFUNDED';

const formatNumber = (val?: number | null): string =>
  Math.round(Number(val || 0)).toLocaleString('vi-VN');

const formatVND = (val?: number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

const formatSyncTime = (iso?: string): string => {
  if (!iso) return 'Vừa cập nhật';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Vừa cập nhật';
  const hhmm = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return `Cập nhật lúc ${hhmm} hôm nay`;
};

const getGreetingByTime = (): string => {
  const h = new Date().getHours();
  if (h < 12) return 'Chào buổi sáng';
  if (h < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
};

const getInitials = (name?: string): string => {
  const parts = (name || 'K').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatTxTimeVN = (iso?: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const hhmm = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (isToday) return `${hhmm} • Hôm nay`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();
  if (isYesterday) return `Hôm qua, ${hhmm}`;
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const formatRelativeVN = (iso?: string): string => {
  if (!iso) return 'Vừa xong';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 60_000) return 'Vừa xong';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
};

const buildSmoothLinePath = (pts: Array<{ x: number; y: number }>): string => {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
};

const TX_STATUS_META: Record<
  AdminRecentTransaction['status'],
  { label: string; tone: 'positive' | 'warning' | 'danger' | 'neutral' }
> = {
  SUCCESS: { label: 'Thành công', tone: 'positive' },
  PENDING: { label: 'Đang xử lý', tone: 'warning' },
  FAILED: { label: 'Thất bại', tone: 'danger' },
  REFUNDED: { label: 'Đã hoàn tiền', tone: 'neutral' },
};

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = ({
  adminName = 'Quản trị viên',
  data,
  isLoading,
  error,
  activeRange,
  onRangeChange,
  onRetry,
  onNavigateSection,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedTx, setSelectedTx] = useState<AdminRecentTransaction | null>(null);
  const [txFilter, setTxFilter] = useState<TxQuickFilter>('ALL');

  // Interactive Smooth Area Chart Geometry
  const chartModel = useMemo(() => {
    const series = data?.transaction_series || [];
    const width = 620;
    const height = 224;
    const padLeft = 36;
    const padRight = 18;
    const padTop = 20;
    const padBottom = 30;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const rawMax = series.reduce((m, pt) => Math.max(m, pt.total), 0);
    const niceMax = rawMax <= 4 ? 4 : Math.ceil(rawMax / 4) * 4;
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
      value: Math.round(niceMax * r),
      y: padTop + innerH * (1 - r),
    }));

    const points = series.map((pt, idx) => {
      const x =
        series.length <= 1
          ? padLeft + innerW / 2
          : padLeft + (idx / (series.length - 1)) * innerW;
      const y = padTop + innerH * (1 - pt.total / niceMax);
      return { ...pt, x, y };
    });

    const linePath = buildSmoothLinePath(points);
    const baselineY = padTop + innerH;
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${baselineY.toFixed(
            1
          )} L ${points[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : '';

    const rangeTotalTx = series.reduce((sum, pt) => sum + pt.total, 0);
    const rangeOrders = series.reduce((sum, pt) => sum + pt.orders, 0);
    const rangeBookings = series.reduce((sum, pt) => sum + pt.bookings, 0);
    const rangeRevenue = series.reduce((sum, pt) => sum + pt.revenue, 0);

    return {
      width,
      height,
      padLeft,
      padRight,
      baselineY,
      yTicks,
      points,
      linePath,
      areaPath,
      rangeTotalTx,
      rangeOrders,
      rangeBookings,
      rangeRevenue,
    };
  }, [data?.transaction_series]);

  // Dynamic SVG Donut Chart Geometry
  const donutSegments = useMemo(() => {
    const roles = data?.role_distribution || [];
    const radius = 66;
    const circumference = 2 * Math.PI * radius;
    const total = roles.reduce((s, r) => s + r.count, 0);
    if (total === 0) return { radius, circumference, segments: [] };

    let offset = 0;
    const segments = roles
      .filter((r) => r.count > 0)
      .map((r) => {
        const len = (r.count / total) * circumference;
        const seg = {
          ...r,
          dashArray: `${len} ${circumference - len}`,
          dashOffset: -offset,
        };
        offset += len;
        return seg;
      });
    return { radius, circumference, segments };
  }, [data?.role_distribution]);

  const allTransactions = data?.recent_transactions || [];
  const filteredTransactions = useMemo(() => {
    if (txFilter === 'ALL') return allTransactions;
    return allTransactions.filter((tx) => tx.status === txFilter);
  }, [allTransactions, txFilter]);

  if (isLoading && !data) {
    return (
      <>
        <div className="adm-skeleton-block" style={{ height: 74 }} />
        <div className="adm-skeleton-block" style={{ height: 156 }} />
        <div className="adm-kpi-grid">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="adm-skeleton-block" style={{ height: 158 }} />
          ))}
        </div>
        <div className="adm-charts-grid">
          <div className="adm-skeleton-block" style={{ height: 360 }} />
          <div className="adm-skeleton-block" style={{ height: 360 }} />
        </div>
      </>
    );
  }

  if (error && !data) {
    return (
      <div className="adm-panel">
        <div className="adm-empty-box">
          <strong style={{ color: '#984628', fontSize: 15 }}>Không thể tải dữ liệu bảng điều khiển</strong>
          <span>{error}</span>
          <button type="button" className="adm-act-btn primary" onClick={onRetry}>
            Thử tải lại
          </button>
        </div>
      </div>
    );
  }

  const kpis = data?.kpis;
  const contentStats = data?.content_stats;
  const activities = data?.recent_activities || [];
  const totalPending = data?.sidebar_badges?.total_pending || 0;
  const hoveredPoint =
    hoveredIdx !== null && chartModel.points[hoveredIdx] ? chartModel.points[hoveredIdx] : null;

  const totalRevNum = Math.max(0, Number(kpis?.total_revenue || 0));
  const orderRevNum = Math.max(0, Number(kpis?.order_revenue || 0));
  const orderSharePct = totalRevNum > 0 ? Math.round((orderRevNum / totalRevNum) * 100) : 50;
  const workshopSharePct = totalRevNum > 0 ? 100 - orderSharePct : 50;

  return (
    <>
      {/* 0. Friendly Welcome Bar + Quick Shortcuts */}
      <div className="adm-welcome-bar">
        <div className="adm-welcome-left">
          <div className="adm-welcome-greeting">
            <span>{getGreetingByTime()},</span> <strong>{adminName}</strong>
          </div>
          <p className="adm-welcome-sub">
            {totalPending > 0 ? (
              <>
                Hiện có <strong>{totalPending} mục đang chờ bạn kiểm duyệt</strong> trên nền tảng LocalCraft.
              </>
            ) : (
              <>Mọi hoạt động trên hệ thống đang vận hành ổn định, không có mục tồn đọng.</>
            )}
          </p>
        </div>

        <div className="adm-welcome-right">
          <div className="adm-sync-pill">
            <span className="adm-live-dot" />
            <span>{formatSyncTime(data?.updated_at)}</span>
          </div>

          <div className="adm-quick-pills">
            <button
              type="button"
              className="adm-quick-chip"
              onClick={() => onNavigateSection('villages')}
            >
              <span>Duyệt làng nghề</span>
              {(data?.sidebar_badges?.villages || 0) > 0 && (
                <span className="adm-quick-count">{data?.sidebar_badges?.villages}</span>
              )}
            </button>
            <button
              type="button"
              className="adm-quick-chip"
              onClick={() => onNavigateSection('transactions')}
            >
              <span>Xử lý hoàn tiền</span>
              {(data?.sidebar_badges?.transactions || 0) > 0 && (
                <span className="adm-quick-count">{data?.sidebar_badges?.transactions}</span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 1. Full-Width Warm & Friendly Total Revenue Hero Card */}
      <section className="adm-rev-hero" aria-label="Tổng doanh thu hệ thống">
        <div className="adm-rev-hero-top">
          <div className="adm-rev-hero-left">
            <div className="adm-rev-hero-eyebrow">
              <span className="adm-rev-hero-icon-badge">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              </span>
              <span className="adm-rev-hero-label">Tổng doanh thu toàn hệ thống</span>
              <span
                className={`adm-rev-growth-pill ${
                  (kpis?.revenue_growth_pct || 0) < 0 ? 'down' : ''
                }`}
              >
                {(kpis?.revenue_growth_pct || 0) >= 0 ? '↗ +' : '↘ '}
                {kpis?.revenue_growth_pct ?? 0}% trong 30 ngày
              </span>
            </div>

            <div className="adm-rev-hero-amount">{formatVND(kpis?.total_revenue)}</div>
            <p className="adm-rev-hero-caption">
              Ghi nhận tự động từ các đơn hàng sản phẩm thủ công đã thanh toán &amp; lượt đặt workshop đã xác nhận.
            </p>
          </div>

          <div className="adm-rev-hero-metrics">
            <div className="adm-rev-sub-tile highlight">
              <span className="adm-rev-sub-label">Doanh thu 30 ngày gần nhất</span>
              <span className="adm-rev-sub-val">{formatVND(kpis?.monthly_revenue)}</span>
            </div>
            <div className="adm-rev-sub-tile">
              <span className="adm-rev-sub-label">
                <span className="adm-rev-dot forest" /> Đơn hàng thủ công ({orderSharePct}%)
              </span>
              <span className="adm-rev-sub-val">{formatVND(kpis?.order_revenue)}</span>
            </div>
            <div className="adm-rev-sub-tile">
              <span className="adm-rev-sub-label">
                <span className="adm-rev-dot clay" /> Trải nghiệm Workshop ({workshopSharePct}%)
              </span>
              <span className="adm-rev-sub-val">{formatVND(kpis?.workshop_revenue)}</span>
            </div>
          </div>
        </div>

        {/* Visual Revenue Composition Bar */}
        <div className="adm-rev-bar-wrap">
          <div className="adm-rev-bar-track" aria-hidden="true">
            <div className="adm-rev-bar-seg forest" style={{ width: `${orderSharePct}%` }} />
            <div className="adm-rev-bar-seg clay" style={{ width: `${workshopSharePct}%` }} />
          </div>
          <div className="adm-rev-bar-foot">
            <span>Tỷ trọng doanh thu: Sản phẩm thủ công {orderSharePct}% · Workshop {workshopSharePct}%</span>
            <button
              type="button"
              className="adm-rev-link"
              onClick={() => onNavigateSection('transactions')}
            >
              Xem báo cáo giao dịch →
            </button>
          </div>
        </div>
      </section>

      {/* 2. 5 Friendly Clickable KPI Cards */}
      <section className="adm-kpi-grid" aria-label="Chỉ số tổng quan">
        {/* Card 1: Total Accounts */}
        <button
          type="button"
          className="adm-kpi-card"
          onClick={() => onNavigateSection('accounts')}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng tài khoản</span>
            <div className="adm-kpi-icon mint">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{formatNumber(kpis?.total_accounts)}</div>
          <div className="adm-kpi-bottom">
            <span className="adm-kpi-sub">
              Mới trong 30 ngày: <strong>+{formatNumber(kpis?.new_accounts_month)}</strong>
            </span>
            <span
              className={`adm-badge-pill ${
                (kpis?.account_growth_pct || 0) >= 0 ? 'positive' : 'warning'
              }`}
            >
              {(kpis?.account_growth_pct || 0) >= 0 ? '↗ +' : '↘ '}
              {kpis?.account_growth_pct ?? 0}%
            </span>
          </div>
        </button>

        {/* Card 2: Villages */}
        <button
          type="button"
          className="adm-kpi-card"
          onClick={() => onNavigateSection('villages')}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng làng nghề</span>
            <div className="adm-kpi-icon sage">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 21h18" />
                <path d="M5 21V8l7-5 7 5v13" />
                <path d="M9 21v-6h6v6" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{formatNumber(kpis?.total_villages)}</div>
          <div className="adm-kpi-bottom">
            <span className="adm-kpi-sub">Đang hoạt động trên nền tảng</span>
            <span
              className={`adm-badge-pill ${
                (kpis?.pending_villages || 0) > 0 ? 'warning' : 'positive'
              }`}
            >
              {(kpis?.pending_villages || 0) > 0 && <span className="adm-dot-clay" />}
              {(kpis?.pending_villages || 0) > 0
                ? `${kpis?.pending_villages} chờ phê duyệt`
                : '✓ Không có đơn chờ'}
            </span>
          </div>
        </button>

        {/* Card 3: Products */}
        <button
          type="button"
          className="adm-kpi-card"
          onClick={() => onNavigateSection('products')}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng sản phẩm</span>
            <div className="adm-kpi-icon mint">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                <line x1="12" y1="22.08" x2="12" y2="12" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{formatNumber(kpis?.approved_products)}</div>
          <div className="adm-kpi-bottom">
            <span className="adm-kpi-sub">Tác phẩm đang hiển thị</span>
            <span
              className={`adm-badge-pill ${
                (contentStats?.products_pending || 0) > 0 ? 'warning' : 'positive'
              }`}
            >
              {(contentStats?.products_pending || 0) > 0 && <span className="adm-dot-clay" />}
              {(contentStats?.products_pending || 0) > 0
                ? `${contentStats?.products_pending} chờ kiểm duyệt`
                : '✓ Đã kiểm duyệt'}
            </span>
          </div>
        </button>

        {/* Card 4: Workshops */}
        <button
          type="button"
          className="adm-kpi-card"
          onClick={() => onNavigateSection('workshops')}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng workshop</span>
            <div className="adm-kpi-icon clay">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{formatNumber(kpis?.approved_workshops)}</div>
          <div className="adm-kpi-bottom">
            <span className="adm-kpi-sub">Trải nghiệm đang mở đặt</span>
            <span
              className={`adm-badge-pill ${
                (contentStats?.workshops_pending || 0) > 0 ? 'warning' : 'positive'
              }`}
            >
              {(contentStats?.workshops_pending || 0) > 0 && <span className="adm-dot-clay" />}
              {(contentStats?.workshops_pending || 0) > 0
                ? `${contentStats?.workshops_pending} chờ kiểm duyệt`
                : '✓ Đã kiểm duyệt'}
            </span>
          </div>
        </button>

        {/* Card 5: Total Transactions */}
        <button
          type="button"
          className="adm-kpi-card"
          onClick={() => onNavigateSection('transactions')}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng giao dịch</span>
            <div className="adm-kpi-icon sage">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <line x1="2" y1="10" x2="22" y2="10" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{formatNumber(kpis?.total_transactions)}</div>
          <div className="adm-kpi-bottom">
            <span className="adm-kpi-sub">
              <strong>{formatNumber(kpis?.monthly_successful_transactions)}</strong> thành công / 30 ngày
            </span>
            <span
              className={`adm-badge-pill ${
                (kpis?.transaction_growth_pct || 0) >= 0 ? 'positive' : 'warning'
              }`}
            >
              {(kpis?.transaction_growth_pct || 0) >= 0 ? '↗ +' : '↘ '}
              {kpis?.transaction_growth_pct ?? 0}%
            </span>
          </div>
        </button>
      </section>

      {/* 3. Analytics Charts Row */}
      <section className="adm-charts-grid">
        {/* Left: Smooth Interactive Area Chart */}
        <div className="adm-panel">
          <div className="adm-panel-body">
            <div className="adm-panel-header">
              <div>
                <h2 className="adm-panel-title">Hoạt động giao dịch</h2>
                <p className="adm-panel-subtitle">
                  Biểu đồ lưu lượng đơn hàng sản phẩm và đặt chỗ workshop theo thời gian
                </p>
              </div>

              <div className="adm-segmented" role="tablist" aria-label="Khoảng thời gian biểu đồ">
                {(
                  [
                    { key: '7d', label: '7 ngày' },
                    { key: '30d', label: '30 ngày' },
                    { key: '12m', label: '12 tháng' },
                  ] as Array<{ key: AdminDashboardRange; label: string }>
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={activeRange === item.key}
                    className={`adm-seg-btn ${activeRange === item.key ? 'active' : ''}`}
                    onClick={() => onRangeChange(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Friendly Period Summary Strip */}
            <div className="adm-chart-summary-strip">
              <div className="adm-chart-sum-chip">
                <span>Tổng trong kỳ:</span>
                <strong>{formatNumber(chartModel.rangeTotalTx)} giao dịch</strong>
              </div>
              <div className="adm-chart-sum-chip">
                <span className="adm-rev-dot forest" />
                <span>Đơn hàng:</span>
                <strong>{formatNumber(chartModel.rangeOrders)}</strong>
              </div>
              <div className="adm-chart-sum-chip">
                <span className="adm-rev-dot clay" />
                <span>Workshop:</span>
                <strong>{formatNumber(chartModel.rangeBookings)}</strong>
              </div>
              <div className="adm-chart-sum-chip">
                <span>Doanh thu kỳ:</span>
                <strong style={{ color: '#984628' }}>{formatVND(chartModel.rangeRevenue)}</strong>
              </div>
            </div>

            <div className="adm-chart-wrap">
              {hoveredPoint && (
                <div className="adm-chart-tooltip">
                  <span className="adm-chart-tooltip-title">Mốc {hoveredPoint.label}</span>
                  <span>
                    Tổng: <strong>{hoveredPoint.total}</strong> ({hoveredPoint.orders} đơn ·{' '}
                    {hoveredPoint.bookings} workshop)
                  </span>
                  <span>Doanh thu: {formatVND(hoveredPoint.revenue)}</span>
                </div>
              )}

              <svg
                className="adm-chart-svg"
                viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="admAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#173D35" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#173D35" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {chartModel.yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={chartModel.padLeft}
                      y1={tick.y}
                      x2={chartModel.width - chartModel.padRight}
                      y2={tick.y}
                      stroke="#EAE3D6"
                      strokeDasharray={idx === 0 ? undefined : '4 4'}
                      strokeWidth="1"
                    />
                    <text
                      x={chartModel.padLeft - 8}
                      y={tick.y + 3.5}
                      textAnchor="end"
                      fill="#7A827F"
                      fontSize="10.5"
                      fontFamily="Manrope, sans-serif"
                    >
                      {tick.value}
                    </text>
                  </g>
                ))}

                {chartModel.areaPath && (
                  <path d={chartModel.areaPath} fill="url(#admAreaGrad)" />
                )}
                {chartModel.linePath && (
                  <path
                    d={chartModel.linePath}
                    fill="none"
                    stroke="#173D35"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {chartModel.points.map((pt, idx) => {
                  const active = hoveredIdx === idx;
                  return (
                    <g
                      key={pt.label}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      {active && (
                        <line
                          x1={pt.x}
                          y1={pt.y}
                          x2={pt.x}
                          y2={chartModel.baselineY}
                          stroke="#984628"
                          strokeWidth="1.2"
                          strokeDasharray="3 3"
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={active ? 6 : 4.2}
                        fill={active ? '#984628' : '#FFFFFF'}
                        stroke={active ? '#FFFFFF' : '#173D35'}
                        strokeWidth="2.2"
                      />
                      <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                      <text
                        x={pt.x}
                        y={chartModel.height - 8}
                        textAnchor="middle"
                        fill={active ? '#002720' : '#7A827F'}
                        fontWeight={active ? '700' : '500'}
                        fontSize="10.5"
                        fontFamily="Manrope, sans-serif"
                      >
                        {pt.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* Right: Role Distribution Donut Chart */}
        <div className="adm-panel">
          <div className="adm-panel-body">
            <div>
              <h2 className="adm-panel-title">Phân bố tài khoản</h2>
              <p className="adm-panel-subtitle">Tỷ lệ thành viên theo vai trò hệ thống</p>
            </div>

            <div className="adm-donut-stage">
              <div className="adm-donut-box">
                <svg width="176" height="176" viewBox="0 0 176 176">
                  <circle
                    cx="88"
                    cy="88"
                    r={donutSegments.radius}
                    fill="none"
                    stroke="#F2EDE3"
                    strokeWidth="22"
                  />
                  {donutSegments.segments.map((seg) => (
                    <circle
                      key={seg.code}
                      cx="88"
                      cy="88"
                      r={donutSegments.radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="22"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      transform="rotate(-90 88 88)"
                    />
                  ))}
                </svg>

                <div className="adm-donut-center">
                  <span className="adm-donut-total">{formatNumber(kpis?.total_accounts)}</span>
                  <span className="adm-donut-label">Thành viên</span>
                </div>
              </div>
            </div>

            <div className="adm-role-legend">
              {(data?.role_distribution || []).map((slice) => (
                <div key={slice.code} className="adm-role-card-row">
                  <div className="adm-role-row">
                    <div className="adm-role-left">
                      <span className="adm-role-swatch" style={{ background: slice.color }} />
                      <span>{slice.label}</span>
                    </div>
                    <span className="adm-role-val">
                      <strong>{formatNumber(slice.count)}</strong> ({slice.percentage}%)
                    </span>
                  </div>
                  <div className="adm-role-bar-bg">
                    <div
                      className="adm-role-bar-fill"
                      style={{ width: `${Math.min(100, slice.percentage)}%`, background: slice.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Platform Content Stats Strip (6 Cards) */}
      <section aria-label="Thống kê nội dung nền tảng">
        <div className="adm-section-head">
          <div>
            <h2 className="adm-panel-title">Thống kê nội dung nền tảng</h2>
            <p className="adm-panel-subtitle">Nhấn vào từng thẻ để đi nhanh tới màn hình kiểm duyệt tương ứng</p>
          </div>
        </div>

        <div className="adm-content-grid">
          <button
            type="button"
            className="adm-stat-tile"
            onClick={() => onNavigateSection('villages')}
          >
            <div className="adm-stat-tile-top">
              <span className="adm-stat-tile-icon forest">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 21h18M5 21V8l7-5 7 5v13" />
                </svg>
              </span>
              <span className="adm-stat-tile-arrow">→</span>
            </div>
            <div className="adm-stat-tile-num">{formatNumber(contentStats?.villages_approved)}</div>
            <div className="adm-stat-tile-label">Làng nghề đã được duyệt</div>
          </button>

          <button
            type="button"
            className={`adm-stat-tile ${(contentStats?.villages_pending || 0) > 0 ? 'has-alert' : ''}`}
            onClick={() => onNavigateSection('villages')}
          >
            <div className="adm-stat-tile-top">
              <span className="adm-stat-tile-icon clay">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              </span>
              <span className="adm-stat-tile-arrow">→</span>
            </div>
            <div className="adm-stat-tile-num clay">{formatNumber(contentStats?.villages_pending)}</div>
            <div className="adm-stat-tile-label">Làng nghề chờ duyệt</div>
          </button>

          <button
            type="button"
            className="adm-stat-tile"
            onClick={() => onNavigateSection('products')}
          >
            <div className="adm-stat-tile-top">
              <span className="adm-stat-tile-icon forest">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                </svg>
              </span>
              <span className="adm-stat-tile-arrow">→</span>
            </div>
            <div className="adm-stat-tile-num">{formatNumber(contentStats?.products_visible)}</div>
            <div className="adm-stat-tile-label">Sản phẩm đang hiển thị</div>
          </button>

          <button
            type="button"
            className={`adm-stat-tile ${(contentStats?.products_pending || 0) > 0 ? 'has-alert' : ''}`}
            onClick={() => onNavigateSection('products')}
          >
            <div className="adm-stat-tile-top">
              <span className="adm-stat-tile-icon clay">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <span className="adm-stat-tile-arrow">→</span>
            </div>
            <div className="adm-stat-tile-num clay">{formatNumber(contentStats?.products_pending)}</div>
            <div className="adm-stat-tile-label">Sản phẩm chờ kiểm duyệt</div>
          </button>

          <button
            type="button"
            className="adm-stat-tile"
            onClick={() => onNavigateSection('workshops')}
          >
            <div className="adm-stat-tile-top">
              <span className="adm-stat-tile-icon forest">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </span>
              <span className="adm-stat-tile-arrow">→</span>
            </div>
            <div className="adm-stat-tile-num">{formatNumber(contentStats?.workshops_active)}</div>
            <div className="adm-stat-tile-label">Workshop đang hoạt động</div>
          </button>

          <button
            type="button"
            className={`adm-stat-tile ${(contentStats?.workshops_pending || 0) > 0 ? 'has-alert' : ''}`}
            onClick={() => onNavigateSection('workshops')}
          >
            <div className="adm-stat-tile-top">
              <span className="adm-stat-tile-icon clay">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <span className="adm-stat-tile-arrow">→</span>
            </div>
            <div className="adm-stat-tile-num clay">{formatNumber(contentStats?.workshops_pending)}</div>
            <div className="adm-stat-tile-label">Workshop chờ kiểm duyệt</div>
          </button>
        </div>
      </section>

      {/* 5. Operations Row: Recent Transactions Table + Admin Moderation Feed */}
      <section className="adm-ops-grid">
        {/* Left: Recent Transactions */}
        <div className="adm-panel">
          <div className="adm-panel-header bordered">
            <div>
              <h2 className="adm-panel-title">Giao dịch gần đây</h2>
              <p className="adm-panel-subtitle">
                Theo dõi thanh toán workshop và đơn hàng thủ công mỹ nghệ mới nhất
              </p>
            </div>
            <button
              type="button"
              className="adm-link-btn"
              onClick={() => onNavigateSection('transactions')}
            >
              <span>Xem tất cả</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </button>
          </div>

          {/* Quick Transaction Status Filter */}
          {allTransactions.length > 0 && (
            <div className="adm-tx-filter-bar">
              {(
                [
                  { key: 'ALL', label: `Tất cả (${allTransactions.length})` },
                  {
                    key: 'SUCCESS',
                    label: `Thành công (${allTransactions.filter((t) => t.status === 'SUCCESS').length})`,
                  },
                  {
                    key: 'PENDING',
                    label: `Đang xử lý (${allTransactions.filter((t) => t.status === 'PENDING').length})`,
                  },
                  {
                    key: 'REFUNDED',
                    label: `Hoàn tiền (${allTransactions.filter((t) => t.status === 'REFUNDED').length})`,
                  },
                ] as Array<{ key: TxQuickFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`adm-mini-pill ${txFilter === tab.key ? 'active' : ''}`}
                  onClick={() => setTxFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {filteredTransactions.length === 0 ? (
            <div className="adm-empty-box">
              {allTransactions.length === 0
                ? 'Chưa có giao dịch nào được ghi nhận trên hệ thống.'
                : 'Không có giao dịch nào thuộc trạng thái đang chọn.'}
            </div>
          ) : (
            <div className="adm-table-scroll">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Người thực hiện</th>
                    <th>Loại</th>
                    <th>Giá trị</th>
                    <th>Trạng thái</th>
                    <th>Thời gian</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.map((tx) => {
                    const st = TX_STATUS_META[tx.status] || TX_STATUS_META.PENDING;
                    return (
                      <tr key={tx.id}>
                        <td>
                          <div className="adm-tx-user-cell">
                            <span className="adm-tx-avatar">{getInitials(tx.actor_name)}</span>
                            <div className="adm-tx-user-text">
                              <span className="adm-tx-actor">{tx.actor_name}</span>
                              <span className="adm-tx-sub">{tx.target_title}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span
                            className={`adm-type-tag ${
                              tx.transaction_type === 'WORKSHOP' ? 'workshop' : 'order'
                            }`}
                          >
                            {tx.transaction_type === 'WORKSHOP' ? 'Workshop' : 'Sản phẩm'}
                          </span>
                        </td>
                        <td>
                          <div className="adm-tx-amount-cell">
                            <span className="adm-tx-amount">{formatVND(tx.amount)}</span>
                            <span className="adm-tx-method">{tx.payment_method}</span>
                          </div>
                        </td>
                        <td>
                          <span className={`adm-badge-pill ${st.tone}`}>{st.label}</span>
                        </td>
                        <td className="adm-tx-time">{formatTxTimeVN(tx.created_at)}</td>
                        <td>
                          <button
                            type="button"
                            className="adm-table-action"
                            onClick={() => setSelectedTx(tx)}
                          >
                            Chi tiết
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Recent Admin Activities */}
        <div className="adm-panel">
          <div className="adm-panel-header bordered">
            <div>
              <h2 className="adm-panel-title">Hoạt động quản trị gần đây</h2>
              <p className="adm-panel-subtitle">Các mục cần Admin kiểm duyệt và xử lý</p>
            </div>
            {activities.length > 0 && (
              <span className="adm-badge-pill warning">{activities.length} chờ xử lý</span>
            )}
          </div>

          {activities.length === 0 ? (
            <div className="adm-empty-box adm-empty-friendly">
              <div className="adm-empty-check-circle">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <strong style={{ color: '#002720', fontSize: 14.5 }}>
                Tuyệt vời! Không còn mục nào chờ duyệt
              </strong>
              <span>
                Tất cả hồ sơ làng nghề, sản phẩm, workshop và yêu cầu hoàn tiền đều đã được xử lý gọn gàng.
              </span>
              <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="adm-act-btn outline"
                  onClick={() => onNavigateSection('villages')}
                >
                  Xem Làng nghề
                </button>
                <button
                  type="button"
                  className="adm-act-btn outline"
                  onClick={() => onNavigateSection('transactions')}
                >
                  Xem Giao dịch
                </button>
              </div>
            </div>
          ) : (
            <div className="adm-activity-list">
              {activities.map((act) => {
                const iconTone =
                  act.kind === 'REFUND_PENDING'
                    ? 'danger'
                    : act.kind === 'VILLAGE_PENDING'
                      ? 'sage'
                      : act.kind === 'PRODUCT_PENDING'
                        ? 'mint'
                        : 'clay';
                return (
                  <div key={act.id} className="adm-activity-item">
                    <div className={`adm-activity-icon ${iconTone}`}>
                      {act.kind === 'REFUND_PENDING' ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="12" y1="8" x2="12" y2="12" />
                          <line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                      ) : act.kind === 'VILLAGE_PENDING' ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M3 21h18M5 21V8l7-5 7 5v13" />
                        </svg>
                      ) : act.kind === 'PRODUCT_PENDING' ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                        </svg>
                      ) : act.kind === 'SUPPORT_PENDING' ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                      ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                        </svg>
                      )}
                    </div>

                    <div className="adm-activity-body">
                      <div className="adm-activity-text">
                        <strong>{act.title_prefix}</strong> {act.subject}
                      </div>
                      <span className="adm-activity-time">{formatRelativeVN(act.created_at)}</span>
                    </div>

                    <button
                      type="button"
                      className={`adm-act-btn ${act.action_variant}`}
                      onClick={() => onNavigateSection(act.target_section as AdminSectionKey)}
                    >
                      {act.action_label}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Transaction Detail Modal */}
      <Modal
        isOpen={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={`Chi tiết giao dịch #${selectedTx?.code || ''}`}
        maxWidth="540px"
      >
        {selectedTx && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="adm-detail-grid">
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Mã tham chiếu</div>
                <div className="adm-detail-val">#{selectedTx.code}</div>
              </div>
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Loại giao dịch</div>
                <div className="adm-detail-val">{selectedTx.transaction_type_label}</div>
              </div>
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Khách hàng</div>
                <div className="adm-detail-val">{selectedTx.actor_name}</div>
              </div>
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Email</div>
                <div className="adm-detail-val">{selectedTx.actor_email || '—'}</div>
              </div>
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Giá trị giao dịch</div>
                <div className="adm-detail-val" style={{ color: '#984628' }}>
                  {formatVND(selectedTx.amount)}
                </div>
              </div>
              <div className="adm-detail-cell">
                <div className="adm-detail-key">Phương thức &amp; Trạng thái</div>
                <div className="adm-detail-val">
                  {selectedTx.payment_method} ·{' '}
                  {(TX_STATUS_META[selectedTx.status] || TX_STATUS_META.PENDING).label}
                </div>
              </div>
            </div>

            <div className="adm-detail-cell">
              <div className="adm-detail-key">Nội dung / Đối tượng</div>
              <div className="adm-detail-val">{selectedTx.target_title}</div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="adm-act-btn outline"
                onClick={() => setSelectedTx(null)}
              >
                Đóng
              </button>
              <button
                type="button"
                className="adm-act-btn primary"
                onClick={() => {
                  setSelectedTx(null);
                  onNavigateSection('transactions');
                }}
              >
                Mở Quản lý giao dịch
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};

export default AdminDashboardScreen;
