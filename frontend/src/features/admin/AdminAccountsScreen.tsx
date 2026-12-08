import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import {
  AdminUserDetailDto,
  AdminUserDto,
  AdminUserStatusCode,
  AdminUsersSummaryDto,
  adminApi,
} from '@/services/api';

interface AdminAccountsScreenProps {
  currentAdminEmail?: string;
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
  onOpenSupportRequest?: (requestId: number) => void;
}

type RoleFilter = 'ALL' | 'TOURIST' | 'CRAFT_VILLAGE';
type StatusFilter = 'ALL' | AdminUserStatusCode;
type SortKey = 'newest' | 'last_login' | 'name_asc' | 'oldest';

const PAGE_SIZE = 8;

const STATUS_META: Record<AdminUserStatusCode, { label: string; cls: string }> = {
  ACTIVE: { label: 'Hoạt động', cls: 'active' },
  INACTIVE: { label: 'Chưa kích hoạt', cls: 'inactive' },
  SUSPENDED: { label: 'Đã khóa', cls: 'suspended' },
};

const GENDER_LABEL: Record<string, string> = {
  MALE: 'Nam',
  FEMALE: 'Nữ',
  OTHER: 'Khác',
};

const SEVERITY_META: Record<'HIGH' | 'MEDIUM' | 'LOW', { label: string; cls: string }> = {
  HIGH: { label: 'Mức cao', cls: 'high' },
  MEDIUM: { label: 'Trung bình', cls: 'medium' },
  LOW: { label: 'Lưu ý', cls: 'low' },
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

const formatRelativeLogin = (iso?: string | null): string => {
  if (!iso) return 'Chưa đăng nhập';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return '—';
  if (ms < 60_000) return 'Vừa truy cập';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  return formatDateVN(iso);
};

const getInitials = (name?: string, email?: string): string => {
  const src = (name || email || 'U').trim();
  const parts = src.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const AdminAccountsScreen: React.FC<AdminAccountsScreenProps> = ({
  onDataChanged,
  onShowToast,
  onOpenSupportRequest,
}) => {
  const [summary, setSummary] = useState<AdminUsersSummaryDto | null>(null);
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [ordering, setOrdering] = useState<SortKey>('newest');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Rich Detail Modal & Lock Confirmation Modal
  const [selectedUserBase, setSelectedUserBase] = useState<AdminUserDto | null>(null);
  const [userDetail, setUserDetail] = useState<AdminUserDetailDto | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);

  const [statusConfirmTarget, setStatusConfirmTarget] = useState<{
    user: AdminUserDto;
    nextStatus: AdminUserStatusCode;
  } | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);

  // Debounce search input cleanly
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchUsers = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await adminApi.getUsers({
        search: debouncedSearch,
        role: roleFilter,
        status: statusFilter,
        ordering,
      });
      if (res.success && res.data) {
        setSummary(res.data.summary);
        setUsers(res.data.users.filter((u) => u.role_code !== 'ADMIN'));
      } else {
        setLoadError(res.message || 'Không thể tải danh sách tài khoản.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Lỗi kết nối khi tải danh sách tài khoản.');
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, roleFilter, statusFilter, ordering]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleOpenDetailModal = async (u: AdminUserDto) => {
    setSelectedUserBase(u);
    setUserDetail(null);
    setIsLoadingDetail(true);
    try {
      const res = await adminApi.getUserDetail(u.user_id);
      if (res.success && res.data) {
        setUserDetail(res.data);
      }
    } catch {
      // keep base info visible even if extra detail fails
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleCloseDetailModal = () => {
    setSelectedUserBase(null);
    setUserDetail(null);
  };

  const totalPages = Math.max(1, Math.ceil(users.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const pagedUsers = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return users.slice(start, start + PAGE_SIZE);
  }, [users, safePage]);

  const handleConfirmStatusChange = async () => {
    if (!statusConfirmTarget || isUpdatingStatus) return;
    const { user, nextStatus } = statusConfirmTarget;
    setIsUpdatingStatus(true);
    try {
      const res = await adminApi.updateUser(user.user_id, { status: nextStatus });
      if (res.success && res.data) {
        onShowToast(
          nextStatus === 'SUSPENDED'
            ? `Đã khóa tài khoản ${user.full_name} và thu hồi phiên đăng nhập.`
            : `Đã mở khóa kích hoạt tài khoản ${user.full_name}.`
        );
        setStatusConfirmTarget(null);
        if (selectedUserBase && selectedUserBase.user_id === user.user_id) {
          setSelectedUserBase(res.data);
          setUserDetail((prev) => (prev ? { ...prev, status: res.data.status } : prev));
        }
        await fetchUsers();
        onDataChanged();
      } else {
        onShowToast(res.message || 'Không thể cập nhật trạng thái tài khoản.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể cập nhật trạng thái tài khoản.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const hasFilters = Boolean(searchInput.trim()) || roleFilter !== 'ALL' || statusFilter !== 'ALL';

  const resetAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
    setOrdering('newest');
    setCurrentPage(1);
  };

  const activeModalUser = userDetail || selectedUserBase;

  return (
    <div className="adm-acc-wrap">
      {/* 1. 4-Column Interactive Summary Strip */}
      <section className="adm-acc-kpi-grid" aria-label="Tổng quan tài khoản người dùng">
        <button
          type="button"
          className={`adm-acc-kpi-card ${roleFilter === 'ALL' && statusFilter === 'ALL' ? 'active-filter' : ''}`}
          onClick={resetAllFilters}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng tài khoản</span>
            <div className="adm-kpi-icon mint">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{(summary?.total ?? 0).toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">
            Mới trong 30 ngày: <strong>+{summary?.new_30d ?? 0}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`adm-acc-kpi-card ${statusFilter === 'ACTIVE' ? 'active-filter' : ''}`}
          onClick={() => {
            setStatusFilter(statusFilter === 'ACTIVE' ? 'ALL' : 'ACTIVE');
            setCurrentPage(1);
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
          <div className="adm-kpi-value">{(summary?.active ?? 0).toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">
            Chưa kích hoạt: <strong>{summary?.inactive ?? 0}</strong>
          </span>
        </button>

        <button
          type="button"
          className={`adm-acc-kpi-card ${statusFilter === 'SUSPENDED' ? 'active-filter' : ''}`}
          onClick={() => {
            setStatusFilter(statusFilter === 'SUSPENDED' ? 'ALL' : 'SUSPENDED');
            setCurrentPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tài khoản bị khóa</span>
            <div className="adm-kpi-icon clay">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
          </div>
          <div
            className="adm-kpi-value"
            style={{ color: (summary?.suspended || 0) > 0 ? '#984628' : '#1c1c18' }}
          >
            {(summary?.suspended ?? 0).toLocaleString('vi-VN')}
          </div>
          <span className="adm-kpi-sub">
            {(summary?.suspended || 0) > 0 ? 'Bấm để lọc danh sách đã khóa' : 'Không có tài khoản bị khóa'}
          </span>
        </button>

        <button
          type="button"
          className={`adm-acc-kpi-card ${roleFilter === 'CRAFT_VILLAGE' ? 'active-filter' : ''}`}
          onClick={() => {
            setRoleFilter(roleFilter === 'CRAFT_VILLAGE' ? 'ALL' : 'CRAFT_VILLAGE');
            setCurrentPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Đối tác Làng nghề</span>
            <div className="adm-kpi-icon mint">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{(summary?.craft_villages ?? 0).toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">
            Du khách: <strong>{summary?.tourists ?? 0}</strong> tài khoản
          </span>
        </button>
      </section>

      {/* 2. Main Accounts Panel */}
      <section className="adm-panel">
        {/* Search & Filter Toolbar */}
        <div className="adm-acc-toolbar">
          <div className="adm-acc-toolbar-top">
            <div className="adm-acc-search-wrap">
              <span className="adm-acc-search-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                type="text"
                className="adm-acc-search-input"
                placeholder="Tìm theo họ tên, email hoặc số điện thoại..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              {searchInput && (
                <button
                  type="button"
                  className="adm-acc-search-clear"
                  aria-label="Xóa từ khóa"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                    setCurrentPage(1);
                  }}
                >
                  ×
                </button>
              )}
            </div>

            <div className="adm-acc-selects">
              <select
                className="adm-acc-select"
                aria-label="Lọc theo trạng thái"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setCurrentPage(1);
                }}
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="INACTIVE">Chưa kích hoạt</option>
                <option value="SUSPENDED">Đã khóa</option>
              </select>

              <select
                className="adm-acc-select"
                aria-label="Sắp xếp danh sách"
                value={ordering}
                onChange={(e) => {
                  setOrdering(e.target.value as SortKey);
                  setCurrentPage(1);
                }}
              >
                <option value="newest">Mới đăng ký nhất</option>
                <option value="last_login">Đăng nhập gần nhất</option>
                <option value="name_asc">Tên A → Z</option>
                <option value="oldest">Tham gia lâu nhất</option>
              </select>

              {hasFilters && (
                <button type="button" className="adm-act-btn outline" onClick={resetAllFilters}>
                  Xóa bộ lọc
                </button>
              )}
            </div>
          </div>

          <div className="adm-acc-pills-row">
            <div className="adm-acc-role-pills" role="tablist" aria-label="Lọc theo vai trò">
              {(
                [
                  { key: 'ALL', label: `Tất cả (${summary?.total ?? 0})` },
                  { key: 'TOURIST', label: `Du khách (${summary?.tourists ?? 0})` },
                  { key: 'CRAFT_VILLAGE', label: `Làng nghề (${summary?.craft_villages ?? 0})` },
                ] as Array<{ key: RoleFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  role="tab"
                  aria-selected={roleFilter === pill.key}
                  className={`adm-acc-pill ${roleFilter === pill.key ? 'active' : ''}`}
                  onClick={() => {
                    setRoleFilter(pill.key);
                    setCurrentPage(1);
                  }}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <span className="adm-acc-result-count">
              Hiển thị <strong>{users.length}</strong> tài khoản phù hợp
            </span>
          </div>
        </div>

        {/* Table Body (5 Balanced Columns, Only "Xem chi tiết" in Action Column) */}
        {isLoading ? (
          <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
            Đang tải danh sách tài khoản từ hệ thống...
          </div>
        ) : loadError ? (
          <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
            <strong style={{ color: '#984628' }}>Không thể tải dữ liệu</strong>
            <span>{loadError}</span>
            <button type="button" className="adm-act-btn primary" onClick={fetchUsers}>
              Thử lại
            </button>
          </div>
        ) : users.length === 0 ? (
          <div className="adm-empty-box" style={{ padding: '48px 24px' }}>
            <strong style={{ color: '#002720' }}>Không tìm thấy tài khoản nào phù hợp</strong>
            <span>Hãy thử đổi từ khóa tìm kiếm hoặc nới lỏng bộ lọc vai trò / trạng thái.</span>
            {hasFilters && (
              <button type="button" className="adm-act-btn outline" onClick={resetAllFilters}>
                Đặt lại bộ lọc
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="adm-table-scroll">
              <table className="adm-acc-table">
                <colgroup>
                  <col style={{ width: '40%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '15%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="col-left">Tài khoản</th>
                    <th className="col-center">Vai trò</th>
                    <th className="col-center">Trạng thái</th>
                    <th className="col-center">Ngày tham gia</th>
                    <th className="col-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedUsers.map((u) => {
                    const st = STATUS_META[u.status] || STATUS_META.ACTIVE;
                    const roleClass = (u.role_code || 'TOURIST').toLowerCase();

                    return (
                      <tr key={u.user_id}>
                        {/* 1. User Identity */}
                        <td className="col-left">
                          <div className="adm-acc-user-cell">
                            <div className="adm-acc-avatar">
                              {u.avatar_url ? (
                                <img src={u.avatar_url} alt={u.full_name} />
                              ) : (
                                getInitials(u.full_name, u.email)
                              )}
                            </div>
                            <div className="adm-acc-user-info">
                              <span className="adm-acc-name" title={u.full_name}>
                                {u.full_name || 'Chưa đặt tên'}
                              </span>
                              <span className="adm-acc-email" title={u.email}>
                                {u.email}
                              </span>
                              {u.phone && <span className="adm-acc-phone">{u.phone}</span>}
                            </div>
                          </div>
                        </td>

                        {/* 2. Role */}
                        <td className="col-center">
                          <span className={`adm-acc-role-badge ${roleClass}`}>{u.role_name}</span>
                        </td>

                        {/* 3. Status */}
                        <td className="col-center">
                          <span className={`adm-acc-status-pill ${st.cls}`}>
                            <span className="adm-acc-status-dot" />
                            <span>{st.label}</span>
                          </span>
                        </td>

                        {/* 4. Joined & Last Login */}
                        <td className="col-center">
                          <div className="adm-acc-date-cell">
                            <span>{formatDateVN(u.created_at)}</span>
                            <span className="adm-acc-activity-sub">
                              {formatRelativeLogin(u.last_login)}
                            </span>
                          </div>
                        </td>

                        {/* 5. Single Clear Action: Xem chi tiết */}
                        <td className="col-right">
                          <div className="adm-acc-actions">
                            <button
                              type="button"
                              className="adm-acc-btn view"
                              onClick={() => handleOpenDetailModal(u)}
                            >
                              <span>Xem chi tiết</span>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                                <polyline points="9 18 15 12 9 6" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="adm-acc-pagination-wrap">
              <Pagination
                currentPage={safePage}
                totalItems={users.length}
                pageSize={PAGE_SIZE}
                itemLabel="tài khoản"
                compact
                onPageChange={(page) => {
                  setCurrentPage(page);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>
          </>
        )}
      </section>

      {/* Modal 1: Rich Account Detail Modal (Activity + Full Info + Lock/Unlock Action) */}
      <Modal
        isOpen={Boolean(activeModalUser)}
        onClose={handleCloseDetailModal}
        title="Hồ sơ chi tiết tài khoản"
        maxWidth="720px"
      >
        {activeModalUser && (() => {
          const st = STATUS_META[activeModalUser.status] || STATUS_META.ACTIVE;
          const roleClass = (activeModalUser.role_code || 'TOURIST').toLowerCase();
          const detail = userDetail;

          return (
            <div className="adm-acc-detail-stack">
              {/* 1. Identity Header */}
              <div className="adm-acc-modal-hero">
                <div className="adm-acc-modal-hero-left">
                  <div className="adm-acc-avatar lg">
                    {activeModalUser.avatar_url ? (
                      <img src={activeModalUser.avatar_url} alt={activeModalUser.full_name} />
                    ) : (
                      getInitials(activeModalUser.full_name, activeModalUser.email)
                    )}
                  </div>
                  <div className="adm-acc-modal-user-meta">
                    <div className="adm-acc-name-row">
                      <span className="adm-acc-modal-user-name">
                        {activeModalUser.full_name || 'Chưa đặt tên'}
                      </span>
                      <span className="adm-acc-id-chip">
                        #USR-{String(activeModalUser.user_id).padStart(4, '0')}
                      </span>
                    </div>
                    <span className="adm-acc-modal-user-email">{activeModalUser.email}</span>
                    <div className="adm-acc-modal-badges">
                      <span className={`adm-acc-role-badge ${roleClass}`}>
                        {activeModalUser.role_name}
                      </span>
                      <span className={`adm-acc-status-pill ${st.cls}`}>
                        <span className="adm-acc-status-dot" />
                        <span>{st.label}</span>
                      </span>
                      <span
                        className={`adm-badge-pill ${
                          activeModalUser.email_verified ? 'positive' : 'neutral'
                        }`}
                      >
                        {activeModalUser.email_verified ? '✓ Email đã xác thực' : 'Chưa xác thực email'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Platform Activity Counters (Hidden for CRAFT_VILLAGE role) */}
              {activeModalUser.role_code !== 'CRAFT_VILLAGE' && (
                <div className="adm-acc-modal-section">
                  <div className="adm-acc-modal-sec-head">
                    <span className="adm-acc-modal-sec-title">Hoạt động trên nền tảng</span>
                    {detail && (
                      <span className="adm-acc-fav-pill">♥ {detail.favorites_count} mục yêu thích</span>
                    )}
                  </div>

                  <div className="adm-acc-stats-4">
                    <div className="adm-acc-stat-pill-box">
                      <div className="adm-acc-stat-pill-num">{activeModalUser.orders_count}</div>
                      <div className="adm-acc-stat-pill-lbl">Đơn hàng sản phẩm</div>
                    </div>
                    <div className="adm-acc-stat-pill-box">
                      <div className="adm-acc-stat-pill-num">{activeModalUser.bookings_count}</div>
                      <div className="adm-acc-stat-pill-lbl">Lượt đặt Workshop</div>
                    </div>
                    <div className="adm-acc-stat-pill-box">
                      <div className="adm-acc-stat-pill-num">{activeModalUser.reviews_count}</div>
                      <div className="adm-acc-stat-pill-lbl">Đánh giá đã gửi</div>
                    </div>
                    <div
                      className="adm-acc-stat-pill-box accent"
                      title={
                        detail?.spent_breakdown
                          ? `Đơn hàng: ${formatVND(detail.spent_breakdown.orders_spent)} · Workshop: ${formatVND(detail.spent_breakdown.bookings_spent)}${detail.spent_breakdown.refunded_total > 0 ? ` · Đã trừ hoàn tiền: ${formatVND(detail.spent_breakdown.refunded_total)}` : ''}`
                          : 'Tổng chi tiêu thực tế sau hoàn tiền'
                      }
                    >
                      <div className="adm-acc-stat-pill-num clay">
                        {detail ? formatVND(detail.total_spent) : '—'}
                      </div>
                      <div className="adm-acc-stat-pill-lbl">
                        Tổng chi tiêu thực
                        {detail?.spent_breakdown && detail.spent_breakdown.refunded_total > 0
                          ? ' (đã trừ hoàn)'
                          : ''}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Full Personal & Account Details */}
              <div className="adm-acc-modal-section">
                <div className="adm-acc-modal-sec-title">Thông tin cá nhân &amp; Tài khoản</div>
                <div className="adm-detail-grid">
                  <div className="adm-detail-cell">
                    <div className="adm-detail-key">Số điện thoại</div>
                    <div className="adm-detail-val">{activeModalUser.phone || 'Chưa cập nhật'}</div>
                  </div>
                  <div className="adm-detail-cell">
                    <div className="adm-detail-key">Giới tính · Ngày sinh</div>
                    <div className="adm-detail-val">
                      {GENDER_LABEL[activeModalUser.gender || 'OTHER'] || 'Khác'}
                      {activeModalUser.birth_date ? ` · ${formatDateVN(activeModalUser.birth_date)}` : ''}
                    </div>
                  </div>
                  <div className="adm-detail-cell">
                    <div className="adm-detail-key">Ngày đăng ký</div>
                    <div className="adm-detail-val">{formatDateTimeVN(activeModalUser.created_at)}</div>
                  </div>
                  <div className="adm-detail-cell">
                    <div className="adm-detail-key">Đăng nhập gần nhất</div>
                    <div className="adm-detail-val">{formatDateTimeVN(activeModalUser.last_login)}</div>
                  </div>
                </div>

                <div className="adm-detail-cell">
                  <div className="adm-detail-key">Địa chỉ liên hệ / giao hàng mặc định</div>
                  <div className="adm-detail-val">
                    {activeModalUser.address || 'Chưa cung cấp địa chỉ'}
                  </div>
                </div>
              </div>

              {/* 4. Craft Village Information (if applicable) */}
              {detail?.managed_village_info && (
                <div className="adm-acc-village-card">
                  <div className="adm-acc-modal-sec-title" style={{ color: '#002720' }}>
                    Làng nghề đại diện quản lý
                  </div>
                  <div className="adm-acc-village-row">
                    <div>
                      <strong>{detail.managed_village_info.village_name}</strong> ·{' '}
                      {detail.managed_village_info.province}
                    </div>
                    <span className="adm-badge-pill positive">
                      {detail.managed_village_info.products_count} sản phẩm ·{' '}
                      {detail.managed_village_info.workshops_count} workshop
                    </span>
                  </div>
                </div>
              )}

              {/* 5. Open Support Requests for this User (Direct Jump) */}
              <div className="adm-acc-modal-section">
                <div className="adm-acc-modal-sec-head">
                  <span className="adm-acc-modal-sec-title">Yêu cầu cần hỗ trợ</span>
                  {!isLoadingDetail && detail && (
                    <span
                      className={`adm-acc-sup-pill ${
                        (detail.pending_support_requests?.length || 0) > 0 ? 'has-open' : 'none'
                      }`}
                    >
                      {(detail.pending_support_requests?.length || 0) > 0
                        ? `${detail.pending_support_requests!.length} yêu cầu đang chờ`
                        : 'Không có yêu cầu chờ'}
                    </span>
                  )}
                </div>

                {isLoadingDetail ? (
                  <div className="adm-acc-recent-empty">Đang kiểm tra yêu cầu hỗ trợ...</div>
                ) : !detail || !detail.pending_support_requests || detail.pending_support_requests.length === 0 ? (
                  <div className="adm-acc-sup-empty">
                    <span>
                      Người dùng này hiện không có yêu cầu hỗ trợ nào cần xử lý.
                      {(detail?.total_support_requests_count || 0) > 0 && (
                        <> (Đã có {detail?.total_support_requests_count} yêu cầu trước đó đã hoàn tất.)</>
                      )}
                    </span>
                  </div>
                ) : (
                  <div className="adm-acc-sup-list">
                    {detail.pending_support_requests.map((sr) => (
                      <button
                        key={sr.request_id}
                        type="button"
                        className="adm-acc-sup-card"
                        onClick={() => {
                          handleCloseDetailModal();
                          onOpenSupportRequest?.(sr.request_id);
                        }}
                      >
                        <div className="adm-acc-sup-card-left">
                          <div className="adm-acc-sup-card-tags">
                            <span className="adm-acc-sup-code">{sr.ticket_code}</span>
                            <span className="adm-acc-sup-cat">{sr.category_label}</span>
                            <span
                              className={`adm-acc-sup-status ${
                                sr.status === 'IN_PROGRESS' ? 'progress' : 'pending'
                              }`}
                            >
                              {sr.status_label}
                            </span>
                          </div>
                          <div className="adm-acc-sup-subject">{sr.subject}</div>
                          {sr.requested_email && (
                            <div className="adm-acc-sup-email">
                              Đổi sang email mới: <strong>{sr.requested_email}</strong>
                            </div>
                          )}
                        </div>
                        <span className="adm-acc-sup-go">
                          <span>Đi tới xử lý</span>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <line x1="5" y1="12" x2="19" y2="12" />
                            <polyline points="12 5 19 12 12 19" />
                          </svg>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 6. Suspicious / Anomalous Activities */}
              <div className="adm-acc-modal-section">
                <div className="adm-acc-modal-sec-head">
                  <span className="adm-acc-modal-sec-title">Hoạt động đáng ngờ</span>
                  {!isLoadingDetail && detail && (
                    <span
                      className={`adm-acc-risk-pill ${
                        (detail.suspicious_activities?.length || 0) === 0
                          ? 'safe'
                          : detail.risk_level === 'HIGH'
                            ? 'high'
                            : 'medium'
                      }`}
                    >
                      {(detail.suspicious_activities?.length || 0) === 0
                        ? '✓ An toàn · Không có cảnh báo'
                        : `⚠ ${detail.suspicious_activities.length} dấu hiệu cần lưu ý`}
                    </span>
                  )}
                </div>

                {isLoadingDetail ? (
                  <div className="adm-acc-recent-empty">Đang rà soát hoạt động bất thường...</div>
                ) : !detail || !detail.suspicious_activities || detail.suspicious_activities.length === 0 ? (
                  <div className="adm-acc-susp-safe">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <polyline points="9 12 11 14 15 10" />
                    </svg>
                    <span>
                      Không phát hiện hoạt động đáng ngờ nào trên tài khoản này. Các giao dịch và tương tác đều ở mức bình thường.
                    </span>
                  </div>
                ) : (
                  <div className="adm-acc-susp-list">
                    {detail.suspicious_activities.map((item) => {
                      const sev = SEVERITY_META[item.severity] || SEVERITY_META.LOW;
                      return (
                        <div key={item.id} className={`adm-acc-susp-item ${sev.cls}`}>
                          <div className="adm-acc-susp-top">
                            <span className={`adm-acc-sev-badge ${sev.cls}`}>{sev.label}</span>
                            {item.detected_at && (
                              <span className="adm-acc-susp-time">
                                {formatDateTimeVN(item.detected_at)}
                              </span>
                            )}
                          </div>
                          <div className="adm-acc-susp-title">{item.title}</div>
                          <p className="adm-acc-susp-detail">{item.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 6. Modal Footer with Lock/Unlock inside Modal */}
              <div className="adm-acc-modal-footer">
                <button
                  type="button"
                  className={`adm-acc-btn ${
                    activeModalUser.status === 'SUSPENDED' ? 'unlock' : 'lock'
                  }`}
                  style={{ height: 38, padding: '0 16px', fontSize: 12.5 }}
                  onClick={() =>
                    setStatusConfirmTarget({
                      user: activeModalUser,
                      nextStatus: activeModalUser.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                    })
                  }
                >
                  {activeModalUser.status === 'SUSPENDED'
                    ? 'Mở khóa tài khoản'
                    : 'Khóa tài khoản này'}
                </button>

                <button
                  type="button"
                  className="adm-act-btn outline"
                  onClick={handleCloseDetailModal}
                >
                  Đóng
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal 2: Dedicated Lock / Unlock Confirmation */}
      <Modal
        isOpen={Boolean(statusConfirmTarget)}
        onClose={() => !isUpdatingStatus && setStatusConfirmTarget(null)}
        title={
          statusConfirmTarget?.nextStatus === 'SUSPENDED'
            ? 'Xác nhận khóa tài khoản'
            : 'Xác nhận mở khóa tài khoản'
        }
        maxWidth="480px"
      >
        {statusConfirmTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="adm-acc-modal-user">
              <div className="adm-acc-avatar">
                {statusConfirmTarget.user.avatar_url ? (
                  <img
                    src={statusConfirmTarget.user.avatar_url}
                    alt={statusConfirmTarget.user.full_name}
                  />
                ) : (
                  getInitials(statusConfirmTarget.user.full_name, statusConfirmTarget.user.email)
                )}
              </div>
              <div className="adm-acc-modal-user-meta">
                <span className="adm-acc-modal-user-name">
                  {statusConfirmTarget.user.full_name}
                </span>
                <span className="adm-acc-modal-user-email">
                  {statusConfirmTarget.user.email} · {statusConfirmTarget.user.role_name}
                </span>
              </div>
            </div>

            {statusConfirmTarget.nextStatus === 'SUSPENDED' ? (
              <div className="adm-acc-warning-box">
                <strong>Lưu ý trước khi khóa:</strong> Tài khoản này sẽ bị đăng xuất khỏi mọi thiết bị và{' '}
                <strong>không thể đăng nhập</strong> cho tới khi được Quản trị viên mở khóa lại. Mọi lịch sử đơn hàng và giao dịch vẫn được bảo toàn.
              </div>
            ) : (
              <div className="adm-acc-info-box">
                Tài khoản sẽ được khôi phục về trạng thái <strong>Hoạt động</strong> và người dùng có thể đăng nhập lại bình thường ngay lập tức.
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="adm-act-btn outline"
                disabled={isUpdatingStatus}
                onClick={() => setStatusConfirmTarget(null)}
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                className={`adm-act-btn ${
                  statusConfirmTarget.nextStatus === 'SUSPENDED' ? 'clay' : 'primary'
                }`}
                disabled={isUpdatingStatus}
                onClick={handleConfirmStatusChange}
              >
                {isUpdatingStatus
                  ? 'Đang xử lý...'
                  : statusConfirmTarget.nextStatus === 'SUSPENDED'
                    ? 'Xác nhận khóa tài khoản'
                    : 'Xác nhận mở khóa'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default AdminAccountsScreen;
