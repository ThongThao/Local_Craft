import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import {
  AdminVillageDetailDto,
  AdminVillageStatusCode,
  AdminVillageStoryItemDto,
  adminApi,
} from '@/services/api';

interface AdminVillageDetailScreenProps {
  villageId: number;
  onBack: () => void;
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

type DetailTab = 'overview' | 'products' | 'workshops' | 'artisans' | 'stories' | 'transactions';

const VILLAGE_STATUS_META: Record<AdminVillageStatusCode, { label: string; cls: string }> = {
  ACTIVE: { label: 'Đang hoạt động', cls: 'active' },
  INACTIVE: { label: 'Tạm dừng', cls: 'inactive' },
  PENDING: { label: 'Chờ phê duyệt', cls: 'pending' },
  REJECTED: { label: 'Đã từ chối', cls: 'rejected' },
};

const LISTING_STATUS_META: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: 'Đã duyệt', cls: 'positive' },
  PENDING: { label: 'Chờ duyệt', cls: 'warning' },
  REJECTED: { label: 'Từ chối', cls: 'danger' },
  HIDDEN: { label: 'Đang ẩn', cls: 'neutral' },
  DRAFT: { label: 'Bản nháp', cls: 'neutral' },
  COMPLETED: { label: 'Hoàn tất', cls: 'positive' },
  CHECKED_IN: { label: 'Đã check-in', cls: 'positive' },
  CONFIRMED: { label: 'Đã xác nhận', cls: 'positive' },
  SHIPPED: { label: 'Đang giao', cls: 'warning' },
  CANCELLED: { label: 'Đã hủy', cls: 'danger' },
  NO_SHOW: { label: 'Không tham gia', cls: 'danger' },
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

