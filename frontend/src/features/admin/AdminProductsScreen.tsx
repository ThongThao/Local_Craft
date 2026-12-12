import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminProductDto,
  AdminProductStatusCode,
  AdminProductsSummaryDto,
  adminApi,
} from '@/services/api';
import AdminProductDetailScreen from './AdminProductDetailScreen';

interface AdminProductsScreenProps {
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

type MainTab = 'all' | 'queue' | 'live';
type QueueSubFilter = 'PENDING' | 'REJECTED' | 'QUEUE';
type LiveSubFilter = 'LIVE' | 'APPROVED' | 'HIDDEN';
type SortKey = 'newest' | 'oldest' | 'price_desc' | 'price_asc' | 'name_asc';

interface VillageProductGroup {
  villageId: number;
  villageName: string;
  villageProvince: string;
  villageStatus: string;
  products: AdminProductDto[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  hiddenCount: number;
}

const STATUS_META: Record<AdminProductStatusCode, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ duyệt', cls: 'pending' },
  APPROVED: { label: 'Đang hiển thị', cls: 'approved' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
  HIDDEN: { label: 'Đang tạm ẩn', cls: 'hidden' },
  DRAFT: { label: 'Bản nháp', cls: 'draft' },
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

const getVillageInitials = (name?: string | null): string => {
  const parts = (name || 'L').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const AdminProductsScreen: React.FC<AdminProductsScreenProps> = ({
  onDataChanged,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<MainTab>('all');
  const [queueFilter, setQueueFilter] = useState<QueueSubFilter>('PENDING');
  const [liveFilter, setLiveFilter] = useState<LiveSubFilter>('LIVE');

  const [summary, setSummary] = useState<AdminProductsSummaryDto>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    hidden: 0,
    draft: 0,
  });
  const [villages, setVillages] = useState<Array<{ village_id: number; village_name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ category_id: number; category_name: string }>>([]);
  const [products, setProducts] = useState<AdminProductDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedImgs, setFailedImgs] = useState<Record<number, boolean>>({});

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [villageFilter, setVillageFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [ordering, setOrdering] = useState<SortKey>('newest');
  const [collapsedVillages, setCollapsedVillages] = useState<Record<number, boolean>>({});

  // Full-page Product Detail view
  const [viewingProductId, setViewingProductId] = useState<number | null>(null);
  const [quickActionId, setQuickActionId] = useState<number | null>(null);

  const latestListReqRef = useRef<number>(0);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const effectiveStatusParam =
    activeTab === 'queue' ? queueFilter : activeTab === 'live' ? liveFilter : 'ALL';

  const fetchProducts = useCallback(async () => {
    const reqId = ++latestListReqRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getProducts({
        search: debouncedSearch || undefined,
        status: effectiveStatusParam,
        village_id: villageFilter,
        category_id: categoryFilter,
        ordering,
      });
      if (reqId !== latestListReqRef.current) return;
      if (res.success && res.data) {
        setProducts(Array.isArray(res.data.products) ? res.data.products : []);
        if (res.data.summary) setSummary(res.data.summary);
        setVillages(Array.isArray(res.data.villages) ? res.data.villages : []);
        setCategories(Array.isArray(res.data.categories) ? res.data.categories : []);
      } else {
        setLoadError(res.message || 'Không thể tải danh sách sản phẩm kiểm duyệt.');
      }
    } catch (err: any) {
      if (reqId === latestListReqRef.current) {
        setLoadError(err?.message || 'Lỗi kết nối khi tải danh sách sản phẩm.');
      }
    } finally {
      if (reqId === latestListReqRef.current) {
        setIsLoading(false);
      }
    }
  }, [debouncedSearch, effectiveStatusParam, villageFilter, categoryFilter, ordering]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleQuickRowAction = async (
    product: AdminProductDto,
    action: 'APPROVE' | 'HIDE' | 'UNHIDE'
  ) => {
    const confirmText =
      action === 'APPROVE'
        ? `Xác nhận phê duyệt và hiển thị công khai tác phẩm "${product.product_name}"?`
        : action === 'HIDE'
        ? `Tạm ẩn tác phẩm "${product.product_name}" khỏi danh mục công khai?`
        : `Khôi phục hiển thị công khai cho tác phẩm "${product.product_name}"?`;
    if (!window.confirm(confirmText)) return;

    setQuickActionId(product.product_id);
    try {
      const res = await adminApi.moderateProduct(product.product_id, action);
      if (res.success) {
        onShowToast(res.message || 'Đã cập nhật trạng thái sản phẩm.');
        fetchProducts();
        onDataChanged();
      } else {
        onShowToast(res.message || 'Không thể thực hiện thao tác.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Lỗi kết nối khi cập nhật trạng thái.');
    } finally {
      setQuickActionId(null);
    }
  };

  // Group products by Craft Village (villages with PENDING items appear first)
  const villageGroups = useMemo<VillageProductGroup[]>(() => {
    const map = new Map<number, VillageProductGroup>();
    for (const p of products) {
      const vId = p.village_id || 0;
      let group = map.get(vId);
      if (!group) {
        group = {
          villageId: vId,
          villageName: p.village_name || 'Làng nghề chưa xác định',
          villageProvince: p.village_province || '',
          villageStatus: p.village_status || 'ACTIVE',
          products: [],
          pendingCount: 0,
          approvedCount: 0,
          rejectedCount: 0,
          hiddenCount: 0,
        };
        map.set(vId, group);
      }
      group.products.push(p);
      if (p.status === 'PENDING') group.pendingCount += 1;
      else if (p.status === 'APPROVED') group.approvedCount += 1;
      else if (p.status === 'REJECTED') group.rejectedCount += 1;
      else if (p.status === 'HIDDEN') group.hiddenCount += 1;
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
      if (b.products.length !== a.products.length) return b.products.length - a.products.length;
      return a.villageName.localeCompare(b.villageName, 'vi');
    });
  }, [products]);

  const allCollapsed =
    villageGroups.length > 0 && villageGroups.every((g) => Boolean(collapsedVillages[g.villageId]));

  const toggleVillageGroup = (villageId: number) => {
    setCollapsedVillages((prev) => ({ ...prev, [villageId]: !prev[villageId] }));
  };

  const toggleAllGroups = () => {
    if (allCollapsed) {
      setCollapsedVillages({});
    } else {
      const next: Record<number, boolean> = {};
      villageGroups.forEach((g) => {
        next[g.villageId] = true;
      });
      setCollapsedVillages(next);
    }
  };

  const queueTotalCount = summary.pending + summary.rejected;
  const liveTotalCount = summary.approved + summary.hidden;

  const hasFilters = Boolean(
    debouncedSearch || villageFilter !== 'ALL' || categoryFilter !== 'ALL'
  );

  const resetAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setVillageFilter('ALL');
    setCategoryFilter('ALL');
    setOrdering('newest');
  };

  if (viewingProductId !== null) {
    return (
      <AdminProductDetailScreen
        productId={viewingProductId}
        onBack={() => setViewingProductId(null)}
        onDataChanged={() => {
          fetchProducts();
          onDataChanged();
        }}
        onShowToast={onShowToast}
      />
    );
  }

  return (
    <div className="adm-prd-page">
      {/* 1. Interactive 4-Column KPI Strip */}
      <section className="adm-prd-kpis" aria-label="Thống kê kiểm duyệt sản phẩm">
        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'queue' && queueFilter === 'PENDING' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('queue');
            setQueueFilter('PENDING');
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Chờ kiểm duyệt</span>
            <span className="adm-prd-kpi-icon pending">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </span>
          </div>
          <div className={`adm-prd-kpi-value ${summary.pending > 0 ? 'urgent' : ''}`}>
            {summary.pending}
          </div>
          <div className="adm-prd-kpi-sub">Tác phẩm cần xét duyệt công khai</div>
        </button>

        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'live' && liveFilter === 'APPROVED' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('live');
            setLiveFilter('APPROVED');
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Đang hiển thị</span>
            <span className="adm-prd-kpi-icon approved">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </span>
          </div>
          <div className="adm-prd-kpi-value">{summary.approved}</div>
          <div className="adm-prd-kpi-sub">Đã duyệt và mở bán trên sàn</div>
        </button>

        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'queue' && queueFilter === 'REJECTED' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('queue');
            setQueueFilter('REJECTED');
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Đã từ chối</span>
            <span className="adm-prd-kpi-icon rejected">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
            </span>
          </div>
          <div className="adm-prd-kpi-value">{summary.rejected}</div>
          <div className="adm-prd-kpi-sub">Đang chờ làng nghề chỉnh sửa lại</div>
        </button>

        <button
          type="button"
          className={`adm-prd-kpi-card ${
            activeTab === 'live' && liveFilter === 'HIDDEN' ? 'active-filter' : ''
          }`}
          onClick={() => {
            setActiveTab('live');
            setLiveFilter('HIDDEN');
          }}
        >
          <div className="adm-prd-kpi-top">
            <span className="adm-prd-kpi-label">Đang tạm ẩn</span>
            <span className="adm-prd-kpi-icon hidden">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            </span>
          </div>
          <div className="adm-prd-kpi-value">{summary.hidden}</div>
          <div className="adm-prd-kpi-sub">Tổng cộng {summary.total} tác phẩm trên hệ thống</div>
        </button>
      </section>

      {/* 2. Main Village-Grouped Surface */}
      <section className="adm-prd-panel">
        <div className="adm-prd-tabs-header">
          <div className="adm-prd-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all'}
              className={`adm-prd-mode-tab ${activeTab === 'all' ? 'active' : ''}`}
              onClick={() => setActiveTab('all')}
            >
              <span>Tất cả tác phẩm</span>
              <span className="adm-prd-tab-badge">{summary.total}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              className={`adm-prd-mode-tab ${activeTab === 'queue' ? 'active' : ''}`}
              onClick={() => setActiveTab('queue')}
            >
              <span>Hàng chờ kiểm duyệt</span>
              <span className={`adm-prd-tab-badge ${summary.pending > 0 ? 'urgent' : ''}`}>
                {queueTotalCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              className={`adm-prd-mode-tab ${activeTab === 'live' ? 'active' : ''}`}
              onClick={() => setActiveTab('live')}
            >
              <span>Danh mục công khai</span>
              <span className="adm-prd-tab-badge">{liveTotalCount}</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {villageGroups.length > 1 && (
              <button type="button" className="adm-prd-btn hide" onClick={toggleAllGroups}>
                {allCollapsed ? 'Mở rộng tất cả làng' : 'Thu gọn tất cả làng'}
              </button>
            )}
            <button
              type="button"
              className="adm-prd-btn inspect"
              onClick={fetchProducts}
              disabled={isLoading}
            >
              {isLoading ? 'Đang tải...' : 'Làm mới dữ liệu'}
            </button>
          </div>
        </div>

        {/* Sub-status Pills */}
        {activeTab !== 'all' && (
          <div className="adm-prd-subpills">
            <div className="adm-prd-pill-group">
              {activeTab === 'queue' ? (
                <>
                  <button
                    type="button"
                    className={`adm-prd-pill ${queueFilter === 'PENDING' ? 'active' : ''}`}
                    onClick={() => setQueueFilter('PENDING')}
                  >
                    Chờ duyệt ({summary.pending})
                  </button>
                  <button
                    type="button"
                    className={`adm-prd-pill ${queueFilter === 'REJECTED' ? 'active' : ''}`}
                    onClick={() => setQueueFilter('REJECTED')}
                  >
                    Đã từ chối ({summary.rejected})
                  </button>
                  <button
                    type="button"
                    className={`adm-prd-pill ${queueFilter === 'QUEUE' ? 'active' : ''}`}
                    onClick={() => setQueueFilter('QUEUE')}
                  >
                    Tất cả hàng chờ ({queueTotalCount})
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={`adm-prd-pill ${liveFilter === 'LIVE' ? 'active' : ''}`}
                    onClick={() => setLiveFilter('LIVE')}
                  >
                    Tất cả ({liveTotalCount})
                  </button>
                  <button
                    type="button"
                    className={`adm-prd-pill ${liveFilter === 'APPROVED' ? 'active' : ''}`}
                    onClick={() => setLiveFilter('APPROVED')}
                  >
                    Đang hiển thị ({summary.approved})
                  </button>
                  <button
                    type="button"
                    className={`adm-prd-pill ${liveFilter === 'HIDDEN' ? 'active' : ''}`}
                    onClick={() => setLiveFilter('HIDDEN')}
                  >
                    Đang tạm ẩn ({summary.hidden})
                  </button>
                </>
              )}
            </div>
            <span style={{ fontSize: 12.5, color: '#6b7672', fontWeight: 600 }}>
              {villageGroups.length} làng nghề · {products.length} tác phẩm
            </span>
          </div>
        )}

        {/* Filter Bar */}
        <div className="adm-prd-filters">
          <div className="adm-prd-search-box">
            <svg
              className="adm-prd-search-icon"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="adm-prd-search-input"
              placeholder="Tìm tên sản phẩm, làng nghề, nghệ nhân..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            className="adm-prd-select"
            value={villageFilter}
            onChange={(e) => setVillageFilter(e.target.value)}
            aria-label="Lọc theo làng nghề"
          >
            <option value="ALL">Tất cả làng nghề</option>
            {villages.map((v) => (
              <option key={v.village_id} value={String(v.village_id)}>
                {v.village_name}
              </option>
            ))}
          </select>

          <select
            className="adm-prd-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Lọc theo danh mục"
          >
            <option value="ALL">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c.category_id} value={String(c.category_id)}>
                {c.category_name}
              </option>
            ))}
          </select>

