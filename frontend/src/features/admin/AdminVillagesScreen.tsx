import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Pagination from '@/components/ui/Pagination';
import {
  AdminVillageDto,
  AdminVillageStatusCode,
  AdminVillagesSummaryDto,
  adminApi,
} from '@/services/api';
import AdminVillageDetailScreen from './AdminVillageDetailScreen';

interface AdminVillagesScreenProps {
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

type MainTab = 'live' | 'queue';
type LiveStatusFilter = 'LIVE' | 'ACTIVE' | 'INACTIVE';
type QueueStatusFilter = 'PENDING' | 'REJECTED' | 'QUEUE';
type SortKey = 'newest' | 'name_asc' | 'revenue_desc' | 'products_desc';

const PAGE_SIZE = 8;

const VILLAGE_STATUS_META: Record<AdminVillageStatusCode, { label: string; cls: string }> = {
  ACTIVE: { label: 'Hoạt động', cls: 'active' },
  INACTIVE: { label: 'Tạm dừng', cls: 'inactive' },
  PENDING: { label: 'Chờ duyệt', cls: 'pending' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
};

const formatVND = (val?: number | null): string =>
  `${Math.round(Number(val || 0)).toLocaleString('vi-VN')} ₫`;

const formatDateVN = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const getInitials = (name?: string | null): string => {
  const parts = (name || 'L').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const AdminVillagesScreen: React.FC<AdminVillagesScreenProps> = ({
  onDataChanged,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<MainTab>('live');

  const [summary, setSummary] = useState<AdminVillagesSummaryDto>({
    total: 0,
    active: 0,
    pending: 0,
    rejected: 0,
    inactive: 0,
    total_products: 0,
    total_workshops: 0,
    total_revenue: 0,
  });
  const [provinces, setProvinces] = useState<string[]>([]);
  const [villages, setVillages] = useState<AdminVillageDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [liveStatusFilter, setLiveStatusFilter] = useState<LiveStatusFilter>('LIVE');
  const [queueStatusFilter, setQueueStatusFilter] = useState<QueueStatusFilter>('PENDING');
  const [ordering, setOrdering] = useState<SortKey>('newest');
  const [page, setPage] = useState<number>(1);

  // Unified full-page Village Detail view (works for LIVE, PENDING, REJECTED, INACTIVE)
  const [viewingVillageId, setViewingVillageId] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const effectiveStatusParam = activeTab === 'live' ? liveStatusFilter : queueStatusFilter;

  const fetchVillages = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getVillages({
        search: debouncedSearch || undefined,
        status: effectiveStatusParam,
        province: provinceFilter,
        ordering,
      });
      if (res.success && res.data) {
        setVillages(Array.isArray(res.data.villages) ? res.data.villages : []);
        if (res.data.summary) setSummary(res.data.summary);
        setProvinces(Array.isArray(res.data.provinces) ? res.data.provinces : []);
      } else {
        setLoadError(res.message || 'Không thể tải danh sách làng nghề.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Lỗi kết nối khi tải danh sách làng nghề.');
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, effectiveStatusParam, provinceFilter, ordering]);

  useEffect(() => {
    fetchVillages();
  }, [fetchVillages]);

  const safePage = Math.max(1, Math.min(page, Math.ceil(villages.length / PAGE_SIZE) || 1));
  const pagedVillages = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return villages.slice(start, start + PAGE_SIZE);
  }, [villages, safePage]);

  const liveTotalCount = summary.active + summary.inactive;
  const queueTotalCount = summary.pending + summary.rejected;

  const hasFilters = Boolean(
    debouncedSearch ||
      provinceFilter !== 'ALL' ||
      (activeTab === 'live' && liveStatusFilter !== 'LIVE') ||
      (activeTab === 'queue' && queueStatusFilter !== 'PENDING')
  );

  const resetAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setProvinceFilter('ALL');
    setLiveStatusFilter('LIVE');
    setQueueStatusFilter('PENDING');
    setOrdering('newest');
    setPage(1);
  };

