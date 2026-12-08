import React, { useState, useEffect, useCallback } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import { paymentsApi, VnpayReturnData } from '@/services/api';
import { formatVND } from '@/features/workshops/bookingUtils';
import PaymentResultView, { PaymentResultStatus } from './PaymentResultView';

interface VnpayReturnPageProps {
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onRetryWorkshopBooking?: (slugOrId: string | number) => void;
  onViewBookingDetail?: (bookingId: number) => void;
  onNavigateToLogin?: () => void;
  onNavigateToProfile?: (tab?: 'profile' | 'orders' | 'workshops') => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    full_name?: string;
    avatarUrl?: string;
    avatar_url?: string;
    roles?: string[];
  } | null;
}

export const VnpayReturnPage: React.FC<VnpayReturnPageProps> = ({
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onRetryWorkshopBooking,
  onViewBookingDetail,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [querySearch, setQuerySearch] = useState<string>(() => window.location.search);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [isRetryingPayment, setIsRetryingPayment] = useState<boolean>(false);
  const [result, setResult] = useState<VnpayReturnData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const urlParams = new URLSearchParams(querySearch);
  const isDevSimulatorMode =
    urlParams.get('mode') === 'dev-sim' && !urlParams.get('vnp_SecureHash');

  const simPaymentCode = urlParams.get('payment_code') || '';
  const simAmount = Number(urlParams.get('amount') || '0');
  const simOrderInfo = urlParams.get('order_info') || '';
  const simBankCode = urlParams.get('bank_code') || 'NCB';

  const verifyReturnParams = useCallback(async (search: string) => {
    const params = new URLSearchParams(search);
    if (!params.get('vnp_SecureHash') || !params.get('vnp_TxnRef')) {
      setErrorMsg('Thiếu tham số xác thực trả về từ cổng thanh toán VNPay.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const res = await paymentsApi.verifyVnpayReturn(search);
      if (res.success && res.data) {
        setResult(res.data);
      } else {
        setErrorMsg(res.message || 'Không thể xác thực giao dịch VNPay.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Đã xảy ra lỗi khi xác thực kết quả thanh toán VNPay.');
    } finally {
      setIsVerifying(false);
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (!isDevSimulatorMode) {
      verifyReturnParams(querySearch);
    }
  }, [isDevSimulatorMode, querySearch, verifyReturnParams]);

  const handleSimulateOutcome = async (responseCode: '00' | '24' | '51') => {
    if (!simPaymentCode) return;
    setIsSimulating(true);
    setErrorMsg(null);
    try {
      const res = await paymentsApi.simulateVnpaySign(
        simPaymentCode,
        responseCode,
        simBankCode || 'NCB'
      );
      if (res.success && res.data?.params) {
        const nextSearch = `?${new URLSearchParams(res.data.params).toString()}`;
        window.history.replaceState({}, '', `/payment/vnpay-return${nextSearch}`);
        setQuerySearch(nextSearch);
      } else {
        setErrorMsg(res.message || 'Không thể khởi tạo chữ ký giả lập VNPay.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể kết nối máy chủ để ký giao dịch thử nghiệm.');
    } finally {
      setIsSimulating(false);
    }
  };

  const handleRetryExistingPayment = async () => {
    const existingBooking = result?.booking;
    const existingOrders = (
      result?.orders && result.orders.length > 0 ? result.orders : result?.order ? [result.order] : []
    ).filter((o) => o.status !== 'CANCELLED' && o.payment_status !== 'PAID');

    if (existingBooking) {
      const startMs = new Date(existingBooking.start_at).getTime();
      if (!Number.isNaN(startMs) && startMs <= Date.now()) {
        setErrorMsg('Phiên workshop này đã bắt đầu hoặc kết thúc, không thể thanh toán lại.');
        return;
      }
      if (existingBooking.status === 'CANCELLED' || existingBooking.status === 'EXPIRED') {
        setErrorMsg('Đơn đặt chỗ này đã bị hủy hoặc hết hạn giữ chỗ. Vui lòng đặt ca học khác.');
        return;
      }
    }

    if (!existingBooking && existingOrders.length === 0) {
      onNavigateToProfile?.(result?.booking ? 'workshops' : 'orders');
      return;
    }
    if (isRetryingPayment) return;
    setIsRetryingPayment(true);
    setErrorMsg(null);
    try {
      const returnUrl = `${window.location.origin}/payment/vnpay-return`;
      const orderIds = existingOrders.map((o) => o.order_id);
      const res = await paymentsApi.createVnpayUrl({
        booking_id: existingBooking?.booking_id,
        ...(orderIds.length > 1
          ? { order_ids: orderIds }
          : orderIds.length === 1
            ? { order_id: orderIds[0] }
            : {}),
        bank_code: '',
        locale: 'vn',
        return_url: returnUrl,
      });
      if (res.success && res.data?.payment_url) {
        window.location.href = res.data.payment_url;
        return;
      }
      setErrorMsg(res.message || 'Không thể khởi tạo lại liên kết thanh toán VNPay.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Vui lòng đăng nhập lại để tiếp tục thanh toán.');
    } finally {
      setIsRetryingPayment(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'workshops') onNavigateToWorkshops?.();
    else if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else onNavigateToExplore?.(section);
  };

  const resolvedStatus: PaymentResultStatus = isVerifying
    ? 'PROCESSING'
    : result?.refund_required || result?.payment_outcome === 'REFUND_REQUIRED'
    ? 'REFUND_REQUIRED'
    : result?.is_success
    ? 'SUCCESS'
    : 'FAILED';

  const booking = result?.booking || null;

  return (
    <div className="wb-page">
      <Navbar
        isLanding={false}
        activeNav={booking ? 'workshops' : 'products'}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={() => onNavigateToProfile?.('profile')}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToWorkshops?.()}
        onNavigateSection={handleNavbarSection}
      />

      <main className="wb-main">
        {isDevSimulatorMode ? (
          /* MODE A: DEV SANDBOX SIMULATOR (when VNPay keys not yet in .env) */
          <div className="wb-container">
            <div className="vnp-sim-wrap">
              <div className="vnp-sim-card">
                <div className="vnp-sim-banner">
                  <div>
                    <span className="vnp-sim-badge">CỔNG THANH TOÁN VNPAY · SANDBOX SIMULATOR</span>
                    <h1 className="vnp-sim-title">Xác nhận thanh toán VNPay (Thử nghiệm)</h1>
                    <p className="vnp-sim-sub">
                      Hệ thống đang chạy chế độ mô phỏng Sandbox vì chưa cấu hình{' '}
                      <code>VNPAY_TMN_CODE</code> &amp; <code>VNPAY_HASH_SECRET</code> trong{' '}
                      <code>backend/.env</code>. Kết quả chọn bên dưới vẫn được ký thật bằng{' '}
                      <strong>HMAC-SHA512</strong> và đi qua đúng API{' '}
                      <code>/api/v1/payments/vnpay/return/</code>.
                    </p>
                  </div>
                  <div className="vnp-sim-logo">VNPAY</div>
                </div>

                <div className="vnp-sim-body">
                  <div className="vnp-sim-summary">
                    <div className="vnp-sim-row">
                      <span>Mã giao dịch (vnp_TxnRef)</span>
                      <strong>{simPaymentCode}</strong>
                    </div>
                    <div className="vnp-sim-row">
                      <span>Nội dung thanh toán</span>
                      <strong>{simOrderInfo || `Thanh toan LocalCraft ${simPaymentCode}`}</strong>
                    </div>
                    <div className="vnp-sim-row">
                      <span>Ngân hàng / Kênh</span>
                      <strong>{simBankCode || 'NCB'}</strong>
                    </div>
                    <div className="vnp-sim-row total">
                      <span>Số tiền thanh toán</span>
                      <strong className="vnp-sim-amount">{formatVND(simAmount)}</strong>
                    </div>
                  </div>

                  <div className="vnp-sim-testcard">
                    <div className="vnp-sim-testcard-title">
                      Thẻ test VNPay Sandbox chuẩn (dùng khi gắn khóa Sandbox thật)
                    </div>
                    <div className="vnp-sim-testcard-grid">
                      <span>Ngân hàng: <strong>NCB</strong></span>
                      <span>Số thẻ: <strong>9704198526191432198</strong></span>
                      <span>Chủ thẻ: <strong>NGUYEN VAN A</strong></span>
                      <span>Ngày phát hành: <strong>07/15</strong> · OTP: <strong>123456</strong></span>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="wb-field-error" style={{ textAlign: 'center' }}>
                      {errorMsg}
                    </div>
                  )}

                  <div className="vnp-sim-actions">
                    <button
                      type="button"
                      className="wb-submit-btn"
                      disabled={isSimulating}
                      onClick={() => handleSimulateOutcome('00')}
                    >
                      {isSimulating
                        ? 'Đang ký chữ ký HMAC-SHA512...'
                        : '✓ Thanh toán thành công (Mã 00)'}
                    </button>

                    <div className="vnp-sim-secondary-row">
                      <button
                        type="button"
                        className="wbc-secondary-btn"
                        disabled={isSimulating}
                        onClick={() => handleSimulateOutcome('24')}
                      >
                        Hủy giao dịch (Mã 24)
                      </button>
                      <button
                        type="button"
                        className="wbc-secondary-btn"
                        disabled={isSimulating}
                        onClick={() => handleSimulateOutcome('51')}
                      >
                        Lỗi không đủ số dư (Mã 51)
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* MODE B: UNIFIED PAYMENT RESULT SCREEN */
          <PaymentResultView
            status={resolvedStatus}
            payment={result?.payment || null}
            booking={booking}
            order={result?.order || null}
            orders={result?.orders || []}
            refundAmount={result?.refund_amount}
            succeededAmount={result?.succeeded_amount}
            responseCode={result?.response_code}
            responseMessage={errorMsg || result?.response_message}
            bankCode={result?.bank_code}
            vnpTransactionNo={result?.vnp_transaction_no}
            payDateRaw={result?.pay_date}
            onBackToHome={onBackToHome}
            onBackToPayment={
              booking?.workshop_slug && onRetryWorkshopBooking
                ? () => onRetryWorkshopBooking(booking.workshop_slug!)
                : onNavigateToWorkshops
            }
            onViewBookingDetail={
              booking?.booking_id && onViewBookingDetail
                ? () => onViewBookingDetail(booking.booking_id)
                : () => onNavigateToProfile?.(booking ? 'workshops' : 'orders')
            }
            onContinueExplore={() => onNavigateToExplore?.('explore')}
            onRetryPayment={
              booking?.booking_id || result?.order?.order_id
                ? handleRetryExistingPayment
                : booking?.workshop_slug && onRetryWorkshopBooking
                ? () => onRetryWorkshopBooking(booking.workshop_slug!)
                : onNavigateToWorkshops
            }
          />
        )}
      </main>

      <Footer
        onNavigateSection={(sec) => {
          if (sec === 'workshops') onNavigateToWorkshops?.();
          else if (sec === 'villages') onNavigateToVillages?.();
          else if (sec === 'products') onNavigateToProducts?.();
          else onNavigateToExplore?.(sec);
        }}
        onBackToHome={onBackToHome}
      />

      <FloatingActionBubbles />
    </div>
  );
};

export default VnpayReturnPage;
