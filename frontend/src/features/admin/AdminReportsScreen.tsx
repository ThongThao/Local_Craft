import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminReportRange,
  AdminReportsAnalyticsDto,
  adminReportsApi,
} from '@/services/api/adminReports';
import '@/styles/admin/admin-reports.css';

interface AdminReportsScreenProps {
  onShowToast?: (msg: string) => void;
}

const RANGE_OPTIONS: Array<{ key: AdminReportRange; label: string }> = [
  { key: '7d', label: '7 ngày' },
  { key: '30d', label: '30 ngày' },
  { key: '90d', label: '90 ngày' },
  { key: '12m', label: '12 tháng' },
  { key: 'all', label: 'Toàn bộ' },
];

const formatVND = (val?: number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

const formatShortVND = (val: number): string => {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(Math.round(val));
};

export const AdminReportsScreen: React.FC<AdminReportsScreenProps> = () => {
  const [range, setRange] = useState<AdminReportRange>('30d');
  const [analytics, setAnalytics] = useState<AdminReportsAnalyticsDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [villageSearch, setVillageSearch] = useState<string>('');
  const [villageSort, setVillageSort] = useState<'revenue' | 'orders' | 'rating'>('revenue');

  const loadAnalytics = useCallback(async (nextRange: AdminReportRange) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await adminReportsApi.getAnalytics(nextRange);
      if (res.success && res.data) {
        setAnalytics(res.data);
      } else {
        setError(res.message || 'Không thể tải dữ liệu báo cáo.');
      }
    } catch (err: any) {
      setError(err?.message || 'Lỗi kết nối máy chủ khi tải báo cáo.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics(range);
  }, [range, loadAnalytics]);

  const filteredVillages = useMemo(() => {
    const list = analytics?.village_performance || [];
    const q = villageSearch.trim().toLowerCase();
    const matched = q
      ? list.filter(
          (v) =>
            v.village_name.toLowerCase().includes(q) ||
            v.province.toLowerCase().includes(q)
        )
      : list;
    return [...matched].sort((a, b) => {
      if (villageSort === 'orders') {
        return b.orders_count + b.bookings_count - (a.orders_count + a.bookings_count);
      }
      if (villageSort === 'rating') {
        return b.avg_rating - a.avg_rating || b.reviews_count - a.reviews_count;
      }
      return b.net_revenue - a.net_revenue;
    });
  }, [analytics, villageSearch, villageSort]);

  const summary = analytics?.summary;
  const rev = analytics?.revenue_breakdown;
  const ug = analytics?.user_growth;
  const revSeries = rev?.series || [];
  const userSeries = ug?.series || [];
  const maxRev = Math.max(1, ...revSeries.map((p) => p.total_revenue));
  const maxUsers = Math.max(1, ...userSeries.map((p) => p.total_new));

  return (
    <div className="arp-root">
      {/* Clean Range Filter Bar (Title already rendered by AdminHeader) */}
      <div className="arp-header" style={{ justifyContent: 'flex-end' }}>
        <div className="arp-controls">
          <div className="arp-range-group" role="group" aria-label="Chọn kỳ báo cáo">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`arp-range-btn ${range === opt.key ? 'active' : ''}`}
                onClick={() => setRange(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="arp-card" style={{ borderColor: '#f2b8b5', color: '#991b1b' }}>
          {error}
        </div>
      )}

      {/* 4 Clear, Single-Focus KPI Cards */}
      <div className="arp-kpi-grid">
        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Doanh thu thực (Net)</span>
            {summary && (
              <span
                className={`arp-kpi-badge ${
                  summary.revenue_growth_pct > 0 ? 'up' : summary.revenue_growth_pct < 0 ? 'down' : 'neutral'
                }`}
              >
                {summary.revenue_growth_pct >= 0 ? '+' : ''}
                {summary.revenue_growth_pct}%
              </span>
            )}
          </div>
          <div className="arp-kpi-value">{isLoading ? '—' : formatVND(summary?.net_revenue)}</div>
          <div className="arp-kpi-sub">Đã trừ hoàn tiền hoàn tất và chờ hoàn</div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Tổng giao dịch trong kỳ</span>
            <span className="arp-kpi-badge neutral">Đơn + WS</span>
          </div>
          <div className="arp-kpi-value">
            {isLoading ? '—' : ((summary?.total_orders || 0) + (summary?.total_bookings || 0)).toLocaleString('vi-VN')}
          </div>
          <div className="arp-kpi-sub">
            {summary?.total_orders || 0} đơn hàng · {summary?.total_bookings || 0} lượt đặt workshop
          </div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Người dùng hệ thống</span>
            {summary && (
              <span
                className={`arp-kpi-badge ${
                  summary.user_growth_pct > 0 ? 'up' : summary.user_growth_pct < 0 ? 'down' : 'neutral'
                }`}
              >
                {summary.user_growth_pct >= 0 ? '+' : ''}
                {summary.user_growth_pct}%
              </span>
            )}
          </div>
          <div className="arp-kpi-value">
            {isLoading ? '—' : (summary?.total_users || 0).toLocaleString('vi-VN')}
          </div>
          <div className="arp-kpi-sub">
            +{summary?.new_users_period || 0} đăng ký mới · {summary?.active_buyers_period || 0} khách phát sinh mua
          </div>
        </div>

        <div className="arp-kpi-card">
          <div className="arp-kpi-top">
            <span className="arp-kpi-label">Làng nghề có doanh thu</span>
            <span className="arp-kpi-badge neutral">Hoàn tiền {summary?.refund_rate_pct || 0}%</span>
          </div>
          <div className="arp-kpi-value">
            {isLoading ? '—' : `${summary?.active_villages_with_sales || 0} / ${summary?.total_villages || 0}`}
          </div>
          <div className="arp-kpi-sub">
            Đã hoàn: {formatVND(summary?.total_refunded_amount)}
          </div>
        </div>
      </div>

      {/* SECTION 1: Revenue Analysis (Chart + Clear Structured Breakdown) */}
      <section className="arp-card">
        <div className="arp-card-head">
          <div>
            <h2 className="arp-card-title">1. Phân tích doanh thu</h2>
            <p className="arp-card-sub">Biến động doanh thu thực theo thời gian giữa Sản phẩm thủ công và Workshop</p>
          </div>
          <div className="arp-legend">
            <span className="arp-legend-item">
              <span className="arp-dot" style={{ background: '#002720' }} /> Đơn hàng sản phẩm
            </span>
            <span className="arp-legend-item">
              <span className="arp-dot" style={{ background: '#984628' }} /> Trải nghiệm Workshop
            </span>
          </div>
        </div>

        <div className="arp-split">
          <div className="arp-chart-wrap">
            <svg className="arp-chart-svg" viewBox="0 0 600 225" preserveAspectRatio="xMidYMid meet">
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 185 - ratio * 155;
                return (
                  <g key={ratio}>
                    <line x1="52" y1={y} x2="588" y2={y} stroke="#f0ece4" strokeWidth="1" />
                    <text x="45" y={y + 4} textAnchor="end" fontSize="10.5" fill="#7a827f">
                      {formatShortVND(maxRev * ratio)}
                    </text>
                  </g>
                );
              })}
              {revSeries.map((pt, idx) => {
                const slotW = 536 / Math.max(1, revSeries.length);
                const barW = Math.min(36, Math.max(16, slotW * 0.5));
                const cx = 52 + idx * slotW + slotW / 2;
                const ordH = (pt.order_revenue / maxRev) * 155;
                const wsH = (pt.workshop_revenue / maxRev) * 155;
                const yOrd = 185 - ordH;
                const yWs = yOrd - wsH;
                return (
                  <g key={pt.label}>
                    <title>{`${pt.label}: Tổng ${formatVND(pt.total_revenue)} (Đơn: ${formatVND(pt.order_revenue)} | Workshop: ${formatVND(pt.workshop_revenue)})`}</title>
                    {ordH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={yOrd}
                        width={barW}
                        height={ordH}
                        rx={wsH > 0 ? 0 : 4}
                        fill="#002720"
                      />
                    )}
                    {wsH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={yWs}
                        width={barW}
                        height={wsH}
                        rx={4}
                        fill="#984628"
                      />
                    )}
                    {pt.total_revenue > 0 && (
                      <text x={cx} y={Math.max(14, yWs - 6)} textAnchor="middle" fontSize="10" fontWeight="600" fill="#46504d">
                        {formatShortVND(pt.total_revenue)}
                      </text>
                    )}
                    <text x={cx} y="208" textAnchor="middle" fontSize="11" fill="#5d6663">
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="arp-kv-panel">
            <div className="arp-kv-row">
              <span>Tổng tiền đã thu (Gross)</span>
              <strong>{formatVND(rev?.gross_total_revenue)}</strong>
            </div>
            <div className="arp-kv-row">
              <span>Đã hoàn tiền cho khách</span>
              <strong style={{ color: '#b42318' }}>−{formatVND(rev?.total_refunded_amount)}</strong>
            </div>
            <div className="arp-kv-row">
              <span>Đang chờ hoàn tiền</span>
              <strong>{formatVND(rev?.pending_refund_amount)}</strong>
            </div>
            <div className="arp-kv-divider" />
            <div className="arp-kv-row">
              <span>Doanh thu Đơn hàng</span>
              <strong>{formatVND(rev?.net_order_revenue)}</strong>
            </div>
            <div className="arp-kv-row">
              <span>Doanh thu Workshop</span>
              <strong>{formatVND(rev?.net_workshop_revenue)}</strong>
            </div>
            <div className="arp-kv-divider" />
            <div className="arp-kv-row">
              <span>Qua VNPay (Online)</span>
              <strong>{formatVND(rev?.vnpay_net_revenue)}</strong>
            </div>
            <div className="arp-kv-row">
              <span>Qua COD (Tiền mặt)</span>
              <strong>{formatVND(rev?.cod_net_revenue)}</strong>
            </div>
            <div className="arp-kv-divider" />
            <div className="arp-kv-row highlight">
              <span>Doanh thu thực (Net)</span>
              <span>{formatVND(summary?.net_revenue)}</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: User Growth Analysis */}
      <section className="arp-card">
        <div className="arp-card-head">
          <div>
            <h2 className="arp-card-title">2. Tăng trưởng người dùng</h2>
            <p className="arp-card-sub">Số lượng tài khoản đăng ký mới và tỷ lệ chuyển đổi giao dịch</p>
          </div>
          <div className="arp-legend">
            <span className="arp-legend-item">
              <span className="arp-dot" style={{ background: '#173d35' }} /> Du khách
            </span>
            <span className="arp-legend-item">
              <span className="arp-dot" style={{ background: '#c98a5b' }} /> Làng nghề
            </span>
          </div>
        </div>

        <div className="arp-split">
          <div className="arp-chart-wrap">
            <svg className="arp-chart-svg" viewBox="0 0 600 225" preserveAspectRatio="xMidYMid meet">
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 185 - ratio * 155;
                return (
                  <g key={ratio}>
                    <line x1="40" y1={y} x2="588" y2={y} stroke="#f0ece4" strokeWidth="1" />
                    <text x="34" y={y + 4} textAnchor="end" fontSize="10.5" fill="#7a827f">
                      {Math.round(maxUsers * ratio)}
                    </text>
                  </g>
                );
              })}
              {userSeries.map((pt, idx) => {
                const slotW = 548 / Math.max(1, userSeries.length);
                const barW = Math.min(36, Math.max(16, slotW * 0.5));
                const cx = 40 + idx * slotW + slotW / 2;
                const tH = (pt.new_tourists / maxUsers) * 155;
                const vH = (pt.new_villages / maxUsers) * 155;
                const yT = 185 - tH;
                const yV = yT - vH;
                return (
                  <g key={pt.label}>
                    <title>{`${pt.label}: +${pt.total_new} tài khoản (Du khách: ${pt.new_tourists} | Làng nghề: ${pt.new_villages})`}</title>
                    {tH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={yT}
                        width={barW}
                        height={tH}
                        rx={vH > 0 ? 0 : 4}
                        fill="#173d35"
                      />
                    )}
                    {vH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={yV}
                        width={barW}
                        height={vH}
                        rx={4}
                        fill="#c98a5b"
                      />
                    )}
                    {pt.total_new > 0 && (
                      <text x={cx} y={Math.max(14, yV - 6)} textAnchor="middle" fontSize="10" fontWeight="600" fill="#46504d">
                        +{pt.total_new}
                      </text>
                    )}
                    <text x={cx} y="208" textAnchor="middle" fontSize="11" fill="#5d6663">
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="arp-kv-panel">
            <div className="arp-kv-row">
              <span>Tổng số tài khoản</span>
              <strong>{ug?.total_users || 0}</strong>
            </div>
            <div className="arp-kv-row">
              <span>Tài khoản Du khách</span>
              <strong>{ug?.total_tourists || 0}</strong>
            </div>
            <div className="arp-kv-row">
              <span>Tài khoản Làng nghề</span>
              <strong>{ug?.total_villages_role || 0}</strong>
            </div>
            <div className="arp-kv-divider" />
            <div className="arp-kv-row">
              <span>Đăng ký mới trong kỳ</span>
              <strong>+{ug?.new_users_period || 0}</strong>
            </div>
            <div className="arp-kv-row highlight">
              <span>Khách phát sinh giao dịch</span>
              <span>{ug?.active_buyers_period || 0} người</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: Village Performance Table */}
      <section className="arp-card">
        <div className="arp-toolbar">
          <div>
            <h2 className="arp-card-title">3. Hiệu suất làng nghề</h2>
            <p className="arp-card-sub">Xếp hạng doanh thu thực, sản lượng đơn hàng, workshop và điểm đánh giá</p>
          </div>
          <div className="arp-toolbar-left">
            <input
              type="text"
              className="arp-search"
              placeholder="Tìm tên làng nghề hoặc tỉnh thành..."
              value={villageSearch}
              onChange={(e) => setVillageSearch(e.target.value)}
            />
            <select
              className="arp-select"
              value={villageSort}
              onChange={(e) => setVillageSort(e.target.value as 'revenue' | 'orders' | 'rating')}
            >
              <option value="revenue">Doanh thu cao nhất</option>
              <option value="orders">Nhiều giao dịch nhất</option>
              <option value="rating">Đánh giá cao nhất</option>
            </select>
          </div>
        </div>

        <div className="arp-table-wrap">
          <table className="arp-table">
            <thead>
              <tr>
                <th style={{ width: 48 }}>#</th>
                <th>Làng nghề</th>
                <th className="arp-num">Đơn hàng</th>
                <th className="arp-num">Workshop</th>
                <th className="arp-num">DT Sản phẩm</th>
                <th className="arp-num">DT Workshop</th>
                <th className="arp-num">Tổng DT thực</th>
                <th className="arp-num">Đánh giá</th>
              </tr>
            </thead>
            <tbody>
              {filteredVillages.length === 0 ? (
                <tr>
                  <td colSpan={8} className="arp-empty">
                    Không có làng nghề nào khớp với bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredVillages.map((v, idx) => (
                  <tr key={v.village_id}>
                    <td>
                      <span className={`arp-rank ${idx < 3 && v.net_revenue > 0 ? 'top' : ''}`}>
                        {idx + 1}
                      </span>
                    </td>
                    <td>
                      <div className="arp-village-name">{v.village_name}</div>
                      <div className="arp-village-sub">{v.province || 'Việt Nam'}</div>
                    </td>
                    <td className="arp-num">{v.orders_count}</td>
                    <td className="arp-num">{v.bookings_count}</td>
                    <td className="arp-num">{formatVND(v.order_revenue)}</td>
                    <td className="arp-num">{formatVND(v.workshop_revenue)}</td>
                    <td className="arp-num">
                      <strong style={{ color: '#002720' }}>{formatVND(v.net_revenue)}</strong>
                    </td>
                    <td className="arp-num">
                      {v.reviews_count > 0 ? `★ ${v.avg_rating.toFixed(1)} (${v.reviews_count})` : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default AdminReportsScreen;
