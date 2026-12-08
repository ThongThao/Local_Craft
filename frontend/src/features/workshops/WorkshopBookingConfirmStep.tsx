import React from 'react';
import {
  WorkshopDetailDto,
  WorkshopIncludedItem,
  WorkshopSessionDto,
} from '@/services/api';
import {
  BOOKING_FALLBACK_IMG,
  formatDurationHours,
  formatFullDateVN,
  formatTimeRange,
  formatVND,
  inferShiftLabel,
} from './bookingUtils';

export interface WorkshopBookingConfirmStepProps {
  workshop: WorkshopDetailDto;
  selectedDateKey: string;
  selectedSession: WorkshopSessionDto | null;
  participantCount: number;
  unitPrice: number;
  totalAmount: number;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  specialRequest: string;
  artisanDisplayName: string;
  villageShortName: string;
  includedPerks: WorkshopIncludedItem[];
  isLoggedIn: boolean;
  hasAuthToken: boolean;
  confirmAgreed: boolean;
  confirmError: string;
  isSubmitting: boolean;
  onChangeConfirmAgreed: (checked: boolean) => void;
  onEditStep: (focusSection?: 1 | 2 | 3) => void;
  onOpenPolicy: () => void;
  onNavigateToLogin?: () => void;
  onSubmitBooking: () => void;
}