          <select
            className="adm-prd-select"
            value={ordering}
            onChange={(e) => setOrdering(e.target.value as SortKey)}
            aria-label="Sắp xếp"
          >
            <option value="newest">Mới gửi nhất</option>
            <option value="oldest">Cũ nhất</option>
            <option value="price_desc">Giá cao → thấp</option>
            <option value="price_asc">Giá thấp → cao</option>
            <option value="name_asc">Tên A → Z</option>
          </select>

          {hasFilters && (
            <button type="button" className="adm-prd-btn hide" onClick={resetAllFilters}>
              Xóa lọc
            </button>
          )}
        </div>

        {/* Grouped Content */}
        {loadError ? (
          <div className="adm-prd-empty">
            <p style={{ color: '#b42318', fontWeight: 700, marginBottom: 10 }}>{loadError}</p>
            <button type="button" className="adm-prd-btn approve" onClick={fetchProducts}>
              Thử tải lại
            </button>
          </div>
        ) : isLoading && products.length === 0 ? (
          <div className="adm-prd-empty">Đang tải danh sách tác phẩm thủ công...</div>
        ) : products.length === 0 ? (
          <div className="adm-prd-empty">
            <div style={{ fontWeight: 700, color: '#002720', fontSize: 15, marginBottom: 6 }}>
              Không có tác phẩm nào trong mục này
            </div>
            <div style={{ fontSize: 13 }}>
              {activeTab === 'queue' && queueFilter === 'PENDING'
                ? 'Tất cả tác phẩm gửi duyệt đã được xử lý.'
                : 'Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.'}
            </div>
          </div>
        ) : (
          <div className="adm-prd-groups-list">
            {villageGroups.map((group) => {
              const isOpen = !collapsedVillages[group.villageId];
              const otherCount = group.rejectedCount + group.hiddenCount;
              return (
                <div
                  key={group.villageId}
                  className={`adm-prd-village-group ${group.pendingCount > 0 ? 'has-pending' : ''}`}
                >
                  <button
                    type="button"
                    className={`adm-prd-village-header ${isOpen ? 'is-open' : ''}`}
                    onClick={() => toggleVillageGroup(group.villageId)}
                    aria-expanded={isOpen}
                  >
                    <div className="adm-prd-village-left">
                      <span className="adm-prd-village-avatar">
                        {getVillageInitials(group.villageName)}
                      </span>
                      <div>
                        <div className="adm-prd-village-title">
                          <span>{group.villageName}</span>
                          {group.villageStatus && group.villageStatus !== 'ACTIVE' && (
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: '#fff7ed',
                                color: '#b45309',
                                border: '1px solid #fed7aa',
                              }}
                            >
                              Làng nghề: {group.villageStatus}
                            </span>
                          )}
                        </div>
                        <div className="adm-prd-village-sub">
                          {group.villageProvince ? `${group.villageProvince} · ` : ''}
                          {group.products.length} tác phẩm
                        </div>
                      </div>
                    </div>

                    <div className="adm-prd-village-right">
                      {group.pendingCount > 0 && (
                        <span className="adm-prd-vstat pending">
                          Chờ duyệt: {group.pendingCount}
                        </span>
                      )}
                      {group.approvedCount > 0 && (
                        <span className="adm-prd-vstat approved">
                          Hiển thị: {group.approvedCount}
                        </span>
                      )}
                      {otherCount > 0 && (
                        <span className="adm-prd-vstat other">
                          Từ chối / Ẩn: {otherCount}
                        </span>
                      )}
                      <span className={`adm-prd-chevron ${isOpen ? 'is-open' : ''}`} aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="adm-prd-table-wrap">
                      <table className="adm-prd-table">
                        <thead>
                          <tr>
                            <th>Tác phẩm thủ công</th>
                            <th>Nghệ nhân &amp; Danh mục</th>
                            <th>Giá &amp; Tồn kho</th>
                            <th>Trạng thái</th>
                            <th>Ngày gửi</th>
                            <th style={{ textAlign: 'right' }}>Thao tác kiểm duyệt</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.products.map((p) => {
                            const st = STATUS_META[p.status] || { label: p.status, cls: 'draft' };
                            const isBusy = quickActionId === p.product_id;
                            const priceLabel =
                              p.min_price !== p.max_price
                                ? `${formatVND(p.min_price)} – ${formatVND(p.max_price)}`
                                : formatVND(p.base_price);

                            return (
                              <tr key={p.product_id}>
                                <td>
                                  <div
                                    className="adm-prd-item-cell"
                                    style={{ cursor: 'pointer' }}
                                    onClick={() => setViewingProductId(p.product_id)}
                                  >
                                    <div className="adm-prd-thumb">
                                      {p.cover_image_url && !failedImgs[p.product_id] ? (
                                        <img
                                          src={p.cover_image_url}
                                          alt={p.product_name}
                                          onError={() =>
                                            setFailedImgs((prev) => ({ ...prev, [p.product_id]: true }))
                                          }
                                        />
                                      ) : (
                                        <span>Chưa ảnh</span>
                                      )}
                                    </div>
                                    <div>
                                      <div className="adm-prd-name">{p.product_name}</div>
                                      <div className="adm-prd-meta-row">
                                        <span>#{p.product_id}</span>
                                        <span>·</span>
                                        <span>{p.slug}</span>
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                <td>
                                  <div style={{ fontWeight: 700, color: '#002720' }}>
                                    {p.artisan_name || 'Chưa gán nghệ nhân'}
                                  </div>
                                  <div style={{ marginTop: 4 }}>
                                    <span className="adm-prd-cat-chip">{p.category_name || 'Thủ công'}</span>
                                  </div>
                                </td>

                                <td>
                                  <div style={{ fontWeight: 800, color: '#984628' }}>{priceLabel}</div>
                                  <div style={{ fontSize: 12, color: '#64706c', marginTop: 2 }}>
                                    {p.variants_count} biến thể · Tồn khả dụng: <strong>{p.total_available}</strong>
                                  </div>
                                </td>

                                <td>
                                  <span className={`adm-prd-status-pill ${st.cls}`}>
                                    <span className="dot" />
                                    {st.label}
                                  </span>
                                  {p.moderation_note && (p.status === 'REJECTED' || p.status === 'HIDDEN') && (
                                    <div className="adm-prd-note-preview" title={p.moderation_note}>
                                      Ghi chú: {p.moderation_note}
                                    </div>
                                  )}
                                </td>

                                <td style={{ whiteSpace: 'nowrap', color: '#5c6763', fontSize: 13 }}>
                                  {formatDateVN(p.created_at)}
                                </td>

                                <td>
                                  <div className="adm-prd-actions">
                                    <button
                                      type="button"
                                      className="adm-prd-btn inspect"
                                      onClick={() => setViewingProductId(p.product_id)}
                                    >
                                      {p.status === 'PENDING' ? 'Xem & Duyệt' : 'Xem chi tiết'}
                                    </button>

                                    {p.status === 'PENDING' && (
                                      <>
                                        <button
                                          type="button"
                                          className="adm-prd-btn approve"
                                          disabled={isBusy || p.village_status !== 'ACTIVE'}
                                          title={
                                            p.village_status !== 'ACTIVE'
                                              ? 'Làng nghề sở hữu chưa ở trạng thái ACTIVE'
                                              : 'Phê duyệt hiển thị công khai ngay'
                                          }
                                          onClick={() => handleQuickRowAction(p, 'APPROVE')}
                                        >
                                          {isBusy ? '...' : 'Duyệt'}
                                        </button>
                                        <button
                                          type="button"
                                          className="adm-prd-btn reject"
                                          disabled={isBusy}
                                          onClick={() => setViewingProductId(p.product_id)}
                                        >
                                          Từ chối
                                        </button>
                                      </>
                                    )}

                                    {p.status === 'APPROVED' && (
                                      <button
                                        type="button"
                                        className="adm-prd-btn hide"
                                        disabled={isBusy}
                                        onClick={() => handleQuickRowAction(p, 'HIDE')}
                                      >
                                        {isBusy ? '...' : 'Tạm ẩn'}
                                      </button>
                                    )}

                                    {p.status === 'HIDDEN' && (
                                      <button
                                        type="button"
                                        className="adm-prd-btn approve"
                                        disabled={isBusy || p.village_status !== 'ACTIVE'}
                                        onClick={() => handleQuickRowAction(p, 'UNHIDE')}
                                      >
                                        {isBusy ? '...' : 'Hiện lại'}
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default AdminProductsScreen;
