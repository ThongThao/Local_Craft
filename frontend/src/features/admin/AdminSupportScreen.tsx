import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import {
  AdminSupportSummaryDto,
  SupportRequestCategory,
  SupportRequestDto,
  SupportRequestStatus,
  supportApi,
} from '@/services/api';

interface AdminSupportScreenProps {
  initialFocusRequestId?: number | null;
  onFocusHandled?: () => void;
  onDataChanged: () => void;
  onShowToast: (msg: string) => void;
}

const PAGE_SIZE = 8;

const STATUS_META: Record<
  SupportRequestStatus,
  { label: string; tone: 'pending' | 'progress' | 'resolved' | 'rejected' }
> = {
  PENDING: { label: 'Chờ xử lý', tone: 'pending' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'progress' },
  RESOLVED: { label: 'Đã giải quyết', tone: 'resolved' },
  REJECTED: { label: 'Từ chối', tone: 'rejected' },
};

const CATEGORY_META: Record<
  SupportRequestCategory,
  { label: string; tone: 'email' | 'account' | 'order' | 'payment' | 'other' }
> = {
  EMAIL_CHANGE: { label: 'Đổi email', tone: 'email' },
  ACCOUNT: { label: 'Tài khoản', tone: 'account' },
  ORDER_WORKSHOP: { label: 'Đơn hàng / WS', tone: 'order' },
  PAYMENT_REFUND: { label: 'Thanh toán', tone: 'payment' },
  OTHER: { label: 'Khác', tone: 'other' },
};