export const WorkshopBookingConfirmStep: React.FC<WorkshopBookingConfirmStepProps> = ({
  workshop,
  selectedDateKey,
  selectedSession,
  participantCount,
  unitPrice,
  totalAmount,
  contactName,
  contactPhone,
  contactEmail,
  specialRequest,
  artisanDisplayName,
  villageShortName,
  includedPerks,
  isLoggedIn,
  hasAuthToken,
  confirmAgreed,
  confirmError,
  isSubmitting,
  onChangeConfirmAgreed,
  onEditStep,
  onOpenPolicy,
  onNavigateToLogin,
  onSubmitBooking,
}) => {
  const detail = workshop.detail || null;
  const villageInfo = workshop.village_info || null;

  return (
    <section className="wb-container">
      <div className="wb-grid">
        {/* STEP 2 LEFT COLUMN */}
        <div className="wb-left-col">
          {/* Card 1: Workshop Heritage Review Card */}
          <div className="wb-card wbc-hero-card">
            <div className="wbc-hero-thumb-wrap">
              <img
                src={workshop.cover_image_url || BOOKING_FALLBACK_IMG}
                alt={workshop.workshop_name}
                className="wbc-hero-thumb"
              />
              <span className="wbc-village-tag">{villageShortName}</span>
            </div>

            <div className="wbc-hero-body">
              <div>
                <div className="wbc-eyebrow">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                    <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                  </svg>
                  <span>
                    {(detail?.experience_badge || 'TRẢI NGHIỆM THỦ CÔNG DI SẢN').toUpperCase()}{' '}
                    · {(villageInfo?.village_name || workshop.village_name).toUpperCase()}
                  </span>
                </div>
                <h2 className="wbc-ws-title">{workshop.workshop_name}</h2>
              </div>

              <div className="wbc-meta-list">
                <div className="wbc-meta-line">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#984628" strokeWidth="2.1">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  <span>
                    <strong>{artisanDisplayName}</strong>
                    {detail?.artisan_lineage ? ` (${detail.artisan_lineage})` : ''}
                  </span>
                </div>

                <div className="wbc-meta-line">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#717976" strokeWidth="2.1">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  <span>{workshop.location_address}</span>
                </div>
              </div>

              <div className="wbc-pills-row">
                <span className="wbc-pill-sand">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#002720" strokeWidth="2.3">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>
                    {includedPerks[1]?.label ||
                      'Bao gồm thành phẩm hoàn thiện & đóng gói mang về'}
                  </span>
                </span>
                <span className="wbc-pill-mint">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#284d45" strokeWidth="2.3">
                    <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                    <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                  </svg>
                  <span>
                    {includedPerks[2]?.label || 'Trà đặc sản làng nghề chào đón'}
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Schedule & Participants Review */}
          <div className="wb-card">
            <div className="wbc-card-head">
              <div className="wbc-card-head-left">
                <span className="wbc-icon-circle">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                </span>
                <h3 className="wbc-card-heading">
                  Chi tiết lịch trình &amp; Số lượng tham dự
                </h3>
              </div>

              <button
                type="button"
                className="wbc-edit-btn"
                onClick={() => onEditStep(1)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
                <span>Chỉnh sửa</span>
              </button>
            </div>

            <div className="wbc-schedule-grid">
              {/* Item 1: Date */}
              <div className="wbc-schedule-item">
                <div className="wbc-item-tile cal">
                  <span className="wbc-cal-month">
                    T.{selectedDateKey ? Number(selectedDateKey.split('-')[1]) : ''}
                  </span>
                  <span className="wbc-cal-day">
                    {selectedDateKey ? selectedDateKey.split('-')[2] : '--'}
                  </span>
                </div>
                <div className="wbc-item-meta">
                  <span className="wbc-item-label">NGÀY THAM GIA</span>
                  <span className="wbc-item-val">{formatFullDateVN(selectedDateKey)}</span>
                  <span className="wbc-item-sub">Đã giữ khung lịch xưởng</span>
                </div>
              </div>

              {/* Item 2: Time slot */}
              <div className="wbc-schedule-item">
                <div className="wbc-item-tile">
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </div>
                <div className="wbc-item-meta">
                  <span className="wbc-item-label">KHUNG GIỜ TRẢI NGHIỆM</span>
                  <span className="wbc-item-val">
                    {selectedSession
                      ? formatTimeRange(selectedSession.start_at, selectedSession.end_at).replace('-', '–')
                      : 'Chưa chọn'}
                  </span>
                  <span className="wbc-item-sub">
                    {selectedSession
                      ? `${inferShiftLabel(selectedSession)}: ${
                          selectedSession.session_focus || 'Thực hành cùng nghệ nhân'
                        }`
                      : ''}
                  </span>
                </div>
              </div>

              {/* Item 3: Duration */}
              <div className="wbc-schedule-item">
                <div className="wbc-item-tile">
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <path d="M5 22h14" />
                    <path d="M5 2h14" />
                    <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
                    <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
                  </svg>
                </div>
                <div className="wbc-item-meta">
                  <span className="wbc-item-label">THỜI LƯỢNG</span>
                  <span className="wbc-item-val">
                    {formatDurationHours(workshop.duration_minutes)} thực hành chuyên sâu
                  </span>
                  <span className="wbc-item-sub">
                    Bao gồm thời gian giao lưu &amp; trà đàm cùng nghệ nhân
                  </span>
                </div>
              </div>

              {/* Item 4: Group Size */}
              <div className="wbc-schedule-item">
                <div className="wbc-item-tile">
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <div className="wbc-item-meta">
                  <span className="wbc-item-label">QUY MÔ THAM GIA</span>
                  <span className="wbc-item-val">{participantCount} học viên tham dự</span>
                  <span className="wbc-item-sub">
                    {detail?.station_badge
                      ? `${detail.station_badge} · Nghệ nhân hướng dẫn 1-kèm-1`
                      : 'Đầy đủ dụng cụ riêng biệt kèm nghệ nhân hướng dẫn'}
                  </span>
                </div>
              </div>
            </div>

            {specialRequest.trim() && (
              <div className="wbc-note-box">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                <div>
                  <div className="wbc-note-title">GHI CHÚ GỬI NGHỆ NHÂN</div>
                  <p className="wbc-note-text">“{specialRequest.trim()}”</p>
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Representative Contact Review */}
          <div className="wb-card">
            <div className="wbc-card-head">
              <div className="wbc-card-head-left">
                <span className="wbc-icon-circle">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </span>
                <h3 className="wbc-card-heading">Thông tin người đặt chỗ (Đại diện)</h3>
              </div>

              <button
                type="button"
                className="wbc-edit-btn"
                onClick={() => onEditStep(3)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
                <span>Chỉnh sửa</span>
              </button>
            </div>

            <div className="wbc-contact-grid">
              <div className="wbc-contact-tile">
                <span className="wbc-item-label">HỌ VÀ TÊN</span>
                <span className="wbc-contact-val">{contactName.trim()}</span>
                <span className="wbc-contact-sub">
                  {isLoggedIn ? 'Thành viên LocalCraft' : 'Khách đại diện nhóm'}
                </span>
              </div>

              <div className="wbc-contact-tile">
                <span className="wbc-item-label">SỐ ĐIỆN THOẠI LIÊN HỆ</span>
                <span className="wbc-contact-val">{contactPhone.trim()}</span>
                <span className="wbc-contact-sub">Xác thực nhận SMS</span>
              </div>

              <div className="wbc-contact-tile">
                <span className="wbc-item-label">EMAIL NHẬN VÉ ĐIỆN TỬ</span>
                <span className="wbc-contact-val">{contactEmail.trim()}</span>
                <span className="wbc-contact-sub">Gửi kèm bản đồ dẫn đường</span>
              </div>
            </div>

            <div className="wbc-dispatch-note">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
              <span>
                Mã xác nhận điện tử và hướng dẫn chi tiết sơ đồ đường vào làng cổ sẽ được
                gửi qua SMS &amp; Email ngay sau khi đặt chỗ hoàn tất.
              </span>
            </div>
          </div>

          {/* Card 4: Transparent Policy & Final Agreement */}
          <div className="wbc-policy-card">
            <div className="wbc-policy-head">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <polyline points="9 12 11 14 15 10" />
              </svg>
              <h3 className="wbc-card-heading">
                Chính sách đặt chỗ &amp; Hoàn hủy minh bạch
              </h3>
            </div>

            <div className="wbc-policy-grid">
              <div className="wbc-policy-item">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <div>
                  <div className="wbc-policy-item-title">Chính sách linh hoạt</div>
                  <p className="wbc-policy-item-desc">
                    Miễn phí đổi lịch hoặc hủy chỗ hoàn tiền 100% trước 24 giờ diễn ra
                    workshop. Hỗ trợ dời ngày khi có việc phát sinh đột xuất.
                  </p>
                </div>
              </div>

              <div className="wbc-policy-item">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                </svg>
                <div>
                  <div className="wbc-policy-item-title">
                    Cam kết thành phẩm &amp; trải nghiệm
                  </div>
                  <p className="wbc-policy-item-desc">
                    {detail?.booking_policy_note ||
                      detail?.included_summary ||
                      'Tác phẩm thủ công được hoàn thiện dưới sự kèm cặp trực tiếp của nghệ nhân và đóng gói bảo quản an toàn khi bàn giao.'}
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="wbc-policy-more-btn"
              onClick={onOpenPolicy}
            >
              <span>Xem chính sách chi tiết và quy chế bảo tồn làng nghề</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </button>

            <div className="wbc-confirm-check-wrap">
              <label className="wb-checkbox-label">
                <input
                  type="checkbox"
                  className="wb-checkbox-input"
                  checked={confirmAgreed}
                  onChange={(e) => onChangeConfirmAgreed(e.target.checked)}
                />
                <span>
                  Tôi đã kiểm tra chính xác thông tin trên và đồng ý với{' '}
                  <button
                    type="button"
                    className="wb-policy-link"
                    style={{ color: '#002720' }}
                    onClick={onOpenPolicy}
                  >
                    Điều khoản dịch vụ
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    className="wb-policy-link"
                    style={{ color: '#002720' }}
                    onClick={onOpenPolicy}
                  >
                    Chính sách đặt workshop
                  </button>{' '}
                  của LocalCraft.
                </span>
              </label>
              {confirmError && (
                <div className="wb-field-error" style={{ marginTop: 6 }}>
                  {confirmError}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* STEP 2 RIGHT COLUMN — COST SUMMARY + HERITAGE IMPACT */}
        <aside className="wbc-right-col">
          <div className="wbc-cost-card">
            <div className="wbc-cost-head">
              <h3 className="wbc-card-heading">Tóm tắt chi phí đặt chỗ</h3>
              <span className="wbc-reserve-pill">Cấp mã QR tức thì</span>
            </div>

            <div className="wb-price-list">
              <div className="wb-price-row tuition">
                <span>
                  Giá workshop ({formatVND(unitPrice)} × {participantCount} người)
                </span>
                <span className="wb-price-row-val">{formatVND(totalAmount)}</span>
              </div>

              {includedPerks.map((perk: any, idx: number) => {
                const label = typeof perk === 'string' ? perk : perk?.label || '';
                const badge = typeof perk === 'string' ? 'Bao gồm' : perk?.badge || 'Bao gồm';
                if (!label) return null;
                const badgeLower = badge.toLowerCase();
                const isHighlight =
                  badgeLower.includes('miễn phí') || badgeLower.includes('bao gồm');
                return (
                  <div key={idx} className="wb-price-row">
                    <span>{label}</span>
                    <span className={isHighlight ? 'wbc-perk-clay' : 'wbc-perk-ink'}>
                      {badge}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="wb-price-divider" />

            <div>
              <div className="wb-total-row" style={{ alignItems: 'flex-start' }}>
                <div className="wb-total-label" style={{ paddingTop: 6 }}>
                  Tổng thanh toán
                </div>
                <div>
                  <div className="wb-total-amount">{formatVND(totalAmount)}</div>
                  <div className="wbc-vnd-note">VND (Việt Nam Đồng)</div>
                </div>
              </div>
              <div className="wbc-vat-note" style={{ marginTop: 6 }}>
                * Đã bao gồm thuế VAT &amp; toàn bộ dụng cụ thực hành tại xưởng.
              </div>
            </div>

            {/* Heritage Certification Strip */}
            <div className="wbc-cert-strip">
              <img
                src={workshop.cover_image_url || BOOKING_FALLBACK_IMG}
                alt={detail?.heritage_cert_label || workshop.workshop_name}
                className="wbc-cert-thumb"
              />
              <div>
                <div className="wbc-cert-title">
                  {detail?.heritage_cert_label || 'Chứng nhận thủ công nguyên bản'}
                </div>
                <div className="wbc-cert-desc">
                  Được thực hiện trực tiếp dưới sự dẫn dắt của nghệ nhân gia truyền
                </div>
              </div>
            </div>

            {!isLoggedIn && !hasAuthToken && (
              <div className="wb-auth-notice">
                <span>Đăng nhập để xác nhận giữ chỗ &amp; nhận vé điện tử.</span>
                <button type="button" onClick={onNavigateToLogin}>
                  Đăng nhập
                </button>
              </div>
            )}

            <div className="wbc-cta-stack">
              <button
                type="button"
                className="wb-submit-btn"
                disabled={isSubmitting}
                onClick={onSubmitBooking}
              >
                <span>
                  {isSubmitting ? 'Đang chuyển sang thanh toán...' : 'Tiếp tục thanh toán'}
                </span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </button>

              <button
                type="button"
                className="wbc-secondary-btn"
                onClick={() => onEditStep(1)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Quay lại chỉnh sửa lịch</span>
              </button>
            </div>

            <div className="wbc-trust-list">
              <div className="wbc-trust-line">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
                <span>Bảo chứng uy tín Hiệp hội Làng nghề truyền thống VN</span>
              </div>
              <div className="wbc-trust-line">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
                <span>Cam kết minh bạch: Không phát sinh chi phí phụ tại xưởng</span>
              </div>
              <div className="wbc-trust-line">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span>
                  Hỗ trợ du khách 24/7 qua hotline chuyên biệt <strong>1900 6868</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Dark Forest Heritage Impact Card */}
          <div className="wbc-impact-card">
            <span className="wbc-impact-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </span>
            <div>
              <h4 className="wbc-impact-title">100% Doanh thu hỗ trợ nghệ nhân</h4>
              <p className="wbc-impact-desc">
                Mỗi lượt tham gia trực tiếp đóng góp vào quỹ bảo tồn nghề thủ công cổ và
                truyền dạy nghề cho thế hệ trẻ tại{' '}
                {villageInfo?.village_name || workshop.village_name}.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
};

export default WorkshopBookingConfirmStep;
