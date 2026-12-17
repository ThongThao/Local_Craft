import React from 'react';
import { BookingDto, PaymentDto } from '@/services/api';
import {
  BOOKING_FALLBACK_IMG,
  formatFullDateVN,
  formatTimeRange,
  formatVND,
  toDateKey,
} from '@/features/workshops/bookingUtils';

export type PaymentResultStatus = 'SUCCESS' | 'FAILED' | 'PROCESSING' | 'REFUND_REQUIRED';

export interface PaymentResultViewProps {
  status: PaymentResultStatus;
  payment?: PaymentDto | null;
  booking?: BookingDto | null;
  order?: {
    order_id: number;
    order_code: string;
    village_name?: string;
    total_amount: string;
    status: string;
    payment_status: string;
    refund_required?: boolean;
  } | null;
  orders?: Array<{
    order_id: number;
    order_code: string;
    village_name?: string;
    total_amount: string;
    status: string;
    payment_status: string;
    refund_required?: boolean;
  }>;
  refundAmount?: string;
  succeededAmount?: string;
  responseCode?: string;
  responseMessage?: string;
  bankCode?: string;
  vnpTransactionNo?: string;
  payDateRaw?: string;
  onBackToHome?: () => void;
  onBackToPayment?: () => void;
  onViewBookingDetail?: () => void;
  onContinueExplore?: () => void;
  onRetryPayment?: () => void;
}

const formatMethodLabel = (method?: string, bankCode?: string): string => {
  const m = (method || '').toUpperCase();
  if (m.includes('VNPAY')) {
    return bankCode ? `Thanh toán qua VNPay (${bankCode})` : 'Thanh toán qua VNPay';
  }
  if (m === 'MOMO') return 'Thanh toán qua ví MoMo';
  if (m === 'VIETQR') return 'Chuyển khoản ngân hàng (VietQR)';
  if (m === 'COD') return 'Thanh toán khi nhận hàng (COD)';
  return method || 'Cổng thanh toán điện tử';
};