const getInitials = (name?: string | null): string => {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatDateTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatShortDate = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const AdminSupportScreen: React.FC<AdminSupportScreenProps> = ({
  initialFocusRequestId,
  onFocusHandled,
  onDataChanged,
  onShowToast,
}) => {
  const [requests, setRequests] = useState<SupportRequestDto[]>([]);
  const [summary, setSummary] = useState<AdminSupportSummaryDto>({
    total: 0,
    pending: 0,
    in_progress: 0,
    resolved: 0,
    rejected: 0,
    email_change_pending: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SupportRequestStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SupportRequestCategory>('ALL');
  const [page, setPage] = useState<number>(1);

  // Detail & action modal state
  const [selectedReq, setSelectedReq] = useState<SupportRequestDto | null>(null);
  const [adminNote, setAdminNote] = useState<string>('');
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

  // Explicit confirmation modal for applying email change
  const [confirmEmailApplyOpen, setConfirmEmailApplyOpen] = useState<boolean>(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchRequests = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await supportApi.getAdminRequests({
        search: debouncedSearch || undefined,
        status: statusFilter,
        category: categoryFilter,
      });
      if (res.success && res.data) {
        setRequests(Array.isArray(res.data.requests) ? res.data.requests : []);
        if (res.data.summary) setSummary(res.data.summary);
      } else {
        setLoadError(res.message || 'Không thể tải danh sách yêu cầu hỗ trợ.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Lỗi kết nối khi tải danh sách yêu cầu hỗ trợ.');
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, statusFilter, categoryFilter]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  // If navigated directly from Account Detail modal, jump straight to that exact ticket & open it
  useEffect(() => {
    if (!initialFocusRequestId || isLoading) return;
    const idx = requests.findIndex((r) => r.request_id === initialFocusRequestId);
    if (idx !== -1) {
      const target = requests[idx];
      setPage(Math.floor(idx / PAGE_SIZE) + 1);
      setSelectedReq(target);
      setAdminNote(target.admin_note || '');
      setConfirmEmailApplyOpen(false);
      onFocusHandled?.();
    } else if (statusFilter !== 'ALL' || categoryFilter !== 'ALL' || debouncedSearch) {
      setSearchInput('');
      setDebouncedSearch('');
      setStatusFilter('ALL');
      setCategoryFilter('ALL');
    } else {
      onFocusHandled?.();
    }
  }, [
    initialFocusRequestId,
    isLoading,
    requests,
    statusFilter,
    categoryFilter,
    debouncedSearch,
    onFocusHandled,
  ]);

  const safePage = Math.max(1, Math.min(page, Math.ceil(requests.length / PAGE_SIZE) || 1));
  const pagedRequests = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return requests.slice(start, start + PAGE_SIZE);
  }, [requests, safePage]);

  const openDetailModal = (req: SupportRequestDto) => {
    setSelectedReq(req);
    setAdminNote(req.admin_note || '');
    setConfirmEmailApplyOpen(false);
  };

  const handleUpdateStatus = async (
    nextStatus: SupportRequestStatus,
    applyEmailChange: boolean = false
  ) => {
    if (!selectedReq) return;
    if (nextStatus === 'REJECTED' && !adminNote.trim()) {
      onShowToast('Vui lòng nhập lý do từ chối ở ô phản hồi trước khi từ chối yêu cầu.');
      return;
    }

    setIsUpdating(true);
    try {
      const res = await supportApi.updateAdminRequest(selectedReq.request_id, {
        status: nextStatus,
        admin_note: adminNote.trim() || undefined,
        apply_email_change: applyEmailChange,
      });
      if (res.success && res.data) {
        const updated = res.data;
        setRequests((prev) =>
          prev.map((item) => (item.request_id === updated.request_id ? updated : item))
        );
        setSelectedReq(updated);
        setAdminNote(updated.admin_note || '');
        setConfirmEmailApplyOpen(false);
        onShowToast(res.message || 'Đã cập nhật yêu cầu hỗ trợ thành công!');
        fetchRequests();
        onDataChanged();
      } else {
        onShowToast(res.message || 'Không thể cập nhật yêu cầu hỗ trợ.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể xử lý yêu cầu hỗ trợ.');
    } finally {
      setIsUpdating(false);
    }
  };

  const hasFilters = Boolean(
    debouncedSearch || statusFilter !== 'ALL' || categoryFilter !== 'ALL'
  );

  const isClosed =
    selectedReq?.status === 'RESOLVED' || selectedReq?.status === 'REJECTED';

  return (
    <div className="adm-sup-page">
      {/* KPI Summary Strip (Interactive Heritage KPI Cards) */}
      <section className="adm-sup-kpis" aria-label="Tổng quan yêu cầu hỗ trợ">
        <button
          type="button"
          className={`adm-sup-kpi-card ${statusFilter === 'ALL' && categoryFilter === 'ALL' ? 'active-filter' : ''}`}
          onClick={() => {
            setStatusFilter('ALL');
            setCategoryFilter('ALL');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Tổng yêu cầu</span>
            <div className="adm-kpi-icon mint">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{summary.total.toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">Toàn bộ ticket từ thành viên</span>
        </button>

        <button
          type="button"
          className={`adm-sup-kpi-card ${statusFilter === 'PENDING' && categoryFilter === 'ALL' ? 'active-filter' : ''}`}
          onClick={() => {
            setStatusFilter(statusFilter === 'PENDING' && categoryFilter === 'ALL' ? 'ALL' : 'PENDING');
            setCategoryFilter('ALL');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Chờ tiếp nhận</span>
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
            Đang xử lý: <strong>{summary.in_progress}</strong> yêu cầu
          </span>
        </button>

        <button
          type="button"
          className={`adm-sup-kpi-card ${categoryFilter === 'EMAIL_CHANGE' ? 'active-filter' : ''}`}
          onClick={() => {
            setCategoryFilter(categoryFilter === 'EMAIL_CHANGE' ? 'ALL' : 'EMAIL_CHANGE');
            setStatusFilter('ALL');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Đổi email chờ duyệt</span>
            <div className="adm-kpi-icon clay">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </svg>
            </div>
          </div>
          <div
            className="adm-kpi-value"
            style={{ color: summary.email_change_pending > 0 ? '#984628' : '#1c1c18' }}
          >
            {summary.email_change_pending.toLocaleString('vi-VN')}
          </div>
          <span className="adm-kpi-sub">Cần xác minh &amp; cập nhật email</span>
        </button>

        <button
          type="button"
          className={`adm-sup-kpi-card ${statusFilter === 'RESOLVED' && categoryFilter === 'ALL' ? 'active-filter' : ''}`}
          onClick={() => {
            setStatusFilter(statusFilter === 'RESOLVED' && categoryFilter === 'ALL' ? 'ALL' : 'RESOLVED');
            setCategoryFilter('ALL');
            setPage(1);
          }}
        >
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Đã giải quyết</span>
            <div className="adm-kpi-icon sage">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </div>
          </div>
          <div className="adm-kpi-value">{summary.resolved.toLocaleString('vi-VN')}</div>
          <span className="adm-kpi-sub">
            Từ chối: <strong>{summary.rejected}</strong> yêu cầu
          </span>
        </button>
      </section>

      {/* Main Table Panel (Unified with AdminAccountsScreen) */}
      <section className="adm-panel">
        <div className="adm-sup-toolbar-wrap">
          <div className="adm-sup-toolbar">
            <div className="adm-sup-search-wrap">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm mã SUP-..., họ tên, email, tiêu đề yêu cầu..."
                className="adm-sup-search-input"
              />
            </div>

            <div className="adm-sup-controls">
              <select
                aria-label="Lọc theo danh mục hỗ trợ"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value as 'ALL' | SupportRequestCategory);
                  setPage(1);
                }}
                className="adm-sup-select"
              >
                <option value="ALL">Tất cả phân loại</option>
                <option value="EMAIL_CHANGE">Đổi địa chỉ email</option>
                <option value="ACCOUNT">Tài khoản &amp; Bảo mật</option>
                <option value="ORDER_WORKSHOP">Đơn hàng &amp; Workshop</option>
                <option value="PAYMENT_REFUND">Thanh toán &amp; Hoàn tiền</option>
                <option value="OTHER">Hỗ trợ khác</option>
              </select>

              <button
                type="button"
                className="adm-sup-refresh-btn"
                onClick={fetchRequests}
                disabled={isLoading}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
                <span>Làm mới</span>
              </button>
            </div>
          </div>

          {/* Status Filter Pills */}
          <div className="adm-sup-status-bar">
            <div className="adm-sup-pills-group">
              {(
                [
                  { key: 'ALL', label: 'Tất cả', count: summary.total },
                  { key: 'PENDING', label: 'Chờ xử lý', count: summary.pending },
                  { key: 'IN_PROGRESS', label: 'Đang xử lý', count: summary.in_progress },
                  { key: 'RESOLVED', label: 'Đã giải quyết', count: summary.resolved },
                  { key: 'REJECTED', label: 'Từ chối', count: summary.rejected },
                ] as Array<{ key: 'ALL' | SupportRequestStatus; label: string; count: number }>
              ).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  className={`adm-sup-pill ${statusFilter === pill.key ? 'active' : ''}`}
                  onClick={() => {
                    setStatusFilter(pill.key);
                    setPage(1);
                  }}
                >
                  <span>{pill.label}</span>
                  <span className="adm-sup-pill-count">{pill.count}</span>
                </button>
              ))}
            </div>

            <div className="adm-sup-status-right">
              <span className="adm-sup-result-count">
                Hiển thị <strong>{requests.length}</strong> yêu cầu
              </span>
              {hasFilters && (
                <button
                  type="button"
                  className="adm-sup-clear-btn"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                    setStatusFilter('ALL');
                    setCategoryFilter('ALL');
                    setPage(1);
                  }}
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
          </div>
        </div>

        {loadError ? (
          <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
            <strong style={{ color: '#984628' }}>Không thể tải dữ liệu</strong>
            <span>{loadError}</span>
            <button type="button" className="adm-act-btn outline" onClick={fetchRequests}>
              Thử lại
            </button>
          </div>
        ) : isLoading ? (
          <div className="adm-empty-box" style={{ padding: '44px 24px' }}>
            Đang tải danh sách yêu cầu hỗ trợ...
          </div>
        ) : pagedRequests.length === 0 ? (
          <div className="adm-empty-box" style={{ padding: '48px 24px' }}>
            <strong style={{ color: '#002720' }}>
              {hasFilters
                ? 'Không tìm thấy yêu cầu hỗ trợ phù hợp'
                : 'Chưa có yêu cầu hỗ trợ nào từ người dùng'}
            </strong>
            <span>
              {hasFilters
                ? 'Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc đang áp dụng.'
                : 'Khi thành viên gửi yêu cầu đổi email hoặc hỗ trợ từ trang Hồ sơ, yêu cầu sẽ hiển thị ngay tại đây.'}
            </span>
          </div>
        ) : (
          <>
            <div className="adm-table-scroll">
              <table className="adm-sup-table">
                <colgroup>
                  <col style={{ width: '34%' }} />
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '14%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Yêu cầu hỗ trợ</th>
                    <th>Người gửi</th>
                    <th>Phân loại</th>
                    <th>Trạng thái</th>
                    <th className="col-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRequests.map((req) => {
                    const st = STATUS_META[req.status] || STATUS_META.PENDING;
                    const cat = CATEGORY_META[req.category] || CATEGORY_META.OTHER;
                    return (
                      <tr key={req.request_id}>
                        <td>
                          <div className="adm-sup-ticket-cell">
                            <div className="adm-sup-ticket-meta">
                              <span className="adm-sup-code">{req.ticket_code}</span>
                              {req.email_applied && (
                                <span className="adm-sup-applied-dot" title="Đã áp dụng đổi email">
                                  ✓ Đã đổi email
                                </span>
                              )}
                            </div>
                            <div className="adm-sup-subject" title={req.subject}>
                              {req.subject}
                            </div>
                            {req.category === 'EMAIL_CHANGE' && req.requested_email && (
                              <div className="adm-sup-email-preview" title={req.requested_email}>
                                Email mới: <strong>{req.requested_email}</strong>
                              </div>
                            )}
                          </div>
                        </td>

                        <td>
                          <div className="adm-sup-user-cell">
                            <div className="adm-sup-avatar">
                              {req.user_avatar_url ? (
                                <img src={req.user_avatar_url} alt={req.user_full_name} />
                              ) : (
                                getInitials(req.user_full_name)
                              )}
                            </div>
                            <div className="adm-sup-user-meta">
                              <div className="adm-sup-user-name" title={req.user_full_name}>
                                {req.user_full_name}
                              </div>
                              <div className="adm-sup-user-email" title={req.user_email}>
                                {req.user_email}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td>
                          <span className={`adm-sup-cat-pill ${cat.tone}`}>{cat.label}</span>
                        </td>

                        <td>
                          <div className="adm-sup-status-cell">
                            <span className={`adm-sup-status-pill ${st.tone}`}>{st.label}</span>
                            <span className="adm-sup-date">{formatShortDate(req.created_at)}</span>
                          </div>
                        </td>

                        <td className="col-right">
                          <button
                            type="button"
                            className="adm-sup-detail-btn"
                            onClick={() => openDetailModal(req)}
                          >
                            <span>Xem &amp; xử lý</span>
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

            {requests.length > PAGE_SIZE && (
              <div className="adm-sup-pagination">
                <Pagination
                  currentPage={safePage}
                  totalItems={requests.length}
                  pageSize={PAGE_SIZE}
                  itemLabel="yêu cầu hỗ trợ"
                  compact
                  onPageChange={(p) => setPage(p)}
                />
              </div>
            )}
          </>
        )}
      </section>

      {/* Modal 1: Support Request Detail & Handling */}
      <Modal
        isOpen={Boolean(selectedReq)}
        onClose={() => !isUpdating && setSelectedReq(null)}
        title="Chi tiết & Xử lý yêu cầu hỗ trợ"
        maxWidth="700px"
      >
        {selectedReq && (
          <div className="adm-sup-modal-stack">
            {/* Ticket Top Summary */}
            <div className="adm-sup-modal-hero">
              <div className="adm-sup-modal-hero-top">
                <div className="adm-sup-modal-id-row">
                  <span className="adm-sup-code lg">{selectedReq.ticket_code}</span>
                  <span
                    className={`adm-sup-cat-pill ${(CATEGORY_META[selectedReq.category] || CATEGORY_META.OTHER).tone}`}
                  >
                    {selectedReq.category_label}
                  </span>
                  <span
                    className={`adm-sup-status-pill ${(STATUS_META[selectedReq.status] || STATUS_META.PENDING).tone}`}
                  >
                    {(STATUS_META[selectedReq.status] || STATUS_META.PENDING).label}
                  </span>
                </div>
                <span className="adm-sup-modal-time">
                  Gửi lúc {formatDateTime(selectedReq.created_at)}
                </span>
              </div>

              <h3 className="adm-sup-modal-subject">{selectedReq.subject}</h3>

              <div className="adm-sup-modal-user">
                <div className="adm-sup-avatar">
                  {selectedReq.user_avatar_url ? (
                    <img src={selectedReq.user_avatar_url} alt={selectedReq.user_full_name} />
                  ) : (
                    getInitials(selectedReq.user_full_name)
                  )}
                </div>
                <div className="adm-sup-modal-user-info">
                  <div className="adm-sup-modal-user-name">
                    <strong>{selectedReq.user_full_name}</strong>
                    <span className="adm-sup-role-tag">{selectedReq.user_role_name || 'Du khách'}</span>
                  </div>
                  <div className="adm-sup-modal-user-sub">
                    <span>{selectedReq.user_email}</span>
                    {selectedReq.user_phone && (
                      <>
                        <span>·</span>
                        <span>{selectedReq.user_phone}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Special Email Change Panel */}
            {selectedReq.category === 'EMAIL_CHANGE' && selectedReq.requested_email && (
              <div className={`adm-sup-email-card ${selectedReq.email_applied ? 'applied' : ''}`}>
                <div className="adm-sup-email-card-head">
                  <strong>Thông tin yêu cầu đổi địa chỉ email</strong>
                  {selectedReq.email_applied ? (
                    <span className="adm-sup-applied-badge">✓ Đã cập nhật email tài khoản</span>
                  ) : (
                    <span className="adm-sup-pending-badge">Chưa áp dụng thay đổi</span>
                  )}
                </div>

                <div className="adm-sup-email-compare">
                  <div className="adm-sup-email-col">
                    <span>Email cũ / hiện tại</span>
                    <strong>{selectedReq.current_email_snapshot}</strong>
                  </div>
                  <div className="adm-sup-email-arrow" aria-hidden="true">
                    →
                  </div>
                  <div className="adm-sup-email-col new">
                    <span>Email mới yêu cầu</span>
                    <strong>{selectedReq.requested_email}</strong>
                  </div>
                </div>

                {!selectedReq.email_applied && selectedReq.status !== 'REJECTED' && (
                  <p className="adm-sup-email-note">
                    Bấm <strong>"Duyệt &amp; cập nhật Email"</strong> ở thanh thao tác bên dưới để tự động thay đổi email đăng nhập cho người dùng và đánh dấu hoàn tất yêu cầu.
                  </p>
                )}
              </div>
            )}

            {/* User Description */}
            <div className="adm-sup-modal-section">
              <div className="adm-sup-section-label">Nội dung / Lý do từ người dùng</div>
              <div className="adm-sup-desc-box">{selectedReq.description}</div>
            </div>

            {/* Admin Response Input */}
            <div className="adm-sup-modal-section">
              <label htmlFor="adm-sup-note" className="adm-sup-section-label">
                Phản hồi gửi tới người dùng{' '}
                <span className="adm-sup-label-sub">(bắt buộc nếu từ chối yêu cầu)</span>
              </label>
              <textarea
                id="adm-sup-note"
                rows={3}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Nhập ghi chú xử lý, hướng dẫn hoặc lý do phê duyệt / từ chối..."
                className="adm-sup-textarea"
                disabled={isUpdating}
              />
            </div>

            {/* Audit Trail */}
            {selectedReq.handled_at && (
              <div className="adm-sup-audit-line">
                <span>
                  Cập nhật gần nhất bởi <strong>{selectedReq.handled_by_name || 'Quản trị viên'}</strong> lúc{' '}
                  {formatDateTime(selectedReq.handled_at)}
                </span>
              </div>
            )}

            {/* Action Footer */}
            <div className="adm-sup-modal-footer">
              <div className="adm-sup-modal-footer-left">
                {selectedReq.status === 'PENDING' && (
                  <button
                    type="button"
                    className="adm-sup-btn outline"
                    disabled={isUpdating}
                    onClick={() => handleUpdateStatus('IN_PROGRESS', false)}
                  >
                    Đánh dấu đang xử lý
                  </button>
                )}

                {!isClosed && (
                  <button
                    type="button"
                    className="adm-sup-btn danger"
                    disabled={isUpdating}
                    onClick={() => handleUpdateStatus('REJECTED', false)}
                  >
                    Từ chối yêu cầu
                  </button>
                )}
              </div>

              <div className="adm-sup-modal-footer-right">
                <button
                  type="button"
                  className="adm-sup-btn ghost"
                  disabled={isUpdating}
                  onClick={() => setSelectedReq(null)}
                >
                  Đóng
                </button>

                {selectedReq.category === 'EMAIL_CHANGE' &&
                selectedReq.requested_email &&
                !selectedReq.email_applied &&
                selectedReq.status !== 'REJECTED' ? (
                  <button
                    type="button"
                    className="adm-sup-btn clay"
                    disabled={isUpdating}
                    onClick={() => setConfirmEmailApplyOpen(true)}
                  >
                    Duyệt &amp; cập nhật Email
                  </button>
                ) : (
                  selectedReq.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      className="adm-sup-btn primary"
                      disabled={isUpdating}
                      onClick={() => handleUpdateStatus('RESOLVED', false)}
                    >
                      {isUpdating ? 'Đang lưu...' : 'Đánh dấu đã giải quyết'}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 2: Explicit Confirmation for Email Change */}
      <Modal
        isOpen={confirmEmailApplyOpen && Boolean(selectedReq)}
        onClose={() => !isUpdating && setConfirmEmailApplyOpen(false)}
        title="Xác nhận cập nhật địa chỉ Email"
        maxWidth="490px"
      >
        {selectedReq && (
          <div className="adm-sup-confirm-box">
            <p className="adm-sup-confirm-desc">
              Hệ thống sẽ thay đổi email đăng nhập của tài khoản{' '}
              <strong>{selectedReq.user_full_name}</strong> ngay lập tức:
            </p>
            <div className="adm-sup-confirm-diff">
              <div>
                <span>Từ:</span> <strong>{selectedReq.current_email_snapshot}</strong>
              </div>
              <div>
                <span>Sang:</span> <strong className="highlight">{selectedReq.requested_email}</strong>
              </div>
            </div>
            <p className="adm-sup-confirm-note">
              Sau khi xác nhận, yêu cầu <strong>{selectedReq.ticket_code}</strong> sẽ chuyển sang trạng thái{' '}
              <strong>Đã giải quyết</strong> và gửi thông báo trực tiếp cho người dùng.
            </p>
            <div className="adm-sup-confirm-actions">
              <button
                type="button"
                className="adm-sup-btn ghost"
                disabled={isUpdating}
                onClick={() => setConfirmEmailApplyOpen(false)}
              >
                Quay lại
              </button>
              <button
                type="button"
                className="adm-sup-btn clay"
                disabled={isUpdating}
                onClick={() => handleUpdateStatus('RESOLVED', true)}
              >
                {isUpdating ? 'Đang cập nhật...' : 'Xác nhận đổi Email'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default AdminSupportScreen;
