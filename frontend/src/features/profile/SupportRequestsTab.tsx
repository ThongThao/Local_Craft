import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SupportRequestCategory,
  SupportRequestDto,
  SupportRequestStatus,
  supportApi,
} from '@/services/api';

interface SupportRequestsTabProps {
  currentEmail: string;
  requests: SupportRequestDto[];
  isLoading: boolean;
  initialCategory?: SupportRequestCategory;
  onRequestCreated: (req: SupportRequestDto) => void;
  onRefreshRequests: () => Promise<void> | void;
  onShowToast: (msg: string) => void;
}

const CATEGORY_OPTIONS: Array<{
  value: SupportRequestCategory;
  label: string;
  desc: string;
  defaultSubject: string;
}> = [
  {
    value: 'EMAIL_CHANGE',
    label: 'Đổi địa chỉ email',
    desc: 'Cập nhật email đăng nhập và nhận chứng thư',
    defaultSubject: 'Yêu cầu thay đổi địa chỉ email tài khoản',
  },
  {
    value: 'ACCOUNT',
    label: 'Tài khoản & Bảo mật',
    desc: 'Xác minh danh tính, hồ sơ, bảo mật',
    defaultSubject: 'Hỗ trợ thông tin tài khoản và bảo mật',
  },
  {
    value: 'ORDER_WORKSHOP',
    label: 'Đơn hàng & Workshop',
    desc: 'Lịch tham dự, vận chuyển, thay đổi thông tin',
    defaultSubject: 'Hỗ trợ đơn hàng / lịch trải nghiệm workshop',
  },
  {
    value: 'PAYMENT_REFUND',
    label: 'Thanh toán & Hoàn tiền',
    desc: 'Đối soát VNPay, tiến độ hoàn tiền',
    defaultSubject: 'Hỗ trợ đối soát thanh toán / hoàn tiền',
  },
  {
    value: 'OTHER',
    label: 'Hỗ trợ khác',
    desc: 'Góp ý hoặc vấn đề khác trên LocalCraft',
    defaultSubject: '',
  },
];

const STATUS_META: Record<
  SupportRequestStatus,
  { label: string; tone: 'pending' | 'progress' | 'resolved' | 'rejected' }
> = {
  PENDING: { label: 'Chờ xử lý', tone: 'pending' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'progress' },
  RESOLVED: { label: 'Đã giải quyết', tone: 'resolved' },
  REJECTED: { label: 'Từ chối', tone: 'rejected' },
};