  if (viewingVillageId !== null) {
    return (
      <AdminVillageDetailScreen
        villageId={viewingVillageId}
        onBack={() => setViewingVillageId(null)}
        onDataChanged={() => {
          fetchVillages();
          onDataChanged();
        }}
        onShowToast={onShowToast}
      />
    );
  }

  return (
    <div className="adm-vlg-page">
      {/* 1. 4-Column Interactive Heritage KPI Strip */}
      <section className="adm-vlg-kpis" aria-label="Tổng quan làng nghề">
        <button
          type="button"
          className={`adm-vlg-kpi-card ${
            activeTab === 'live' && liveStatusFilter === 'LIVE' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('live');
            resetAllFilters();
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng làng nghề</span>
            <div className="adm-kpi-icon mint">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 21h18" />
                <path d="M5 21V8l7-5 7 5v13" />
                <path d="M9 21v-6h6v6" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{summary.total.toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">
            Tạm dừng: <strong>{summary.inactive}</strong> · Từ chối: <strong>{summary.rejected}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`adm-vlg-kpi-card ${
            activeTab === 'live' && liveStatusFilter === 'ACTIVE' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('live');
            setLiveStatusFilter(liveStatusFilter === 'ACTIVE' ? 'LIVE' : 'ACTIVE');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Đang hoạt động</span>
            <div className="adm-kpi-icon sage">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{summary.active.toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">
            <strong>{summary.total_products}</strong> sản phẩm · <strong>{summary.total_workshops}</strong> workshop
          </span>
        </button>

        <button
          type="button"
          className={`adm-vlg-kpi-card ${activeTab === 'queue' ? 'active-filter' : ''}`}
          onClick={() => {
            setActiveTab('queue');
            setQueueStatusFilter('PENDING');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Làng nghề chờ duyệt</span>
            <div className="adm-kpi-icon clay">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
          </div>
          <div
            className="adm-kpi-value"
            style={{ color: summary.pending > 0 ? '#984628' : '#1c1c18' }}
          >
            {summary.pending.toLocaleString('vi-VN')}
          </div>
          <span className="adm-kpi-sub">
            {summary.pending > 0
              ? 'Bấm để mở danh sách xét duyệt'
              : 'Không có làng nghề chờ duyệt'}
          </span>
        </button>

        <button
          type="button"
          className={`adm-vlg-kpi-card ${
            activeTab === 'live' && ordering === 'revenue_desc' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('live');
            setOrdering(ordering === 'revenue_desc' ? 'newest' : 'revenue_desc');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng doanh thu làng nghề</span>
            <div className="adm-kpi-icon clay">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="1" x2="12" y2="23" />
                <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value adm-vlg-kpi-money">{formatVND(summary.total_revenue)}</div>
          <span className="adm-kpi-sub">Doanh thu thực đã trừ hoàn tiền</span>
        </button>
      </section>

      {/* 2. Main Unified Villages Panel (100% backed by craft_villages) */}
      <section className="adm-panel">
        <div className="adm-vlg-tabs-header">
          <div className="adm-vlg-mode-tabs" role="tablist" aria-label="Chế độ quản lý làng nghề">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              className={`adm-vlg-mode-tab ${activeTab === 'live' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('live');
                setPage(1);
              }}
            >
              <span>Danh sách Làng nghề</span>
              <span className="adm-vlg-tab-count">{liveTotalCount}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              className={`adm-vlg-mode-tab ${activeTab === 'queue' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('queue');
                setPage(1);
              }}
            >
              <span>Làng nghề chờ phê duyệt</span>
              {summary.pending > 0 ? (
                <span className="adm-vlg-tab-count urgent">{summary.pending} chờ duyệt</span>
              ) : (
                <span className="adm-vlg-tab-count">{queueTotalCount}</span>
              )}
            </button>
          </div>

          <button
            type="button"
            className="adm-vlg-refresh-btn"
            onClick={fetchVillages}
            disabled={isLoading}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            <span>Làm mới dữ liệu</span>
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="adm-vlg-toolbar">
          <div className="adm-vlg-toolbar-top">
            <div className="adm-vlg-search-wrap">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm tên làng nghề, tỉnh thành, nghề chính, người đại diện..."
                className="adm-vlg-search-input"
              />
            </div>

            <div className="adm-vlg-controls">
              <select
                aria-label="Lọc theo tỉnh thành"
                value={provinceFilter}
                onChange={(e) => {
                  setProvinceFilter(e.target.value);
                  setPage(1);
                }}
                className="adm-vlg-select"
              >
                <option value="ALL">Tất cả tỉnh / thành</option>
                {provinces.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sắp xếp làng nghề"
                value={ordering}
                onChange={(e) => {
                  setOrdering(e.target.value as SortKey);
                  setPage(1);
                }}
                className="adm-vlg-select"
              >
                <option value="newest">Mới nhất</option>
                <option value="name_asc">Tên A → Z</option>
                {activeTab === 'live' && (
                  <>
                    <option value="revenue_desc">Doanh thu cao nhất</option>
                    <option value="products_desc">Nhiều sản phẩm &amp; WS nhất</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div className="adm-vlg-pills-row">
            <div className="adm-vlg-pills-group">
              {activeTab === 'live'
                ? (
                    [
                      { key: 'LIVE', label: `Tất cả (${liveTotalCount})` },
                      { key: 'ACTIVE', label: `Đang hoạt động (${summary.active})` },
                      { key: 'INACTIVE', label: `Tạm dừng (${summary.inactive})` },
                    ] as Array<{ key: LiveStatusFilter; label: string }>
                  ).map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      className={`adm-vlg-pill ${liveStatusFilter === pill.key ? 'active' : ''}`}
                      onClick={() => {
                        setLiveStatusFilter(pill.key);
                        setPage(1);
                      }}
                    >
                      {pill.label}
                    </button>
                  ))
                : (
                    [
                      { key: 'PENDING', label: `Chờ phê duyệt (${summary.pending})` },
                      { key: 'REJECTED', label: `Đã từ chối (${summary.rejected})` },
                      { key: 'QUEUE', label: `Tất cả (${queueTotalCount})` },
                    ] as Array<{ key: QueueStatusFilter; label: string }>
                  ).map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      className={`adm-vlg-pill ${queueStatusFilter === pill.key ? 'active' : ''}`}
                      onClick={() => {
                        setQueueStatusFilter(pill.key);
                        setPage(1);
                      }}
                    >
                      {pill.label}
                    </button>
                  ))}
            </div>

            <div className="adm-vlg-pills-right">
              <span className="adm-vlg-result-count">
                Hiển thị <strong>{villages.length}</strong> làng nghề
              </span>
              {hasFilters && (
                <button type="button" className="adm-vlg-clear-btn" onClick={resetAllFilters}>
                  Xóa bộ lọc
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Table Body */}
        {isLoading ? (
          <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
            Đang tải danh sách làng nghề từ hệ thống...
          </div>
        ) : loadError ? (
          <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
            <strong style={{ color: '#984628' }}>Không thể tải dữ liệu</strong>
            <span>{loadError}</span>
            <button type="button" className="adm-act-btn primary" onClick={fetchVillages}>
              Thử lại
            </button>
          </div>
        ) : pagedVillages.length === 0 ? (
          <div className="adm-empty-box" style={{ padding: '48px 24px' }}>
            <strong style={{ color: '#002720' }}>
              {activeTab === 'queue'
                ? 'Không có làng nghề nào đang chờ phê duyệt'
                : hasFilters
                  ? 'Không tìm thấy làng nghề phù hợp'
                  : 'Chưa có làng nghề nào hoạt động trên hệ thống'}
            </strong>
            <span>
              {activeTab === 'queue'
                ? 'Khi tài khoản Làng nghề hoàn tất bước onboarding thông tin làng nghề, hồ sơ sẽ lưu vào hệ thống ở trạng thái Chờ duyệt để Quản trị viên xác nhận tại đây.'
                : 'Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc đang áp dụng.'}
            </span>
          </div>
        ) : (
          <>
            <div className="adm-table-scroll">
              <table className="adm-vlg-table">
                <colgroup>
                  <col style={{ width: '36%' }} />
                  <col style={{ width: '21%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '14%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="col-left">Làng nghề</th>
                    <th className="col-left">Người đại diện</th>
                    <th className="col-center">
                      {activeTab === 'live' ? 'Quy mô & Doanh thu' : 'Ngày gửi hồ sơ'}
                    </th>
                    <th className="col-center">Trạng thái</th>
                    <th className="col-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedVillages.map((v) => {
                    const st = VILLAGE_STATUS_META[v.status] || VILLAGE_STATUS_META.PENDING;
                    return (
                      <tr key={v.village_id}>
                        {/* 1. Village Identity */}
                        <td className="col-left">
                          <div className="adm-vlg-identity">
                            <div className="adm-vlg-thumb">
                              {v.cover_image_url ? (
                                <img src={v.cover_image_url} alt={v.village_name} />
                              ) : (
                                <span>{getInitials(v.village_name)}</span>
                              )}
                            </div>
                            <div className="adm-vlg-id-meta">
                              <div className="adm-vlg-name" title={v.village_name}>
                                {v.village_name}
                              </div>
                              <div
                                className="adm-vlg-loc"
                                title={`${v.district ? `${v.district}, ` : ''}${v.province}`}
                              >
                                {v.district ? `${v.district}, ` : ''}
                                {v.province}
                              </div>
                              {v.craft_specialty && (
                                <span className="adm-vlg-craft-tag" title={v.craft_specialty}>
                                  {v.craft_specialty}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 2. Manager Account */}
                        <td className="col-left">
                          {v.manager_user ? (
                            <div className="adm-vlg-mgr-cell">
                              <div className="adm-vlg-mgr-avatar">
                                {v.manager_user.avatar_url ? (
                                  <img
                                    src={v.manager_user.avatar_url}
                                    alt={v.manager_user.full_name}
                                  />
                                ) : (
                                  getInitials(v.manager_user.full_name)
                                )}
                              </div>
                              <div className="adm-vlg-mgr-meta">
                                <span
                                  className="adm-vlg-mgr-name"
                                  title={v.manager_user.full_name}
                                >
                                  {v.manager_user.full_name}
                                </span>
                                <span className="adm-vlg-mgr-email" title={v.manager_user.email}>
                                  {v.manager_user.email}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <span className="adm-vlg-unassigned-chip">Chưa cập nhật</span>
                          )}
                        </td>

                        {/* 3. Scale & Net Revenue (Live) OR Submitted Date (Queue) */}
                        <td className="col-center">
                          {activeTab === 'live' ? (
                            <div className="adm-vlg-scale-cell">
                              <span className="adm-vlg-scale-line">
                                <strong>{v.products_count}</strong> SP ·{' '}
                                <strong>{v.workshops_count}</strong> WS ·{' '}
                                <strong>{v.artisans_count}</strong> NN
                              </span>
                              <span className="adm-vlg-rev-line">
                                {formatVND(v.total_revenue)}
                              </span>
                            </div>
                          ) : (
                            <span className="adm-vlg-date-val">{formatDateVN(v.created_at)}</span>
                          )}
                        </td>

                        {/* 4. Status */}
                        <td className="col-center">
                          <span className={`adm-vlg-status-pill ${st.cls}`}>
                            <span className="adm-vlg-status-dot" />
                            <span>{st.label}</span>
                          </span>
                        </td>

                        {/* 5. Unified Action -> Full-page Village Detail Screen */}
                        <td className="col-right">
                          <button
                            type="button"
                            className="adm-vlg-detail-btn"
                            onClick={() => setViewingVillageId(v.village_id)}
                          >
                            <span>{v.status === 'PENDING' ? 'Xem & duyệt' : 'Xem chi tiết'}</span>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                              <polyline points="9 18 15 12 9 6" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {villages.length > PAGE_SIZE && (
              <div className="adm-vlg-pagination-wrap">
                <Pagination
                  currentPage={safePage}
                  totalItems={villages.length}
                  pageSize={PAGE_SIZE}
                  itemLabel="làng nghề"
                  compact
                  onPageChange={(p) => setPage(p)}
                />
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};

export default AdminVillagesScreen;
