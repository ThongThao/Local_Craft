import React from 'react';
import {
  PaymentMethodCode,
  WorkshopDetailDto,
  WorkshopSessionDto,
} from '@/services/api';
import {
  BOOKING_FALLBACK_IMG,
  formatFullDateVN,
  formatTimeRange,
  formatVND,
} from './bookingUtils';

export interface OrderPaymentSummaryItem {
  id: number;
  productName: string;
  variantMeta?: string;
  villageName?: string;
  imageUrl?: string | null;
  quantity: number;
  lineTotal: number;
}

export interface OrderPaymentSummary {
  recipientName: string;
  recipientPhone: string;
  recipientEmail?: string;
  shippingAddress: string;
  shippingNote?: string;
  subtotal: number;
  shippingFee: number;
  totalAmount: number;
  totalQuantity: number;
  villageCount: number;
  coverImageUrl?: string | null;
  primaryProductName: string;
  items: OrderPaymentSummaryItem[];
}

export interface WorkshopBookingPaymentStepProps {
  workshop?: WorkshopDetailDto;
  selectedDateKey?: string;
  selectedSession?: WorkshopSessionDto | null;
  participantCount?: number;
  unitPrice?: number;
  totalAmount: number;
  artisanDisplayName?: string;
  orderSummary?: OrderPaymentSummary | null;
  paymentMethod: PaymentMethodCode;
  isLoggedIn: boolean;
  hasAuthToken: boolean;
  isProcessingPayment: boolean;
  onSelectPaymentMethod: (method: PaymentMethodCode) => void;
  onBackToConfirm: () => void;
  onNavigateToLogin?: () => void;
  onPayNow: () => void;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  VNPAY: 'VNPay (VNPAY-QR / ATM / Thẻ quốc tế)',
  MOMO: 'Ví điện tử MoMo',
  VIETQR: 'Chuyển khoản ngân hàng (VietQR)',
  COD: 'Thanh toán khi nhận hàng (COD)',
};