const formatDateTime = (val?: string | null): string => {
  if (!val) return 'Chưa có';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Chưa có';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const SupportRequestsTab: React.FC<SupportRequestsTabProps> = ({
  currentEmail,
  requests,
  isLoading,
  initialCategory = 'EMAIL_CHANGE',
  onRequestCreated,
  onRefreshRequests,
  onShowToast,
}) => {
  const [category, setCategory] = useState<SupportRequestCategory>(initialCategory);
  const [requestedEmail, setRequestedEmail] = useState<string>('');
  const [subject, setSubject] = useState<string>(
    CATEGORY_OPTIONS.find((c) => c.value === initialCategory)?.defaultSubject || ''
  );
  const [description, setDescription] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SupportRequestStatus>('ALL');

  const newEmailRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setCategory(initialCategory);
    const preset = CATEGORY_OPTIONS.find((c) => c.value === initialCategory);
    if (preset?.defaultSubject) {
      setSubject(preset.defaultSubject);
    }
    if (initialCategory === 'EMAIL_CHANGE') {
      window.setTimeout(() => newEmailRef.current?.focus(), 120);
    }
  }, [initialCategory]);

  const handleSelectCategory = (nextCat: SupportRequestCategory) => {
    setCategory(nextCat);
    const prevPreset = CATEGORY_OPTIONS.find((c) => c.value === category)?.defaultSubject || '';
    const nextPreset = CATEGORY_OPTIONS.find((c) => c.value === nextCat)?.defaultSubject || '';
    if (!subject.trim() || subject === prevPreset) {
      setSubject(nextPreset);
    }
  };

  const hasOpenEmailChange = useMemo(
    () =>
      requests.some(
        (r) =>
          r.category === 'EMAIL_CHANGE' &&
          (r.status === 'PENDING' || r.status === 'IN_PROGRESS')
      ),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'ALL') return requests;
    return requests.filter((r) => r.status === statusFilter);
  }, [requests, statusFilter]);

  const openCount = useMemo(
    () => requests.filter((r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS').length,
    [requests]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSubject = subject.trim();
    const trimmedDesc = description.trim();
    const trimmedNewEmail = requestedEmail.trim().toLowerCase();

    if (category === 'EMAIL_CHANGE') {
      if (!trimmedNewEmail) {
        onShowToast('Vui lòng nhập địa chỉ email mới mong muốn.');
        newEmailRef.current?.focus();
        return;
      }
      if (trimmedNewEmail === currentEmail.trim().toLowerCase()) {
        onShowToast('Email mới cần khác với email hiện tại của tài khoản.');
        return;
      }
    }

    if (trimmedSubject.length < 5) {
      onShowToast('Vui lòng nhập tiêu đề yêu cầu tối thiểu 5 ký tự.');
      return;
    }

    if (trimmedDesc.length < 10) {
      onShowToast('Vui lòng mô tả chi tiết lý do hoặc nội dung cần hỗ trợ (tối thiểu 10 ký tự).');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await supportApi.createRequest({
        category,
        subject: trimmedSubject,
        description: trimmedDesc,
        requested_email: category === 'EMAIL_CHANGE' ? trimmedNewEmail : undefined,
      });
      if (res.success && res.data) {
        onRequestCreated(res.data);
        setRequestedEmail('');
        setDescription('');
        if (category === 'OTHER') {
          setSubject('');
        }
        onShowToast('Đã gửi yêu cầu hỗ trợ tới Quản trị viên thành công!');
      } else {
        onShowToast(res.message || 'Không thể gửi yêu cầu hỗ trợ lúc này.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể gửi yêu cầu hỗ trợ. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="psup-wrap">
      {/* Editorial Intro Banner */}
      <div className="psup-hero-card">
        <div className="psup-hero-top">
          <div>
            <div className="psup-eyebrow">
              <span className="psup-eyebrow-dot" />
              <span>TRUNG TÂM HỖ TRỢ THÀNH VIÊN</span>
            </div>
            <h2 className="psup-hero-title">Gửi yêu cầu hỗ trợ tới Quản trị viên</h2>
            <p className="psup-hero-desc">
              Cần đổi địa chỉ email cố định, xác minh tài khoản hay hỗ trợ đơn hàng &amp; workshop? Hãy gửi yêu cầu trực tiếp tại đây và theo dõi phản hồi minh bạch theo thời gian thực.
            </p>
          </div>

          <div className="psup-hero-kpis">
            <div className="psup-kpi-pill">
              <span>Đang chờ xử lý</span>
              <strong>{openCount}</strong>
            </div>
            <div className="psup-kpi-pill">
              <span>Tổng yêu cầu</span>
              <strong>{requests.length}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Form Card: Create New Support Request */}
      <div className="profile-form-card psup-form-card">
        <div className="profile-card-header-row">
          <div className="profile-card-header-title-box">
            <h3 className="profile-card-section-title">Tạo yêu cầu hỗ trợ mới</h3>
            <p className="profile-card-section-desc">
              Chọn đúng chủ đề để Quản trị viên xác minh và xử lý nhanh nhất cho bạn.
            </p>
          </div>
          <span className="profile-req-badge">Phản hồi trong 24h</span>
        </div>

        {/* Category Selector Grid */}
        <div className="psup-cat-grid" role="radiogroup" aria-label="Loại yêu cầu hỗ trợ">
          {CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={`psup-cat-card ${active ? 'active' : ''}`}
                onClick={() => handleSelectCategory(opt.value)}
              >
                <div className="psup-cat-head">
                  <span className="psup-cat-title">{opt.label}</span>
                  {active && (
                    <span className="psup-cat-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </div>
                <span className="psup-cat-desc">{opt.desc}</span>
              </button>
            );
          })}
        </div>

        {category === 'EMAIL_CHANGE' && hasOpenEmailChange && (
          <div className="psup-callout warning">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>
              Bạn đang có một <strong>yêu cầu đổi địa chỉ email</strong> chờ Quản trị viên xử lý bên dưới. Vui lòng đợi phản hồi trước khi tạo yêu cầu đổi email mới.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="psup-form">
          {category === 'EMAIL_CHANGE' && (
            <div className="psup-email-box">
              <div className="psup-email-grid">
                <div className="profile-input-group">
                  <label className="profile-input-label">Email hiện tại</label>
                  <input
                    type="email"
                    readOnly
                    disabled
                    value={currentEmail}
                    className="profile-input-field disabled"
                  />
                </div>

                <div className="psup-email-arrow" aria-hidden="true">
                  →
                </div>

                <div className="profile-input-group">
                  <label htmlFor="psup-new-email" className="profile-input-label">
                    Email mới mong muốn <span className="profile-input-label-req">*</span>
                  </label>
                  <input
                    ref={newEmailRef}
                    id="psup-new-email"
                    type="email"
                    required
                    value={requestedEmail}
                    onChange={(e) => setRequestedEmail(e.target.value)}
                    placeholder="vi-du-moi@gmail.com"
                    className="profile-input-field"
                    disabled={hasOpenEmailChange || isSubmitting}
                  />
                </div>
              </div>
              <p className="psup-email-hint">
                Sau khi Quản trị viên xác minh và phê duyệt, địa chỉ email đăng nhập của bạn sẽ được cập nhật tự động và gửi thông báo tới tài khoản.
              </p>
            </div>
          )}

          <div className="profile-input-group">
            <label htmlFor="psup-subject" className="profile-input-label">
              Tiêu đề yêu cầu <span className="profile-input-label-req">*</span>
            </label>
            <input
              id="psup-subject"
              type="text"
              required
              maxLength={200}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ví dụ: Yêu cầu đổi sang email cá nhân mới..."
              className="profile-input-field"
              disabled={isSubmitting || (category === 'EMAIL_CHANGE' && hasOpenEmailChange)}
            />
          </div>

          <div className="profile-input-group">
            <label htmlFor="psup-description" className="profile-input-label">
              Nội dung chi tiết / Lý do <span className="profile-input-label-req">*</span>
            </label>
            <textarea
              id="psup-description"
              rows={4}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                category === 'EMAIL_CHANGE'
                  ? 'Nêu rõ lý do cần thay đổi email (ví dụ: không còn sử dụng email cũ, nhầm chính tả khi đăng ký...) và các thông tin xác minh nếu có.'
                  : 'Mô tả chi tiết vấn đề bạn đang gặp phải (kèm mã đơn hàng / mã booking nếu liên quan)...'
              }
              className="profile-input-field psup-textarea"
              disabled={isSubmitting || (category === 'EMAIL_CHANGE' && hasOpenEmailChange)}
            />
          </div>

          <div className="psup-form-actions">
            <span className="psup-form-footnote">
              Thông tin tài khoản (<strong>{currentEmail}</strong>) sẽ được đính kèm tự động cùng yêu cầu.
            </span>
            <button
              type="submit"
              className="profile-btn-save"
              disabled={isSubmitting || (category === 'EMAIL_CHANGE' && hasOpenEmailChange)}
            >
              {isSubmitting ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu hỗ trợ'}
            </button>
          </div>
        </form>
      </div>

      {/* History List Card */}
      <div className="profile-form-card psup-history-card">
        <div className="psup-history-head">
          <div>
            <h3 className="profile-card-section-title">Lịch sử yêu cầu hỗ trợ của bạn</h3>
            <p className="profile-card-section-desc">
              Theo dõi trạng thái xử lý và phản hồi trực tiếp từ Quản trị viên LocalCraft.
            </p>
          </div>

          <button
            type="button"
            className="profile-btn-cancel psup-refresh-btn"
            onClick={() => onRefreshRequests()}
            disabled={isLoading}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            <span>Làm mới</span>
          </button>
        </div>

        <div className="pbh-status-pills psup-filter-pills">
          {(
            [
              { key: 'ALL', label: `Tất cả (${requests.length})` },
              {
                key: 'PENDING',
                label: `Chờ xử lý (${requests.filter((r) => r.status === 'PENDING').length})`,
              },
              {
                key: 'IN_PROGRESS',
                label: `Đang xử lý (${requests.filter((r) => r.status === 'IN_PROGRESS').length})`,
              },
              {
                key: 'RESOLVED',
                label: `Đã giải quyết (${requests.filter((r) => r.status === 'RESOLVED').length})`,
              },
              {
                key: 'REJECTED',
                label: `Từ chối (${requests.filter((r) => r.status === 'REJECTED').length})`,
              },
            ] as Array<{ key: 'ALL' | SupportRequestStatus; label: string }>
          ).map((pill) => (
            <button
              key={pill.key}
              type="button"
              className={`pbh-filter-pill ${statusFilter === pill.key ? 'active' : ''}`}
              onClick={() => setStatusFilter(pill.key)}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="psup-empty">Đang tải lịch sử yêu cầu hỗ trợ...</div>
        ) : filteredRequests.length === 0 ? (
          <div className="psup-empty">
            <div className="psup-empty-title">
              {requests.length === 0
                ? 'Bạn chưa gửi yêu cầu hỗ trợ nào'
                : 'Không có yêu cầu nào thuộc trạng thái này'}
            </div>
            <p className="psup-empty-sub">
              {requests.length === 0
                ? 'Mọi yêu cầu đổi email hoặc hỗ trợ tài khoản bạn gửi ở biểu mẫu trên sẽ xuất hiện tại đây.'
                : 'Thử chuyển sang bộ lọc "Tất cả" để xem toàn bộ lịch sử yêu cầu của bạn.'}
            </p>
          </div>
        ) : (
          <div className="psup-ticket-list">
            {filteredRequests.map((req) => {
              const stMeta = STATUS_META[req.status] || STATUS_META.PENDING;
              return (
                <article key={req.request_id} className="psup-ticket-card">
                  <div className="psup-ticket-top">
                    <div className="psup-ticket-id-group">
                      <span className="psup-ticket-code">{req.ticket_code}</span>
                      <span className="psup-ticket-cat">{req.category_label}</span>
                      {req.email_applied && (
                        <span className="psup-email-applied-chip">✓ Đã cập nhật email</span>
                      )}
                    </div>
                    <span className={`psup-status-pill ${stMeta.tone}`}>{stMeta.label}</span>
                  </div>

                  <h4 className="psup-ticket-subject">{req.subject}</h4>

                  {req.category === 'EMAIL_CHANGE' && req.requested_email && (
                    <div className="psup-ticket-email-diff">
                      <span>{req.current_email_snapshot}</span>
                      <span className="psup-diff-arrow">→</span>
                      <strong>{req.requested_email}</strong>
                    </div>
                  )}

                  <p className="psup-ticket-desc">{req.description}</p>

                  {req.admin_note && (
                    <div className={`psup-admin-reply ${req.status === 'REJECTED' ? 'rejected' : ''}`}>
                      <div className="psup-admin-reply-head">
                        <strong>Phản hồi từ Quản trị viên</strong>
                        {req.handled_at && <span>{formatDateTime(req.handled_at)}</span>}
                      </div>
                      <p>{req.admin_note}</p>
                    </div>
                  )}

                  <div className="psup-ticket-foot">
                    <span>Gửi lúc: {formatDateTime(req.created_at)}</span>
                    {req.handled_by_name && (
                      <span>Người xử lý: {req.handled_by_name}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default SupportRequestsTab;