const formatDateTimeVN = (iso?: string | null): string => {
  if (!iso) return 'Chưa có dữ liệu';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa có dữ liệu';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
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

export const AdminVillageDetailScreen: React.FC<AdminVillageDetailScreenProps> = ({
  villageId,
  onBack,
  onDataChanged,
  onShowToast,
}) => {
  const [village, setVillage] = useState<AdminVillageDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');

  // Sub-filters inside Products & Workshops tabs
  const [prodStatusFilter, setProdStatusFilter] = useState<string>('ALL');
  const [wsStatusFilter, setWsStatusFilter] = useState<string>('ALL');

  // Moderation / Status action state (handles Approve PENDING, Reject PENDING, Pause/Activate)
  const [moderationNote, setModerationNote] = useState<string>('');
  const [confirmNextStatus, setConfirmNextStatus] = useState<'ACTIVE' | 'INACTIVE' | 'REJECTED' | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);

  // Story reader modal
  const [readingStory, setReadingStory] = useState<AdminVillageStoryItemDto | null>(null);

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getVillageDetail(villageId);
      if (res.success && res.data) {
        setVillage(res.data);
        setModerationNote(res.data.moderation_note || '');
      } else {
        setLoadError(res.message || 'Không thể tải thông tin chi tiết làng nghề.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Lỗi kết nối khi tải chi tiết làng nghề.');
    } finally {
      setIsLoading(false);
    }
  }, [villageId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    fetchDetail();
  }, [fetchDetail]);

  const handleRequestStatusAction = (nextSt: 'ACTIVE' | 'INACTIVE' | 'REJECTED') => {
    if (nextSt === 'REJECTED' && !moderationNote.trim()) {
      onShowToast('Vui lòng nhập lý do từ chối ở ô ghi chú xét duyệt trước khi từ chối.');
      return;
    }
    setConfirmNextStatus(nextSt);
  };

  const handleConfirmStatusUpdate = async () => {
    if (!village || !confirmNextStatus) return;
    setIsUpdatingStatus(true);
    try {
      const res = await adminApi.updateVillageStatus(
        village.village_id,
        confirmNextStatus,
        confirmNextStatus === 'REJECTED' || village.status === 'PENDING'
          ? moderationNote.trim()
          : undefined
      );
      if (res.success && res.data) {
        setVillage(res.data);
        setModerationNote(res.data.moderation_note || '');
        setConfirmNextStatus(null);
        onShowToast(res.message || 'Đã cập nhật trạng thái làng nghề thành công!');
        onDataChanged();
      } else {
        onShowToast(res.message || 'Không thể cập nhật trạng thái làng nghề.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể cập nhật trạng thái làng nghề.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const products = village?.products || [];
  const workshops = village?.workshops || [];
  const artisans = village?.artisans || [];
  const stories = village?.stories || [];
  const transactions = village?.recent_transactions || [];
  const metrics = village?.metrics;
  const detail = village?.detail;

  const filteredProducts = useMemo(() => {
    if (prodStatusFilter === 'ALL') return products;
    return products.filter((p) => p.status === prodStatusFilter);
  }, [products, prodStatusFilter]);

  const filteredWorkshops = useMemo(() => {
    if (wsStatusFilter === 'ALL') return workshops;
    return workshops.filter((w) => w.status === wsStatusFilter);
  }, [workshops, wsStatusFilter]);

  if (isLoading && !village) {
    return (
      <div className="adm-vd-page">
        <div className="adm-vd-topbar">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            <span>Quay lại danh sách Làng nghề</span>
          </button>
        </div>
        <div className="adm-panel">
          <div className="adm-empty-box" style={{ padding: '56px 24px' }}>
            Đang tải toàn bộ hồ sơ chi tiết làng nghề...
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !village) {
    return (
      <div className="adm-vd-page">
        <div className="adm-vd-topbar">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            <span>Quay lại danh sách Làng nghề</span>
          </button>
        </div>
        <div className="adm-panel">
          <div className="adm-empty-box" style={{ padding: '56px 24px' }}>
            <strong style={{ color: '#984628' }}>Không thể tải hồ sơ làng nghề</strong>
            <span>{loadError || 'Làng nghề không tồn tại hoặc đã bị gỡ.'}</span>
            <button type="button" className="adm-act-btn primary" onClick={fetchDetail}>
              Thử lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const st = VILLAGE_STATUS_META[village.status] || VILLAGE_STATUS_META.PENDING;
  const isPending = village.status === 'PENDING';
  const isRejected = village.status === 'REJECTED';

  return (
    <div className="adm-vd-page">
      {/* 1. Top Back & Action Bar */}
      <div className="adm-vd-topbar">
        <div className="adm-vd-topbar-left">
          <button type="button" className="adm-vd-back-btn" onClick={onBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            <span>Quay lại danh sách Làng nghề</span>
          </button>
          <span className="adm-vd-crumb-id">
            #VLG-{String(village.village_id).padStart(4, '0')}
          </span>
          <span className={`adm-vlg-status-pill ${st.cls}`}>
            <span className="adm-vlg-status-dot" />
            <span>{st.label}</span>
          </span>
        </div>

        <div className="adm-vd-topbar-actions">
          <button
            type="button"
            className="adm-vlg-refresh-btn"
            onClick={fetchDetail}
            disabled={isLoading}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            <span>Làm mới</span>
          </button>

          {!isPending && (
            <button
              type="button"
              className={`adm-vlg-btn ${
                village.status === 'ACTIVE' ? 'danger' : 'emerald-outline'
              }`}
              onClick={() =>
                handleRequestStatusAction(village.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')
              }
            >
              {village.status === 'ACTIVE'
                ? 'Tạm dừng hiển thị'
                : isRejected
                  ? 'Phê duyệt & kích hoạt'
                  : 'Kích hoạt hoạt động'}
            </button>
          )}
        </div>
      </div>

      {/* 2. Editorial Heritage Hero Card */}
      <section className="adm-vd-hero">
        <div className={`adm-vd-hero-cover ${!village.cover_image_url && isPending ? 'pending-emblem' : ''}`}>
          {village.cover_image_url ? (
            <img src={village.cover_image_url} alt={village.village_name} />
          ) : isPending ? (
            <div className="adm-vd-emblem-inner">
              <span>{getInitials(village.village_name)}</span>
              <small>CHỜ PHÊ DUYỆT</small>
            </div>
          ) : (
            <span>{getInitials(village.village_name)}</span>
          )}
        </div>

        <div className="adm-vd-hero-body">
          <div className="adm-vd-hero-badges">
            <span className={`adm-vlg-status-pill ${st.cls}`}>
              <span className="adm-vlg-status-dot" />
              <span>{st.label}</span>
            </span>
            {detail?.heritage_badge && (
              <span className="adm-vlg-heritage-pill">✦ {detail.heritage_badge}</span>
            )}
            {detail?.founded_era && (
              <span className="adm-vlg-meta-pill">Niên đại: {detail.founded_era}</span>
            )}
            {detail?.craft_specialty && (
              <span className="adm-vlg-meta-pill">Nghề chính: {detail.craft_specialty}</span>
            )}
          </div>

          <h2 className="adm-vd-hero-title">{village.village_name}</h2>
          {detail?.tagline && <p className="adm-vd-hero-tagline">“{detail.tagline}”</p>}

          <div className="adm-vd-hero-loc-row">
            <span className="adm-vd-loc-item">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              <span>
                {[village.address, village.district, village.province].filter(Boolean).join(', ')}
              </span>
            </span>
            <code className="adm-vd-slug-chip">/{village.slug}</code>
            {village.latitude != null && village.longitude != null && (
              <span className="adm-vd-coord-chip">
                GPS: {village.latitude.toFixed(4)}, {village.longitude.toFixed(4)}
              </span>
            )}
          </div>

          {/* Manager Identity Strip */}
          <div className="adm-vd-hero-mgr">
            <span className="adm-vd-hero-mgr-label">Đại diện quản lý:</span>
            {village.manager_user ? (
              <div className="adm-vd-hero-mgr-info">
                <div className="adm-vlg-mgr-avatar">
                  {village.manager_user.avatar_url ? (
                    <img
                      src={village.manager_user.avatar_url}
                      alt={village.manager_user.full_name}
                    />
                  ) : (
                    getInitials(village.manager_user.full_name)
                  )}
                </div>
                <strong>{village.manager_user.full_name}</strong>
                <span>· {village.manager_user.email}</span>
                {village.manager_user.phone && <span>· {village.manager_user.phone}</span>}
              </div>
            ) : (
              <span className="adm-vlg-unassigned-chip">Chưa có tài khoản đại diện</span>
            )}
          </div>
        </div>
      </section>

      {/* Pending Approval Decision Panel (shown directly on full page for PENDING villages) */}
      {isPending && (
        <section className="adm-vd-decision-card">
          <div className="adm-vd-decision-head">
            <h3>Hồ sơ Làng nghề đang chờ xét duyệt</h3>
            <p>
              Hãy kiểm tra đầy đủ thông tin di sản, địa chỉ, tài khoản đại diện và các nội dung bên dưới trước khi quyết định. Khi phê duyệt, làng nghề sẽ chuyển sang trạng thái{' '}
              <strong>Hoạt động</strong> và hiển thị công khai trên LocalCraft.
            </p>
          </div>

          <div className="adm-vlg-field">
            <label htmlFor="adm-vd-mod-note">
              Ghi chú xét duyệt gửi tới đại diện làng nghề{' '}
              <span style={{ color: '#6b7672', fontWeight: 500 }}>
                (bắt buộc nhập lý do nếu từ chối)
              </span>
            </label>
            <textarea
              id="adm-vd-mod-note"
              rows={3}
              className="adm-vlg-textarea"
              placeholder="Nhập ghi chú xác nhận hoặc lý do cần bổ sung nếu từ chối hồ sơ..."
              value={moderationNote}
              disabled={isUpdatingStatus}
              onChange={(e) => setModerationNote(e.target.value)}
            />
          </div>

          <div className="adm-vd-decision-actions">
            <button
              type="button"
              className="adm-vlg-btn danger"
              disabled={isUpdatingStatus}
              onClick={() => handleRequestStatusAction('REJECTED')}
            >
              Từ chối hồ sơ
            </button>

            <button
              type="button"
              className="adm-vlg-btn primary"
              disabled={isUpdatingStatus}
              onClick={() => handleRequestStatusAction('ACTIVE')}
            >
              ✓ Phê duyệt &amp; kích hoạt Làng nghề
            </button>
          </div>
        </section>
      )}

      {/* Rejected Banner */}
      {isRejected && (
        <section className="adm-vd-audit-banner rejected">
          <div className="adm-vd-audit-top">
            <strong>Hồ sơ làng nghề này hiện đang ở trạng thái Từ chối</strong>
            <span>Cập nhật lúc {formatDateTimeVN(village.updated_at)}</span>
          </div>
          {village.moderation_note && (
            <p className="adm-vd-audit-note">Lý do từ chối: {village.moderation_note}</p>
          )}
        </section>
      )}

      {/* 3. 4-Column Live KPI Summary (shown for Active / Inactive villages) */}
      {!isPending && !isRejected && (
        <section className="adm-vd-kpis" aria-label="Thống kê làng nghề">
          <div className="adm-vd-kpi-card">
            <div className="adm-kpi-top">
              <span className="adm-kpi-label">Doanh thu thực</span>
              <div className="adm-kpi-icon clay">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              </div>
            </div>
            <div className="adm-kpi-value adm-vlg-kpi-money">
              {formatVND(metrics?.total_revenue ?? village.total_revenue)}
            </div>
            <span className="adm-kpi-sub">
              Đơn: <strong>{formatVND(metrics?.orders_revenue ?? 0)}</strong> · WS:{' '}
              <strong>{formatVND(metrics?.bookings_revenue ?? 0)}</strong>
            </span>
          </div>

          <button
            type="button"
            className={`adm-vd-kpi-card clickable ${activeTab === 'products' ? 'active-filter' : ''}`}
            onClick={() => setActiveTab('products')}
          >
            <div className="adm-kpi-top">
              <span className="adm-kpi-label">Sản phẩm thủ công</span>
              <div className="adm-kpi-icon mint">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                </svg>
              </div>
            </div>
            <div className="adm-kpi-value">{village.products_count}</div>
            <span className="adm-kpi-sub">
              Duyệt: <strong>{village.products_approved_count}</strong> · Chờ duyệt:{' '}
              <strong>{village.products_pending_count}</strong>
            </span>
          </button>

          <button
            type="button"
            className={`adm-vd-kpi-card clickable ${activeTab === 'workshops' ? 'active-filter' : ''}`}
            onClick={() => setActiveTab('workshops')}
          >
            <div className="adm-kpi-top">
              <span className="adm-kpi-label">Workshop trải nghiệm</span>
              <div className="adm-kpi-icon sage">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </div>
            </div>
            <div className="adm-kpi-value">{village.workshops_count}</div>
            <span className="adm-kpi-sub">
              Duyệt: <strong>{village.workshops_approved_count}</strong> · Chờ duyệt:{' '}
              <strong>{village.workshops_pending_count}</strong>
            </span>
          </button>

          <button
            type="button"
            className={`adm-vd-kpi-card clickable ${activeTab === 'artisans' ? 'active-filter' : ''}`}
            onClick={() => setActiveTab('artisans')}
          >
            <div className="adm-kpi-top">
              <span className="adm-kpi-label">Nghệ nhân &amp; Đánh giá</span>
              <div className="adm-kpi-icon mint">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                </svg>
              </div>
            </div>
            <div className="adm-kpi-value">{village.artisans_count}</div>
            <span className="adm-kpi-sub">
              ★ <strong>{metrics?.avg_rating ? metrics.avg_rating.toFixed(1) : '0.0'}</strong> (
              {metrics?.reviews_count ?? 0} đánh giá) · {village.stories_count} câu chuyện
            </span>
          </button>
        </section>
      )}

      {/* 4. Full-Width Tabbed Workspace */}
      <section className="adm-panel">
        <div className="adm-vd-tabs-bar" role="tablist" aria-label="Chi tiết thông tin làng nghề">
          {(
            [
              { key: 'overview', label: 'Hồ sơ & Di sản' },
              { key: 'products', label: 'Sản phẩm', count: products.length },
              { key: 'workshops', label: 'Workshop', count: workshops.length },
              { key: 'artisans', label: 'Nghệ nhân', count: artisans.length },
              { key: 'stories', label: 'Câu chuyện', count: stories.length },
              ...(!isPending
                ? [{ key: 'transactions' as DetailTab, label: 'Giao dịch gần đây', count: transactions.length }]
                : []),
            ] as Array<{ key: DetailTab; label: string; count?: number }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              className={`adm-vd-tab ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => setActiveTab(t.key)}
            >
              <span>{t.label}</span>
              {t.count !== undefined && <span className="adm-vd-tab-count">{t.count}</span>}
            </button>
          ))}
        </div>

        {/* ================= TAB 1: OVERVIEW & HERITAGE ================= */}
        {activeTab === 'overview' && (
          <div className="adm-vd-tab-body">
            <div className="adm-vd-two-col">
              {/* Left Column: Heritage & Story Info */}
              <div className="adm-vd-info-card">
                <h3 className="adm-vd-card-title">Giá trị di sản &amp; Giới thiệu</h3>
                {detail?.about_headline && (
                  <div className="adm-vd-headline-quote">{detail.about_headline}</div>
                )}
                <p className="adm-vd-desc">
                  {village.description || 'Làng nghề chưa cập nhật bài giới thiệu chi tiết.'}
                </p>

                <div className="adm-vd-kv-list">
                  <div className="adm-vd-kv">
                    <span>Nghề truyền thống chính</span>
                    <strong>{detail?.craft_specialty || 'Chưa cập nhật'}</strong>
                    {detail?.craft_specialty_note && <p>{detail.craft_specialty_note}</p>}
                  </div>
                  <div className="adm-vd-kv">
                    <span>Nét đặc trưng tiêu biểu</span>
                    <strong>{detail?.signature_feature || 'Chưa cập nhật'}</strong>
                    {detail?.signature_feature_note && <p>{detail.signature_feature_note}</p>}
                  </div>
                  <div className="adm-vd-kv">
                    <span>Điểm nhấn vị trí</span>
                    <strong>{detail?.location_highlight || 'Chưa cập nhật'}</strong>
                  </div>
                  <div className="adm-vd-kv">
                    <span>Ngày gửi hồ sơ · Cập nhật cuối</span>
                    <strong>
                      {formatDateTimeVN(village.created_at)} · {formatDateVN(village.updated_at)}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Right Column: Visitor Guide & Manager Info */}
              <div className="adm-vd-info-card">
                <h3 className="adm-vd-card-title">Thông tin tham quan &amp; Tài khoản đại diện</h3>

                <div className="adm-vd-kv-list">
                  <div className="adm-vd-kv">
                    <span>Địa chỉ đầy đủ</span>
                    <strong>
                      {[village.address, village.district, village.province]
                        .filter(Boolean)
                        .join(', ') || 'Chưa cập nhật'}
                    </strong>
                  </div>
                  <div className="adm-vd-kv">
                    <span>Giờ mở cửa · Thời điểm lý tưởng</span>
                    <strong>
                      {detail?.opening_hours || 'Chưa cập nhật'}
                      {detail?.best_visit_time ? ` · ${detail.best_visit_time}` : ''}
                    </strong>
                  </div>
                  <div className="adm-vd-kv">
                    <span>Địa danh lân cận</span>
                    <strong>{detail?.nearby_landmarks || 'Chưa cập nhật'}</strong>
                  </div>
                  <div className="adm-vd-kv">
                    <span>Hướng dẫn di chuyển</span>
                    <p style={{ marginTop: 3 }}>
                      {detail?.travel_guide || 'Chưa có hướng dẫn di chuyển.'}
                    </p>
                  </div>
                </div>

                <div className="adm-vd-mgr-box">
                  <div className="adm-vd-mgr-box-head">Tài khoản quản lý làng nghề</div>
                  {village.manager_user ? (
                    <div className="adm-vd-mgr-box-grid">
                      <div>
                        <span>Họ và tên</span>
                        <strong>{village.manager_user.full_name}</strong>
                      </div>
                      <div>
                        <span>Email đăng nhập</span>
                        <strong>{village.manager_user.email}</strong>
                      </div>
                      <div>
                        <span>Số điện thoại</span>
                        <strong>{village.manager_user.phone || 'Chưa cập nhật'}</strong>
                      </div>
                      <div>
                        <span>Đăng nhập gần nhất</span>
                        <strong>{formatDateTimeVN(village.manager_user.last_login)}</strong>
                      </div>
                    </div>
                  ) : (
                    <div className="adm-vd-mgr-empty">
                      Làng nghề này hiện chưa liên kết tài khoản quản lý.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Performance Breakdown Strip (only for non-pending villages) */}
            {!isPending && !isRejected && metrics && (
              <div className="adm-vd-perf-grid">
                <div className="adm-vd-perf-card">
                  <div className="adm-vd-perf-head">
                    <h4>Hiệu suất Đơn hàng sản phẩm</h4>
                    <strong>{formatVND(metrics.orders_revenue)}</strong>
                  </div>
                  <div className="adm-vd-perf-stats">
                    <div>
                      <span>Tổng đơn</span>
                      <strong>{metrics.orders_total}</strong>
                    </div>
                    <div>
                      <span>Hoàn tất</span>
                      <strong className="pos">{metrics.orders_completed}</strong>
                    </div>
                    <div>
                      <span>Đang xử lý</span>
                      <strong>{metrics.orders_pending}</strong>
                    </div>
                    <div>
                      <span>Đã hủy</span>
                      <strong className="neg">{metrics.orders_cancelled}</strong>
                    </div>
                  </div>
                </div>

                <div className="adm-vd-perf-card">
                  <div className="adm-vd-perf-head">
                    <h4>Hiệu suất Đặt lịch Workshop</h4>
                    <strong>{formatVND(metrics.bookings_revenue)}</strong>
                  </div>
                  <div className="adm-vd-perf-stats">
                    <div>
                      <span>Tổng lượt đặt</span>
                      <strong>{metrics.bookings_total}</strong>
                    </div>
                    <div>
                      <span>Đã xác nhận</span>
                      <strong className="pos">{metrics.bookings_confirmed}</strong>
                    </div>
                    <div>
                      <span>Hủy / Vắng</span>
                      <strong className="neg">{metrics.bookings_cancelled}</strong>
                    </div>
                    <div>
                      <span>Đã hoàn tiền</span>
                      <strong className="clay">{formatVND(metrics.refunded_total)}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: PRODUCTS ================= */}
        {activeTab === 'products' && (
          <>
            <div className="adm-vd-subtoolbar">
              <div className="adm-vlg-pills-group">
                {[
                  { key: 'ALL', label: `Tất cả (${products.length})` },
                  {
                    key: 'APPROVED',
                    label: `Đã duyệt (${products.filter((p) => p.status === 'APPROVED').length})`,
                  },
                  {
                    key: 'PENDING',
                    label: `Chờ duyệt (${products.filter((p) => p.status === 'PENDING').length})`,
                  },
                  {
                    key: 'REJECTED',
                    label: `Từ chối (${products.filter((p) => p.status === 'REJECTED').length})`,
                  },
                ].map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    className={`adm-vlg-pill ${prodStatusFilter === pill.key ? 'active' : ''}`}
                    onClick={() => setProdStatusFilter(pill.key)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <span className="adm-vlg-result-count">
                Hiển thị <strong>{filteredProducts.length}</strong> sản phẩm
              </span>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
                <strong style={{ color: '#002720' }}>Không có sản phẩm nào trong mục này</strong>
                <span>Làng nghề chưa đăng tải sản phẩm thuộc trạng thái đang chọn.</span>
              </div>
            ) : (
              <div className="adm-table-scroll">
                <table className="adm-vlg-table">
                  <colgroup>
                    <col style={{ width: '38%' }} />
                    <col style={{ width: '18%' }} />
                    <col style={{ width: '16%' }} />
                    <col style={{ width: '14%' }} />
                    <col style={{ width: '14%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="col-left">Sản phẩm</th>
                      <th className="col-left">Nghệ nhân</th>
                      <th className="col-center">Giá &amp; Biến thể</th>
                      <th className="col-center">Trạng thái</th>
                      <th className="col-right">Ngày đăng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((p) => {
                      const pSt = LISTING_STATUS_META[p.status] || {
                        label: p.status,
                        cls: 'neutral',
                      };
                      return (
                        <tr key={p.product_id}>
                          <td className="col-left">
                            <div className="adm-vlg-identity">
                              <div className="adm-vlg-thumb">
                                {p.cover_image_url ? (
                                  <img src={p.cover_image_url} alt={p.product_name} />
                                ) : (
                                  <span>{getInitials(p.product_name)}</span>
                                )}
                              </div>
                              <div className="adm-vlg-id-meta">
                                <span className="adm-vlg-name" title={p.product_name}>
                                  {p.product_name}
                                </span>
                                {p.category_name && (
                                  <span className="adm-vlg-loc">{p.category_name}</span>
                                )}
                                {p.moderation_note && (
                                  <span className="adm-vd-mod-note" title={p.moderation_note}>
                                    Ghi chú duyệt: {p.moderation_note}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="col-left">
                            <span className="adm-vd-plain-text">
                              {p.artisan_name || 'Chưa gắn nghệ nhân'}
                            </span>
                          </td>
                          <td className="col-center">
                            <div className="adm-vlg-scale-cell">
                              <span className="adm-vlg-rev-line">{formatVND(p.base_price)}</span>
                              <span className="adm-vlg-loc">{p.variants_count} phân loại</span>
                            </div>
                          </td>
                          <td className="col-center">
                            <span className={`adm-badge-pill ${pSt.cls}`}>{pSt.label}</span>
                          </td>
                          <td className="col-right">
                            <span className="adm-vlg-date-val">{formatDateVN(p.created_at)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 3: WORKSHOPS ================= */}
        {activeTab === 'workshops' && (
          <>
            <div className="adm-vd-subtoolbar">
              <div className="adm-vlg-pills-group">
                {[
                  { key: 'ALL', label: `Tất cả (${workshops.length})` },
                  {
                    key: 'APPROVED',
                    label: `Đã duyệt (${workshops.filter((w) => w.status === 'APPROVED').length})`,
                  },
                  {
                    key: 'PENDING',
                    label: `Chờ duyệt (${workshops.filter((w) => w.status === 'PENDING').length})`,
                  },
                  {
                    key: 'REJECTED',
                    label: `Từ chối (${workshops.filter((w) => w.status === 'REJECTED').length})`,
                  },
                ].map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    className={`adm-vlg-pill ${wsStatusFilter === pill.key ? 'active' : ''}`}
                    onClick={() => setWsStatusFilter(pill.key)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <span className="adm-vlg-result-count">
                Hiển thị <strong>{filteredWorkshops.length}</strong> workshop
              </span>
            </div>

            {filteredWorkshops.length === 0 ? (
              <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
                <strong style={{ color: '#002720' }}>Không có workshop nào trong mục này</strong>
                <span>Làng nghề chưa có buổi trải nghiệm workshop thuộc trạng thái đang chọn.</span>
              </div>
            ) : (
              <div className="adm-table-scroll">
                <table className="adm-vlg-table">
                  <colgroup>
                    <col style={{ width: '38%' }} />
                    <col style={{ width: '18%' }} />
                    <col style={{ width: '15%' }} />
                    <col style={{ width: '15%' }} />
                    <col style={{ width: '14%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="col-left">Workshop trải nghiệm</th>
                      <th className="col-left">Nghệ nhân &amp; Thời lượng</th>
                      <th className="col-center">Giá / khách</th>
                      <th className="col-center">Lịch tổ chức</th>
                      <th className="col-right">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWorkshops.map((w) => {
                      const wSt = LISTING_STATUS_META[w.status] || {
                        label: w.status,
                        cls: 'neutral',
                      };
                      return (
                        <tr key={w.workshop_id}>
                          <td className="col-left">
                            <div className="adm-vlg-identity">
                              <div className="adm-vlg-thumb">
                                {w.cover_image_url ? (
                                  <img src={w.cover_image_url} alt={w.workshop_name} />
                                ) : (
                                  <span>{getInitials(w.workshop_name)}</span>
                                )}
                              </div>
                              <div className="adm-vlg-id-meta">
                                <span className="adm-vlg-name" title={w.workshop_name}>
                                  {w.workshop_name}
                                </span>
                                <span className="adm-vlg-loc" title={w.location_address}>
                                  {w.category_name ? `${w.category_name} · ` : ''}
                                  {w.location_address}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="col-left">
                            <div className="adm-vlg-mgr-meta">
                              <span className="adm-vlg-mgr-name">
                                {w.artisan_name || 'Nghệ nhân làng nghề'}
                              </span>
                              <span className="adm-vlg-mgr-email">
                                {w.duration_minutes} phút · tối thiểu {w.min_participants} khách
                              </span>
                            </div>
                          </td>
                          <td className="col-center">
                            <span className="adm-vlg-rev-line">
                              {formatVND(w.price_per_person)}
                            </span>
                          </td>
                          <td className="col-center">
                            <div className="adm-vlg-scale-cell">
                              <span className="adm-vlg-scale-line">
                                <strong>{w.open_sessions_count}</strong> mở / {w.sessions_count} buổi
                              </span>
                            </div>
                          </td>
                          <td className="col-right">
                            <span className={`adm-badge-pill ${wSt.cls}`}>{wSt.label}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 4: ARTISANS ================= */}
        {activeTab === 'artisans' && (
          <div className="adm-vd-tab-body">
            {artisans.length === 0 ? (
              <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
                <strong style={{ color: '#002720' }}>Chưa có hồ sơ nghệ nhân nào</strong>
                <span>Làng nghề này hiện chưa đăng tải hồ sơ nghệ nhân tiêu biểu.</span>
              </div>
            ) : (
              <div className="adm-vd-artisan-grid">
                {artisans.map((art) => {
                  const aSt = LISTING_STATUS_META[art.verification_status] || {
                    label: art.verification_status,
                    cls: 'neutral',
                  };
                  return (
                    <article key={art.artisan_id} className="adm-vd-artisan-card">
                      <div className="adm-vd-artisan-head">
                        <div className="adm-vd-artisan-avatar">
                          {art.avatar_url ? (
                            <img src={art.avatar_url} alt={art.display_name} />
                          ) : (
                            getInitials(art.display_name)
                          )}
                        </div>
                        <div className="adm-vd-artisan-meta">
                          <h4>{art.display_name}</h4>
                          <span>{art.experience_years} năm kinh nghiệm chế tác</span>
                        </div>
                        <span className={`adm-badge-pill ${aSt.cls}`}>{aSt.label}</span>
                      </div>
                      <p className="adm-vd-artisan-bio">
                        {art.bio || 'Chưa có tiểu sử chi tiết của nghệ nhân.'}
                      </p>
                      {art.verification_note && (
                        <div className="adm-vd-artisan-note">
                          Ghi chú xác minh: {art.verification_note}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 5: STORIES ================= */}
        {activeTab === 'stories' && (
          <div className="adm-vd-tab-body">
            {stories.length === 0 ? (
              <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
                <strong style={{ color: '#002720' }}>Chưa có câu chuyện làng nghề nào</strong>
                <span>Làng nghề này hiện chưa xuất bản bài viết câu chuyện di sản.</span>
              </div>
            ) : (
              <div className="adm-vd-story-list">
                {stories.map((story) => {
                  const sSt = LISTING_STATUS_META[story.status] || {
                    label: story.status,
                    cls: 'neutral',
                  };
                  return (
                    <article key={story.story_id} className="adm-vd-story-card">
                      <div className="adm-vd-story-thumb">
                        {story.cover_image_url ? (
                          <img src={story.cover_image_url} alt={story.title} />
                        ) : (
                          <span>{getInitials(story.title)}</span>
                        )}
                      </div>
                      <div className="adm-vd-story-body">
                        <div className="adm-vd-story-top">
                          <h4>{story.title}</h4>
                          <span className={`adm-badge-pill ${sSt.cls}`}>{sSt.label}</span>
                        </div>
                        {story.summary && <p className="adm-vd-story-summary">{story.summary}</p>}
                        <div className="adm-vd-story-foot-row">
                          <div className="adm-vd-story-foot">
                            {story.artisan_name && <span>Nghệ nhân: {story.artisan_name}</span>}
                            <span>Ngày tạo: {formatDateVN(story.created_at)}</span>
                            {story.published_at && (
                              <span>Xuất bản: {formatDateVN(story.published_at)}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="adm-vlg-detail-btn"
                            onClick={() => setReadingStory(story)}
                          >
                            <span>Đọc câu chuyện</span>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                              <polyline points="9 18 15 12 9 6" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 6: RECENT TRANSACTIONS ================= */}
        {activeTab === 'transactions' && (
          <>
            {transactions.length === 0 ? (
              <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
                <strong style={{ color: '#002720' }}>Chưa có giao dịch phát sinh</strong>
                <span>Các đơn hàng sản phẩm và lượt đặt workshop gần đây của làng nghề sẽ hiển thị tại đây.</span>
              </div>
            ) : (
              <div className="adm-table-scroll">
                <table className="adm-vlg-table">
                  <colgroup>
                    <col style={{ width: '19%' }} />
                    <col style={{ width: '24%' }} />
                    <col style={{ width: '25%' }} />
                    <col style={{ width: '16%' }} />
                    <col style={{ width: '16%' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="col-left">Mã &amp; Loại</th>
                      <th className="col-left">Khách hàng</th>
                      <th className="col-left">Nội dung</th>
                      <th className="col-center">Giá trị</th>
                      <th className="col-right">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((tx) => {
                      const txSt = LISTING_STATUS_META[tx.status] || {
                        label: tx.status,
                        cls: 'neutral',
                      };
                      return (
                        <tr key={tx.id}>
                          <td className="col-left">
                            <div className="adm-vlg-id-meta">
                              <span
                                className={`adm-type-tag ${
                                  tx.type === 'WORKSHOP' ? 'workshop' : 'order'
                                }`}
                                style={{ width: 'fit-content' }}
                              >
                                {tx.type === 'WORKSHOP' ? 'Workshop' : 'Đơn hàng'}
                              </span>
                              <span className="adm-vlg-loc">#{tx.code}</span>
                            </div>
                          </td>
                          <td className="col-left">
                            <div className="adm-vlg-mgr-meta">
                              <span className="adm-vlg-mgr-name">{tx.customer_name}</span>
                              {tx.customer_email && (
                                <span className="adm-vlg-mgr-email">{tx.customer_email}</span>
                              )}
                            </div>
                          </td>
                          <td className="col-left">
                            <span className="adm-vd-plain-text" title={tx.title}>
                              {tx.title}
                            </span>
                          </td>
                          <td className="col-center">
                            <span className="adm-vlg-rev-line">{formatVND(tx.amount)}</span>
                          </td>
                          <td className="col-right">
                            <div className="adm-vd-tx-right">
                              <span className={`adm-badge-pill ${txSt.cls}`}>{txSt.label}</span>
                              <span className="adm-vlg-loc">{formatDateVN(tx.created_at)}</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/* Story Reader Modal */}
      <Modal
        isOpen={Boolean(readingStory)}
        onClose={() => setReadingStory(null)}
        title="Nội dung câu chuyện làng nghề"
        maxWidth="740px"
      >
        {readingStory && (() => {
          const sSt = LISTING_STATUS_META[readingStory.status] || {
            label: readingStory.status,
            cls: 'neutral',
          };
          return (
            <div className="adm-vd-story-reader">
              {readingStory.cover_image_url && (
                <div className="adm-vd-reader-cover">
                  <img src={readingStory.cover_image_url} alt={readingStory.title} />
                </div>
              )}

              <div className="adm-vd-reader-meta">
                <span className={`adm-badge-pill ${sSt.cls}`}>{sSt.label}</span>
                <span>
                  Làng nghề: <strong>{village.village_name}</strong>
                </span>
                {readingStory.artisan_name && (
                  <span>
                    · Nghệ nhân: <strong>{readingStory.artisan_name}</strong>
                  </span>
                )}
                <span>· {formatDateVN(readingStory.published_at || readingStory.created_at)}</span>
              </div>

              <h3 className="adm-vd-reader-title">{readingStory.title}</h3>

              {readingStory.summary && (
                <div className="adm-vd-headline-quote">{readingStory.summary}</div>
              )}

              <div className="adm-vd-reader-content">
                {readingStory.content?.trim() || 'Câu chuyện này hiện chưa có nội dung chi tiết.'}
              </div>

              <div className="adm-vlg-form-footer">
                <button
                  type="button"
                  className="adm-vlg-btn ghost"
                  onClick={() => setReadingStory(null)}
                >
                  Đóng
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Confirm Status / Approval Modal */}
      <Modal
        isOpen={Boolean(confirmNextStatus)}
        onClose={() => !isUpdatingStatus && setConfirmNextStatus(null)}
        title={
          confirmNextStatus === 'REJECTED'
            ? 'Xác nhận từ chối hồ sơ Làng nghề'
            : confirmNextStatus === 'INACTIVE'
              ? 'Xác nhận tạm dừng hiển thị Làng nghề'
              : isPending || isRejected
                ? 'Xác nhận phê duyệt Làng nghề'
                : 'Xác nhận kích hoạt Làng nghề'
        }
        maxWidth="480px"
      >
        {confirmNextStatus && (
          <div className="adm-vlg-confirm-box">
            <p className="adm-vlg-confirm-text">
              {confirmNextStatus === 'REJECTED' ? (
                <>
                  Bạn xác nhận <strong>từ chối</strong> hồ sơ làng nghề{' '}
                  <strong>{village.village_name}</strong> với lý do:{' '}
                  <em>“{moderationNote.trim()}”</em>? Đại diện làng nghề sẽ nhận được thông báo để chỉnh sửa và gửi duyệt lại.
                </>
              ) : confirmNextStatus === 'INACTIVE' ? (
                <>
                  Làng nghề <strong>{village.village_name}</strong> sẽ chuyển sang trạng thái{' '}
                  <strong>Tạm dừng</strong> và tạm ẩn khỏi trang Khám phá công khai. Toàn bộ sản phẩm, workshop và lịch sử giao dịch vẫn được bảo toàn.
                </>
              ) : isPending || isRejected ? (
                <>
                  Bạn xác nhận <strong>phê duyệt</strong> làng nghề{' '}
                  <strong>{village.village_name}</strong> ({village.province})? Làng nghề sẽ chuyển sang trạng thái{' '}
                  <strong>Đang hoạt động</strong>, hiển thị công khai và gửi thông báo tới đại diện làng nghề.
                </>
              ) : (
                <>
                  Làng nghề <strong>{village.village_name}</strong> sẽ được kích hoạt trở lại trạng thái{' '}
                  <strong>Đang hoạt động</strong> và hiển thị công khai trên LocalCraft.
                </>
              )}
            </p>
            <div className="adm-vlg-confirm-actions">
              <button
                type="button"
                className="adm-vlg-btn ghost"
                disabled={isUpdatingStatus}
                onClick={() => setConfirmNextStatus(null)}
              >
                Quay lại
              </button>
              <button
                type="button"
                className={`adm-vlg-btn ${
                  confirmNextStatus === 'ACTIVE' ? 'primary' : 'clay'
                }`}
                disabled={isUpdatingStatus}
                onClick={handleConfirmStatusUpdate}
              >
                {isUpdatingStatus
                  ? 'Đang xử lý...'
                  : confirmNextStatus === 'REJECTED'
                    ? 'Xác nhận từ chối'
                    : confirmNextStatus === 'INACTIVE'
                      ? 'Xác nhận tạm dừng'
                      : isPending || isRejected
                        ? 'Xác nhận phê duyệt'
                        : 'Xác nhận kích hoạt'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default AdminVillageDetailScreen;