export const WorkshopBookingPaymentStep: React.FC<WorkshopBookingPaymentStepProps> = ({
  workshop,
  selectedDateKey = '',
  selectedSession = null,
  participantCount = 1,
  unitPrice = 0,
  totalAmount,
  artisanDisplayName = '',
  orderSummary = null,
  paymentMethod,
  isLoggedIn,
  hasAuthToken,
  isProcessingPayment,
  onSelectPaymentMethod,
  onBackToConfirm,
  onNavigateToLogin,
  onPayNow,
}) => {
  const isProductOrder = Boolean(orderSummary);
  const villageInfo = workshop?.village_info || null;
  const villageLocationText = villageInfo
    ? [villageInfo.village_name, villageInfo.district, villageInfo.province]
        .filter(Boolean)
        .join(', ')
    : workshop?.location_address || '';

  const scheduleText = selectedSession
    ? `${formatFullDateVN(selectedDateKey)} · ${formatTimeRange(
        selectedSession.start_at,
        selectedSession.end_at
      ).replace('-', '–')}`
    : selectedDateKey
      ? formatFullDateVN(selectedDateKey)
      : '';

  const displaySubtotal = isProductOrder ? orderSummary!.subtotal : totalAmount;
  const displayGrandTotal = isProductOrder ? orderSummary!.totalAmount : totalAmount;

  return (
    <section className="wb-container">
      <div className="wbp-grid">
        {/* LEFT COLUMN — TRANSACTION INFORMATION CARD */}
        <div className="wb-card wbp-tx-card">
          <div className="wbp-tx-head">
            <div className="wbp-tx-title-row">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
              <h2 className="wbp-tx-heading">Thông tin giao dịch</h2>
            </div>

            <div className="wbp-type-tabs" role="tablist" aria-label="Loại giao dịch">
              <span
                className={`wbp-type-tab ${!isProductOrder ? 'active' : 'muted'}`}
                role="tab"
                aria-selected={!isProductOrder}
              >
                Giao dịch Workshop
              </span>
              <span
                className={`wbp-type-tab ${isProductOrder ? 'active' : 'muted'}`}
                role="tab"
                aria-selected={isProductOrder}
              >
                Đơn hàng Sản phẩm
              </span>
            </div>
          </div>

          {isProductOrder && orderSummary ? (
            <>
              {/* Product Order Cover Banner */}
              <div className="wbp-cover-wrap">
                <img
                  src={orderSummary.coverImageUrl || BOOKING_FALLBACK_IMG}
                  alt={orderSummary.primaryProductName}
                  className="wbp-cover-img"
                />
                <span className="wbp-cover-badge">ĐƠN HÀNG THỦ CÔNG</span>
              </div>

              {/* Order Title & Summary */}
              <div>
                <h3 className="wbp-ws-name">
                  {orderSummary.items.length === 1
                    ? orderSummary.primaryProductName
                    : `${orderSummary.primaryProductName} (+${orderSummary.items.length - 1} tác phẩm khác)`}
                </h3>
                <div className="wbp-artisan-row">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  </svg>
                  <span>
                    {orderSummary.totalQuantity} sản phẩm · {orderSummary.villageCount} kiện hàng từ làng nghề
                  </span>
                </div>
              </div>

              {/* Product Items Breakdown */}
              <div className="chk-pay-items-list">
                {orderSummary.items.map((item) => (
                  <div key={item.id} className="chk-pay-item-row">
                    <div className="chk-pay-item-left">
                      <img
                        src={item.imageUrl || BOOKING_FALLBACK_IMG}
                        alt={item.productName}
                        className="chk-pay-item-thumb"
                      />
                      <div className="chk-pay-item-info">
                        <div className="chk-pay-item-name">{item.productName}</div>
                        <div className="chk-pay-item-meta">
                          {[item.variantMeta, item.villageName].filter(Boolean).join(' • ')} · SL: {item.quantity}
                        </div>
                      </div>
                    </div>
                    <span className="chk-pay-item-price">{formatVND(item.lineTotal)}</span>
                  </div>
                ))}
              </div>

              {/* Key Delivery Details Box */}
              <div className="wbp-detail-box">
                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                    <span>Người nhận</span>
                  </span>
                  <span className="wbp-detail-val">
                    {orderSummary.recipientName} · {orderSummary.recipientPhone}
                  </span>
                </div>

                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span>Giao đến</span>
                  </span>
                  <span className="wbp-detail-val">{orderSummary.shippingAddress}</span>
                </div>

                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <rect x="1" y="3" width="15" height="13" />
                      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                      <circle cx="5.5" cy="18.5" r="2.5" />
                      <circle cx="18.5" cy="18.5" r="2.5" />
                    </svg>
                    <span>Vận chuyển</span>
                  </span>
                  <span className="wbp-detail-val">
                    {formatVND(orderSummary.shippingFee)} ({orderSummary.villageCount} kiện)
                  </span>
                </div>

                {orderSummary.shippingNote && (
                  <div className="wbp-detail-row">
                    <span className="wbp-detail-label">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                      </svg>
                      <span>Ghi chú</span>
                    </span>
                    <span className="wbp-detail-val">{orderSummary.shippingNote}</span>
                  </div>
                )}
              </div>
            </>
          ) : workshop ? (
            <>
              {/* Workshop Cover Banner */}
              <div className="wbp-cover-wrap">
                <img
                  src={workshop.cover_image_url || BOOKING_FALLBACK_IMG}
                  alt={workshop.workshop_name}
                  className="wbp-cover-img"
                />
                <span className="wbp-cover-badge">WORKSHOP DI SẢN</span>
              </div>

              {/* Title & Artisan */}
              <div>
                <h3 className="wbp-ws-name">{workshop.workshop_name}</h3>
                <div className="wbp-artisan-row">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  <span>{artisanDisplayName}</span>
                </div>
              </div>

              {/* Key Details Box */}
              <div className="wbp-detail-box">
                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span>Làng nghề</span>
                  </span>
                  <span className="wbp-detail-val">{villageLocationText}</span>
                </div>

                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                    <span>Thời gian</span>
                  </span>
                  <span className="wbp-detail-val">{scheduleText}</span>
                </div>

                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    </svg>
                    <span>Số người</span>
                  </span>
                  <span className="wbp-detail-val">{participantCount} người tham gia</span>
                </div>

                <div className="wbp-detail-row">
                  <span className="wbp-detail-label">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                      <line x1="7" y1="7" x2="7.01" y2="7" />
                    </svg>
                    <span>Đơn giá</span>
                  </span>
                  <span className="wbp-detail-val">{formatVND(unitPrice)} / người</span>
                </div>
              </div>
            </>
          ) : null}

          <div className="wbp-subtotal-row">
            <span className="wbp-subtotal-label">Tạm tính</span>
            <span className="wbp-subtotal-val">{formatVND(displaySubtotal)}</span>
          </div>
        </div>

        {/* RIGHT COLUMN — PAYMENT METHODS + TOTAL SUMMARY */}
        <div className="wbp-right-col">
          {/* Card 1: Payment Methods */}
          <div className="wb-card">
            <div className="wbp-methods-head">
              <h2 className="wbp-tx-heading">Phương thức thanh toán</h2>
              <span className="wbp-methods-hint">Chọn 1 phương thức</span>
            </div>

            <div className="wbp-methods-list" role="radiogroup" aria-label="Phương thức thanh toán">
              {/* Option 1: VNPay */}
              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === 'VNPAY'}
                className={`wbp-method-item ${paymentMethod === 'VNPAY' ? 'active' : ''}`}
                onClick={() => onSelectPaymentMethod('VNPAY')}
              >
                <div className="wbp-method-left">
                  <span className="wbp-method-icon vnpay">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="5" width="20" height="14" rx="2" />
                      <line x1="2" y1="10" x2="22" y2="10" />
                    </svg>
                  </span>
                  <div className="wbp-method-copy">
                    <span className="wbp-method-name">Thanh toán qua VNPay</span>
                    <span className="wbp-method-desc">
                      Quét mã VNPAY-QR hoặc thẻ ATM / Visa / Mastercard
                    </span>
                  </div>
                </div>

                <span className="wbp-method-check">
                  {paymentMethod === 'VNPAY' && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </span>
              </button>

              {/* Option 2: MoMo (Coming soon - prevents fake unverified payment) */}
              <button
                type="button"
                role="radio"
                aria-checked={false}
                disabled
                className="wbp-method-item disabled"
              >
                <div className="wbp-method-left">
                  <span className="wbp-method-icon momo">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
                      <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
                      <path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
                    </svg>
                  </span>
                  <div className="wbp-method-copy">
                    <div className="wbp-method-title-row">
                      <span className="wbp-method-name">Thanh toán qua MoMo</span>
                      <span className="wbp-method-disabled-pill">Sắp ra mắt</span>
                    </div>
                    <span className="wbp-method-desc">
                      Đang tích hợp cổng đối soát trực tiếp MoMo
                    </span>
                  </div>
                </div>
              </button>

              {/* Option 3: VietQR (Coming soon - prevents fake unverified payment) */}
              <button
                type="button"
                role="radio"
                aria-checked={false}
                disabled
                className="wbp-method-item disabled"
              >
                <div className="wbp-method-left">
                  <span className="wbp-method-icon vietqr">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="3" width="7" height="7" />
                      <rect x="14" y="3" width="7" height="7" />
                      <rect x="3" y="14" width="7" height="7" />
                      <path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3" />
                    </svg>
                  </span>
                  <div className="wbp-method-copy">
                    <div className="wbp-method-title-row">
                      <span className="wbp-method-name">Chuyển khoản ngân hàng (VietQR)</span>
                      <span className="wbp-method-disabled-pill">Sắp ra mắt</span>
                    </div>
                    <span className="wbp-method-desc">
                      Vui lòng chọn VNPay để quét mã QR ngân hàng 24/7
                    </span>
                  </div>
                </div>
              </button>

              {/* Option 4: COD (Enabled for Product Orders, Disabled for Workshop) */}
              <button
                type="button"
                role="radio"
                aria-checked={isProductOrder && paymentMethod === 'COD'}
                disabled={!isProductOrder}
                className={`wbp-method-item ${
                  !isProductOrder
                    ? 'disabled'
                    : paymentMethod === 'COD'
                      ? 'active'
                      : ''
                }`}
                onClick={() => isProductOrder && onSelectPaymentMethod('COD')}
              >
                <div className="wbp-method-left">
                  <span className="wbp-method-icon cod">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="1" y="3" width="15" height="13" />
                      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                      <circle cx="5.5" cy="18.5" r="2.5" />
                      <circle cx="18.5" cy="18.5" r="2.5" />
                    </svg>
                  </span>
                  <div className="wbp-method-copy">
                    <div className="wbp-method-title-row">
                      <span className="wbp-method-name">Thanh toán khi nhận hàng (COD)</span>
                      {!isProductOrder && (
                        <span className="wbp-method-disabled-pill">
                          Không áp dụng cho workshop
                        </span>
                      )}
                    </div>
                    <span className="wbp-method-desc">
                      Kiểm tra kiện hàng thủ công nguyên vẹn rồi thanh toán tiền mặt
                    </span>
                  </div>
                </div>

                <span className="wbp-method-check">
                  {isProductOrder && paymentMethod === 'COD' && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* Card 2: Total Payment & CTA */}
          <div className="wb-card wbp-total-card">
            <div className="wbp-total-rows">
              <h2 className="wbp-tx-heading" style={{ marginBottom: 4 }}>
                Tổng thanh toán
              </h2>

              <div className="wbp-total-line">
                <span>Tạm tính</span>
                <strong>{formatVND(displaySubtotal)}</strong>
              </div>

              {isProductOrder && orderSummary ? (
                <div className="wbp-total-line">
                  <span>Phí vận chuyển ({orderSummary.villageCount} kiện)</span>
                  <strong>{formatVND(orderSummary.shippingFee)}</strong>
                </div>
              ) : (
                <div className="wbp-total-line">
                  <span>Phí dịch vụ</span>
                  <span className="free">Miễn phí</span>
                </div>
              )}

              <div className="wbp-grand-box">
                <span className="wbp-grand-label">Tổng thanh toán</span>
                <span className="wbp-grand-amount">{formatVND(displayGrandTotal)}</span>
              </div>
            </div>

            {!isLoggedIn && !hasAuthToken && (
              <div className="wb-auth-notice">
                <span>
                  {isProductOrder
                    ? 'Đăng nhập để hoàn tất đặt hàng & theo dõi đơn.'
                    : 'Đăng nhập để thực hiện thanh toán & nhận vé điện tử.'}
                </span>
                <button type="button" onClick={onNavigateToLogin}>
                  Đăng nhập
                </button>
              </div>
            )}

            <div className="wbp-actions-row">
              <button
                type="button"
                className="wbp-pay-btn"
                disabled={isProcessingPayment}
                onClick={onPayNow}
              >
                <span>
                  {isProcessingPayment
                    ? 'Đang xử lý...'
                    : isProductOrder && paymentMethod === 'COD'
                      ? 'Xác nhận đặt hàng (COD) →'
                      : 'Thanh toán ngay →'}
                </span>
              </button>

              <button
                type="button"
                className="wbp-back-btn"
                disabled={isProcessingPayment}
                onClick={onBackToConfirm}
              >
                Quay lại
              </button>
            </div>

            <div className="wbp-security-row">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>
                Giao dịch được bảo mật và xử lý an toàn qua cổng thanh toán đối tác.
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default WorkshopBookingPaymentStep;