const formatDateTimeVN = (isoOrRaw?: string | null): string => {
  if (!isoOrRaw) return 'Vừa xong';
  // VNPay YYYYMMDDHHMMSS format
  if (/^\d{14}$/.test(isoOrRaw)) {
    const yyyy = isoOrRaw.slice(0, 4);
    const mm = isoOrRaw.slice(4, 6);
    const dd = isoOrRaw.slice(6, 8);
    const hh = isoOrRaw.slice(8, 10);
    const mi = isoOrRaw.slice(10, 12);
    const ss = isoOrRaw.slice(12, 14);
    return `${dd}/${mm}/${yyyy} · ${hh}:${mi}:${ss}`;
  }
  const d = new Date(isoOrRaw);
  if (Number.isNaN(d.getTime())) return isoOrRaw;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} · ${hh}:${mi}:${ss}`;
};

const getBookingStatusMeta = (
  status?: string
): { label: string; className: 'pending' | 'confirmed' | 'failed' } => {
  switch ((status || 'PENDING').toUpperCase()) {
    case 'CONFIRMED':
      return { label: 'Đã xác nhận', className: 'confirmed' };
    case 'CHECKED_IN':
      return { label: 'Đã check-in', className: 'confirmed' };
    case 'NO_SHOW':
      return { label: 'Không tham gia', className: 'failed' };
    case 'CANCELLED':
    case 'EXPIRED':
      return { label: 'Đã hủy', className: 'failed' };
    default:
      return { label: 'Chờ xác nhận', className: 'pending' };
  }
};

const getOrderStatusMeta = (
  status?: string
): { label: string; className: 'pending' | 'confirmed' | 'failed' } => {
  switch ((status || 'PENDING').toUpperCase()) {
    case 'CONFIRMED':
      return { label: 'Đã xác nhận', className: 'confirmed' };
    case 'PROCESSING':
      return { label: 'Đang xử lý', className: 'pending' };
    case 'SHIPPED':
      return { label: 'Đang giao hàng', className: 'confirmed' };
    case 'DELIVERED':
      return { label: 'Đã giao hàng', className: 'confirmed' };
    case 'COMPLETED':
      return { label: 'Hoàn tất', className: 'confirmed' };
    case 'CANCELLED':
      return { label: 'Đã hủy', className: 'failed' };
    default:
      return { label: 'Chờ xác nhận', className: 'pending' };
  }
};

const getOrderPaymentStatusLabel = (paymentStatus?: string): string => {
  switch ((paymentStatus || 'UNPAID').toUpperCase()) {
    case 'PAID':
      return 'Đã thanh toán';
    case 'REFUNDED':
      return 'Đã hoàn tiền';
    case 'PARTIALLY_REFUNDED':
      return 'Hoàn tiền một phần';
    case 'FAILED':
      return 'Thanh toán thất bại';
    default:
      return 'Chưa thanh toán';
  }
};

export const PaymentResultView: React.FC<PaymentResultViewProps> = ({
  status,
  payment = null,
  booking = null,
  order = null,
  orders = [],
  refundAmount,
  succeededAmount,
  responseCode,
  responseMessage,
  bankCode,
  vnpTransactionNo,
  payDateRaw,
  onViewBookingDetail,
  onContinueExplore,
  onRetryPayment,
}) => {
  const isCodOrder = (payment?.payment_method || '').toUpperCase() === 'COD';
  const amountValue = payment?.amount || booking?.total_amount || order?.total_amount || 0;
  const txTimeDisplay = formatDateTimeVN(
    payDateRaw || payment?.paid_at || payment?.created_at || booking?.created_at
  );
  const gatewayRef =
    vnpTransactionNo || payment?.provider_transaction_id || (status === 'SUCCESS' ? 'Đã đối soát' : '—');
  const bookingStatusMeta =
    status === 'FAILED' && (booking?.status || 'PENDING').toUpperCase() === 'PENDING'
      ? { label: 'Chờ thanh toán', className: 'failed' as const }
      : getBookingStatusMeta(booking?.status);

  return (
    <div className="wpr-container">
      {/* 3. Hero Result Banner Card */}
      <section className="wpr-hero-card">
        <div className="wpr-hero-inner">
          {status === 'SUCCESS' ? (
            <>
              <div className="wpr-status-circle success">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <h1 className="wpr-hero-title">
                {isCodOrder ? 'Đặt hàng thành công!' : 'Thanh toán thành công!'}
              </h1>
              <p className="wpr-hero-sub">
                {isCodOrder
                  ? 'Đơn hàng thủ công của bạn đã được chuyển đến các làng nghề để đóng gói. Bạn sẽ thanh toán khi nhận hàng.'
                  : 'Giao dịch của bạn đã được ghi nhận.'}
                {booking && booking.status === 'PENDING'
                  ? ' Đơn đặt chỗ đang chờ làng nghề xác nhận lịch trải nghiệm.'
                  : ''}
              </p>
              <div className="wpr-hero-amount">{formatVND(amountValue)}</div>
            </>
          ) : status === 'PROCESSING' ? (
            <>
              <div className="wpr-status-circle processing">
                <div className="vnp-spinner" style={{ width: 34, height: 34, borderWidth: 3 }} />
              </div>
              <h1 className="wpr-hero-title">Đang xác thực giao dịch...</h1>
              <p className="wpr-hero-sub">
                Vui lòng đợi trong giây lát trong khi hệ thống đối soát kết quả với cổng thanh
                toán.
              </p>
              {Number(amountValue) > 0 && (
                <div className="wpr-hero-amount">{formatVND(amountValue)}</div>
              )}
            </>
          ) : status === 'REFUND_REQUIRED' ? (
            <>
              <div
                className="wpr-status-circle pending"
                style={{
                  background: '#FEF3C7',
                  color: '#B45309',
                  border: '2px solid #F59E0B',
                }}
              >
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
              <h1 className="wpr-hero-title">
                {Number(succeededAmount || 0) > 0
                  ? 'Hoàn tất một phần — Ghi nhận hoàn tiền'
                  : 'Đã ghi nhận yêu cầu hoàn tiền'}
              </h1>
              <p className="wpr-hero-sub">
                {responseMessage ||
                  'Giao dịch đã được trừ tiền nhưng đơn hàng/đặt chỗ đã bị hủy hoặc đã được thanh toán trước đó. Hệ thống đã tự động tạo yêu cầu hoàn tiền cho bạn.'}
              </p>
              {Number(refundAmount || amountValue) > 0 && (
                <div className="wpr-hero-amount">
                  {Number(succeededAmount || 0) > 0
                    ? `Hoàn: ${formatVND(refundAmount || 0)} · Đã xác nhận: ${formatVND(succeededAmount || 0)}`
                    : formatVND(refundAmount || amountValue)}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="wpr-status-circle fail">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </div>
              <h1 className="wpr-hero-title">
                {responseCode === '24' ? 'Giao dịch đã bị hủy' : 'Thanh toán chưa thành công'}
              </h1>
              <p className="wpr-hero-sub">
                {responseMessage ||
                  'Không thể hoàn tất giao dịch thanh toán. Vui lòng thử lại hoặc chọn phương thức khác.'}
              </p>
              {Number(amountValue) > 0 && (
                <div className="wpr-hero-amount fail">{formatVND(amountValue)}</div>
              )}
            </>
          )}
        </div>
      </section>

      {/* 4. Two Detail Cards: Transaction Info + Booking/Order Info */}
      {(payment || booking || order) && (
        <section className="wpr-cards-grid">
          {/* Left Card: Transaction Information */}
          <article className="wpr-detail-card">
            <div className="wpr-card-head">
              <h2 className="wpr-card-title">Thông tin giao dịch</h2>
              <span
                className={`wpr-badge ${
                  status === 'SUCCESS'
                    ? isCodOrder
                      ? 'pending'
                      : 'paid'
                    : status === 'PROCESSING' || status === 'REFUND_REQUIRED'
                      ? 'pending'
                      : 'failed'
                }`}
              >
                {status === 'SUCCESS'
                  ? isCodOrder
                    ? 'Thanh toán khi nhận hàng'
                    : 'Đã thanh toán'
                  : status === 'REFUND_REQUIRED'
                    ? 'Chờ hoàn tiền'
                  : status === 'PROCESSING'
                    ? 'Đang xử lý'
                    : responseCode === '24'
                      ? 'Đã hủy'
                      : 'Thất bại'}
              </span>
            </div>

            <div className="wpr-card-body">
              <div className="wpr-kv-list">
                <div className="wpr-kv-row">
                  <span className="wpr-kv-label">Mã giao dịch</span>
                  <span className="wpr-kv-val strong">
                    {payment?.payment_code || 'Đang cập nhật'}
                  </span>
                </div>

                <div className="wpr-kv-row">
                  <span className="wpr-kv-label">
                    {booking ? 'Mã đặt chỗ' : 'Mã đơn hàng'}
                  </span>
                  <span className="wpr-kv-val strong">
                    {booking?.booking_code ||
                      (orders.length > 1
                        ? orders.map((o) => o.order_code).join(', ')
                        : order?.order_code || '—')}
                  </span>
                </div>

                <div className="wpr-kv-row">
                  <span className="wpr-kv-label">Ngày &amp; giờ giao dịch</span>
                  <span className="wpr-kv-val">{txTimeDisplay}</span>
                </div>

                <div className="wpr-kv-row">
                  <span className="wpr-kv-label">Phương thức thanh toán</span>
                  <span className="wpr-kv-val">
                    {formatMethodLabel(payment?.payment_method, bankCode)}
                  </span>
                </div>

                <div className="wpr-kv-row">
                  <span className="wpr-kv-label">Mã tham chiếu cổng thanh toán</span>
                  <span className="wpr-kv-val strong">{gatewayRef}</span>
                </div>
              </div>

              <div className="wpr-amount-pill-row">
                <span className="wpr-amount-pill-label">Số tiền giao dịch</span>
                <span className="wpr-amount-pill-val">{formatVND(amountValue)}</span>
              </div>
            </div>
          </article>

          {/* Right Card: Booking / Order Information */}
          {booking ? (
            <article className="wpr-detail-card">
              <div className="wpr-card-head">
                <h2 className="wpr-card-title">Thông tin đặt chỗ</h2>
                <span className={`wpr-badge ${bookingStatusMeta.className}`}>
                  {bookingStatusMeta.label}
                </span>
              </div>

              <div className="wpr-card-body">
                <div className="wpr-ws-preview">
                  <img
                    src={booking.workshop_image || BOOKING_FALLBACK_IMG}
                    alt={booking.workshop_name}
                    className="wpr-ws-thumb"
                  />
                  <div>
                    <span className="wpr-ws-eyebrow">WORKSHOP TRẢI NGHIỆM</span>
                    <h3 className="wpr-ws-title">{booking.workshop_name}</h3>
                  </div>
                </div>

                <div className="wpr-kv-list">
                  <div className="wpr-kv-row">
                    <span className="wpr-kv-label">Nghệ nhân hướng dẫn</span>
                    <span className="wpr-kv-val strong">
                      {booking.artisan_name || 'Nghệ nhân bản địa'}
                    </span>
                  </div>

                  <div className="wpr-kv-row">
                    <span className="wpr-kv-label">Ngày &amp; giờ tham gia</span>
                    <span className="wpr-kv-val">
                      {formatFullDateVN(toDateKey(booking.start_at))} ·{' '}
                      {formatTimeRange(booking.start_at, booking.end_at).replace('-', '–')}
                    </span>
                  </div>

                  <div className="wpr-kv-row">
                    <span className="wpr-kv-label">Số người tham gia</span>
                    <span className="wpr-kv-val">
                      {booking.participant_count} người tham gia
                    </span>
                  </div>

                  {booking.location_address && (
                    <div className="wpr-kv-row">
                      <span className="wpr-kv-label">Địa điểm xưởng</span>
                      <span className="wpr-kv-val">{booking.location_address}</span>
                    </div>
                  )}
                </div>

                {status === 'SUCCESS' && booking.status === 'PENDING' && (
                  <div className="wpr-pending-note">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    <span>
                      Đơn đặt chỗ đang ở trạng thái <strong>Chờ xác nhận</strong>. Làng nghề sẽ
                      xác nhận lịch trải nghiệm và gửi thông báo qua Email/SMS cho bạn.
                    </span>
                  </div>
                )}
              </div>
            </article>
          ) : order ? (() => {
            const orderMeta = getOrderStatusMeta(order.status);
            return (
            <article className="wpr-detail-card">
              <div className="wpr-card-head">
                <h2 className="wpr-card-title">
                  {orders.length > 1
                    ? `Thông tin ${orders.length} đơn hàng theo làng nghề`
                    : 'Thông tin đơn hàng'}
                </h2>
                <span
                  className={`wpr-badge ${
                    status === 'FAILED'
                      ? 'failed'
                      : status === 'REFUND_REQUIRED'
                        ? 'pending'
                        : orderMeta.className
                  }`}
                >
                  {status === 'REFUND_REQUIRED'
                    ? 'Đang chờ hoàn tiền'
                    : status === 'FAILED'
                      ? 'Chưa thanh toán'
                      : orderMeta.label}
                </span>
              </div>
              <div className="wpr-card-body">
                {orders.length > 1 ? (
                  <div className="wpr-kv-list">
                    {orders.map((o) => {
                      const itemMeta = getOrderStatusMeta(o.status);
                      return (
                        <div key={o.order_id} className="wpr-kv-row">
                          <span className="wpr-kv-label">
                            {o.village_name ? `${o.order_code} · ${o.village_name}` : o.order_code}{' '}
                            <em style={{ fontSize: 12, color: o.refund_required ? '#B45309' : '#005144' }}>
                              ({o.refund_required ? 'Chờ hoàn tiền' : itemMeta.label})
                            </em>
                          </span>
                          <span className="wpr-kv-val strong">{formatVND(o.total_amount)}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="wpr-kv-list">
                    <div className="wpr-kv-row">
                      <span className="wpr-kv-label">Mã đơn hàng</span>
                      <span className="wpr-kv-val strong">{order.order_code}</span>
                    </div>
                    {order.village_name && (
                      <div className="wpr-kv-row">
                        <span className="wpr-kv-label">Làng nghề</span>
                        <span className="wpr-kv-val">{order.village_name}</span>
                      </div>
                    )}
                    <div className="wpr-kv-row">
                      <span className="wpr-kv-label">Trạng thái đơn hàng</span>
                      <span className="wpr-kv-val">{orderMeta.label}</span>
                    </div>
                    <div className="wpr-kv-row">
                      <span className="wpr-kv-label">Trạng thái thanh toán</span>
                      <span className="wpr-kv-val">
                        {getOrderPaymentStatusLabel(order.payment_status)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </article>
            );
          })() : null}
        </section>
      )}

      {/* 5. Centered Action Buttons */}
      <div className="wpr-actions">
        {status === 'SUCCESS' || status === 'REFUND_REQUIRED' ? (
          <>
            <button
              type="button"
              className="wpr-btn-primary"
              onClick={onViewBookingDetail}
            >
              {order && !booking ? 'Xem đơn hàng của tôi' : 'Xem chi tiết đặt chỗ'}
            </button>
            <button
              type="button"
              className="wpr-btn-secondary"
              onClick={onContinueExplore}
            >
              Tiếp tục khám phá
            </button>
          </>
        ) : status === 'FAILED' ? (
          <>
            {onRetryPayment && (
              <button
                type="button"
                className="wpr-btn-primary"
                onClick={onRetryPayment}
              >
                Thử thanh toán lại
              </button>
            )}
            {onViewBookingDetail && (
              <button
                type="button"
                className="wpr-btn-secondary"
                onClick={onViewBookingDetail}
              >
                {order && !booking ? 'Xem đơn hàng của tôi' : 'Xem đặt chỗ của tôi'}
              </button>
            )}
            <button
              type="button"
              className="wpr-btn-secondary"
              onClick={onContinueExplore}
            >
              Tiếp tục khám phá
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
};

export default PaymentResultView;
