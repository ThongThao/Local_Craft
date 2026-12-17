import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import Modal from '@/components/ui/Modal';
import ReviewModal, { ReviewModalSubmitPayload } from '@/components/ui/ReviewModal';
import {
  RefundRequestFormFields,
  RefundStatusBanner,
  RefundFormState,
  EMPTY_REFUND_FORM,
  validateRefundForm,
} from '@/components/ui/RefundRequestFormFields';
import { BookingDto, bookingsApi, paymentsApi } from '@/services/api';
import {
  BOOKING_FALLBACK_IMG,
  formatDurationHours,
  formatFullDateVN,
  formatTimeRange,
  formatVND,
  toDateKey,
} from './bookingUtils';

interface BookingDetailPageProps {
  bookingId: number;
  onBackToHome?: () => void;
  onBackToHistory?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onRebookWorkshop?: (slugOrId: string | number) => void;
  onNavigateToLogin?: () => void;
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

type ResolvedBookingState =
  | 'UNPAID'
  | 'PENDING_CONFIRM'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CANCELLED';

const classifyBooking = (b: BookingDto): ResolvedBookingState => {
  const st = (b.status || '').toUpperCase();
  if (st === 'CANCELLED' || st === 'EXPIRED' || st === 'NO_SHOW') return 'CANCELLED';
  if (st === 'CHECKED_IN') return 'CHECKED_IN';
  if (st === 'CONFIRMED') return 'CONFIRMED';
  if (b.payment_status === 'PAID') return 'PENDING_CONFIRM';
  const startMs = new Date(b.start_at).getTime();
  const expMs = b.expires_at ? new Date(b.expires_at).getTime() : NaN;
  const now = Date.now();
  if ((!Number.isNaN(startMs) && startMs <= now) || (!Number.isNaN(expMs) && expMs <= now)) {
    return 'CANCELLED';
  }
  return 'UNPAID';
};

const formatDateTimeShort = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} · ${hh}:${min}`;
};

const formatPaymentMethod = (method?: string): string => {
  const m = (method || '').toUpperCase();
  if (m.includes('VNPAY')) return 'Cổng thanh toán VNPay';
  if (m === 'MOMO') return 'Ví MoMo';
  if (m === 'VIETQR') return 'Chuyển khoản VietQR';
  return m || 'Chuyển khoản trực tuyến';
};

const getInitials = (name?: string): string => {
  if (!name) return 'NN';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

/** Real ISO-18004 QR Code for workshop check-in */
const BookingQrSvg: React.FC<{ code: string }> = ({ code }) => (
  <QRCodeSVG
    value={code}
    size={168}
    fgColor="#002720"
    bgColor="#ffffff"
    level="M"
    includeMargin={false}
    aria-label={`Mã QR ${code}`}
  />
);

export const BookingDetailPage: React.FC<BookingDetailPageProps> = ({
  bookingId,
  onBackToHome,
  onBackToHistory,
  onNavigateToProfile,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onSelectWorkshop,
  onRebookWorkshop,
  onNavigateToLogin,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [booking, setBooking] = useState<BookingDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Action states
  const [isPaying, setIsPaying] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [showRefundModal, setShowRefundModal] = useState<boolean>(false);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState<boolean>(false);
  const [refundForm, setRefundForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  const [showReviewModal, setShowReviewModal] = useState<boolean>(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    let isMounted = true;
    setIsLoading(true);
    setLoadError(null);

    bookingsApi
      .getBookingDetail(bookingId)
      .then((res) => {
        if (!isMounted) return;
        if (res.success && res.data) {
          setBooking(res.data);
        } else {
          setLoadError(res.message || 'Không tìm thấy thông tin đặt chỗ.');
        }
      })
      .catch((err: any) => {
        if (!isMounted) return;
        setLoadError(err?.message || 'Không thể tải chi tiết đặt workshop từ máy chủ.');
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [bookingId]);

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'workshops') onNavigateToWorkshops?.();
    else if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else onNavigateToExplore?.(section);
  };

  const handleCopyCode = async () => {
    if (!booking?.booking_code) return;
    try {
      await navigator.clipboard.writeText(booking.booking_code);
      showToast(`Đã sao chép mã ${booking.booking_code}`);
    } catch {
      showToast(`Mã đặt chỗ: ${booking.booking_code}`);
    }
  };

  const handlePayNow = async () => {
    if (!booking) return;
    setIsPaying(true);
    try {
      const returnUrl = `${window.location.origin}/payment/vnpay-return`;
      const res = await paymentsApi.createVnpayUrl({
        booking_id: booking.booking_id,
        bank_code: '',
        locale: 'vn',
        return_url: returnUrl,
      });
      if (res.success && res.data?.payment_url) {
        showToast('Đang chuyển sang cổng thanh toán VNPay...');
        window.location.href = res.data.payment_url;
      } else {
        showToast(res.message || 'Không thể tạo liên kết thanh toán VNPay.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Đã xảy ra lỗi khi khởi tạo thanh toán.');
    } finally {
      setIsPaying(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!booking) return;
    const isPaid = booking.payment_status === 'PAID';
    if (isPaid) {
      const err = validateRefundForm(refundForm);
      if (err) {
        setRefundError(err);
        return;
      }
    }
    setRefundError(null);
    setIsCancelling(true);
    try {
      const payload = isPaid
        ? {
            reason: refundForm.reason.trim(),
            bank_name: refundForm.bank_name.trim(),
            bank_account_number: refundForm.bank_account_number.trim(),
            bank_account_holder: refundForm.bank_account_holder.trim().toUpperCase(),
          }
        : undefined;
      const res = await bookingsApi.cancelBooking(booking.booking_id, payload);
      if (res.success && res.data) {
        setBooking(res.data);
        setShowCancelModal(false);
        setRefundForm(EMPTY_REFUND_FORM);
        showToast(
          isPaid
            ? 'Đã hủy đặt chỗ và gửi yêu cầu hoàn tiền đến Quản trị viên.'
            : 'Đã hủy lượt đặt workshop thành công.'
        );
      } else {
        showToast(res.message || 'Không thể hủy đặt chỗ lúc này.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể hủy đặt chỗ.');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleSubmitRefundInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    const err = validateRefundForm(refundForm);
    if (err) {
      setRefundError(err);
      return;
    }
    setRefundError(null);
    setIsSubmittingRefund(true);
    try {
      const res = await paymentsApi.createRefundRequest({
        booking_id: booking.booking_id,
        reason: refundForm.reason.trim(),
        bank_name: refundForm.bank_name.trim(),
        bank_account_number: refundForm.bank_account_number.trim(),
        bank_account_holder: refundForm.bank_account_holder.trim().toUpperCase(),
      });
      if (res.success) {
        const refreshed = await bookingsApi.getBookingDetail(booking.booking_id);
        if (refreshed.success && refreshed.data) setBooking(refreshed.data);
        setShowRefundModal(false);
        setRefundForm(EMPTY_REFUND_FORM);
        showToast('Đã gửi thông tin tài khoản nhận hoàn tiền đến Quản trị viên.');
      } else {
        setRefundError(res.message || 'Không thể gửi yêu cầu hoàn tiền.');
      }
    } catch (errObj: any) {
      setRefundError(errObj?.message || 'Không thể gửi yêu cầu hoàn tiền lúc này.');
    } finally {
      setIsSubmittingRefund(false);
    }
  };

  const handleSubmitReview = async (payload: ReviewModalSubmitPayload) => {
    if (!booking) return;
    setIsSubmittingReview(true);
    try {
      const res = await bookingsApi.submitReview({
        booking: booking.booking_id,
        rating: payload.rating,
        title: payload.title || `Trải nghiệm ${booking.workshop_name}`,
        content: payload.content,
        image_urls: payload.image_urls,
      });
      if (res.success) {
        setBooking((prev) => (prev ? { ...prev, has_review: true } : prev));
        setShowReviewModal(false);
        showToast('Cảm ơn bạn đã gửi đánh giá trải nghiệm!');
      } else {
        showToast(res.message || 'Không thể gửi đánh giá.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể gửi đánh giá lúc này.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const state: ResolvedBookingState = booking ? classifyBooking(booking) : 'UNPAID';
  const rawStatus = (booking?.status || '').toUpperCase();
  const hasStarted = useMemo(() => {
    if (!booking?.start_at) return false;
    const t = new Date(booking.start_at).getTime();
    return !Number.isNaN(t) && t <= Date.now();
  }, [booking?.start_at]);

  const isHoldExpired = useMemo(() => {
    if (!booking?.expires_at) return false;
    const t = new Date(booking.expires_at).getTime();
    return !Number.isNaN(t) && t <= Date.now();
  }, [booking?.expires_at]);

  const hasEnded = useMemo(() => {
    if (!booking?.end_at) return false;
    const t = new Date(booking.end_at).getTime();
    return !Number.isNaN(t) && t <= Date.now();
  }, [booking?.end_at]);

  const refundPreview = useMemo(() => {
    if (booking?.refund_policy_preview) {
      return {
        pct: Number(booking.refund_policy_preview.refund_percentage ?? 100),
        amount: Math.round(Number(booking.refund_policy_preview.estimated_refund_amount ?? 0)),
        summary: booking.refund_policy_preview.summary || '',
      };
    }
    if (!booking?.start_at) {
      return { pct: 100, amount: Number(booking?.total_amount || 0), summary: '' };
    }
    const diffHours = (new Date(booking.start_at).getTime() - Date.now()) / 3600000;
    const pct = diffHours >= 24 ? 100 : 50;
    const amount = Math.round((Number(booking.total_amount || 0) * pct) / 100);
    return { pct, amount, summary: '' };
  }, [booking?.refund_policy_preview, booking?.start_at, booking?.total_amount]);

  const statusMeta = useMemo(() => {
    if (rawStatus === 'EXPIRED') return { label: 'Đã hết hạn', cls: 'cancelled' };
    if (rawStatus === 'NO_SHOW') return { label: 'Không tham gia', cls: 'cancelled' };
    switch (state) {
      case 'UNPAID':
        return { label: 'Chờ thanh toán', cls: 'unpaid' };
      case 'PENDING_CONFIRM':
        return { label: 'Chờ xác nhận', cls: 'pending' };
      case 'CONFIRMED':
        return { label: 'Đã xác nhận', cls: 'confirmed' };
      case 'CHECKED_IN':
        return { label: 'Đã check-in', cls: 'completed' };
      case 'CANCELLED':
        return { label: 'Đã hủy', cls: 'cancelled' };
    }
  }, [state, rawStatus]);

  const paymentMeta = useMemo(() => {
    const ps = (booking?.payment_status || '').toUpperCase();
    if (ps === 'PAID') return { label: 'Đã thanh toán', cls: 'paid' };
    if (ps === 'PARTIALLY_REFUNDED') return { label: 'Hoàn tiền một phần', cls: 'pending' };
    if (ps === 'REFUNDED') return { label: 'Đã hoàn tiền', cls: 'cancelled' };
    return { label: 'Chưa thanh toán', cls: 'unpaid' };
  }, [booking?.payment_status]);

  const freeCancelDeadline = useMemo(() => {
    if (!booking?.start_at) return '';
    const d = new Date(booking.start_at);
    if (Number.isNaN(d.getTime())) return '';
    d.setHours(d.getHours() - 24);
    return formatDateTimeShort(d.toISOString());
  }, [booking?.start_at]);

  const timelineSteps = useMemo(() => {
    if (!booking) return [];

    const ps = (booking.payment_status || '').toUpperCase();
    const wasPaid = ps === 'PAID' || ps === 'REFUNDED' || ps === 'PARTIALLY_REFUNDED';
    const isNoShow = rawStatus === 'NO_SHOW';
    const isCancelled = state === 'CANCELLED';
    const isConfirmed = state === 'CONFIRMED' || state === 'CHECKED_IN' || isNoShow;
    const isCheckedIn = state === 'CHECKED_IN';
    const isSessionCompleted = (booking.session_status || '').toUpperCase() === 'COMPLETED';

    const steps: Array<{
      key: string;
      title: string;
      time: string;
      desc: string;
      tone: 'done' | 'active' | 'upcoming' | 'cancelled';
    }> = [
      {
        key: 'created',
        title: 'Khởi tạo yêu cầu đặt chỗ',
        time: formatDateTimeShort(booking.created_at),
        desc: `Hệ thống đã giữ ${booking.participant_count} chỗ cho mã ${booking.booking_code}.`,
        tone: 'done',
      },
      {
        key: 'payment',
        title: wasPaid ? 'Đã thanh toán phí trải nghiệm' : 'Thanh toán phí trải nghiệm',
        time: wasPaid ? formatDateTimeShort(booking.payment_paid_at) : isCancelled ? '—' : 'Đang chờ',
        desc: wasPaid
          ? `Giao dịch qua ${formatPaymentMethod(booking.payment_method)}${
              booking.payment_code ? ` (${booking.payment_code})` : ''
            }.`
          : isCancelled
          ? 'Lượt đặt đã hủy/hết hạn trước khi hoàn tất thanh toán.'
          : 'Vui lòng hoàn tất thanh toán qua VNPay trong 30 phút để nhận Vé điện tử & mã QR.',
        tone: wasPaid ? 'done' : isCancelled ? 'cancelled' : 'active',
      },
    ];

    if (isNoShow) {
      steps.push({
        key: 'no_show',
        title: 'Không tham gia',
        time: formatDateTimeShort(booking.start_at),
        desc: 'Làng nghề ghi nhận khách không tham gia vào ngày diễn ra buổi trải nghiệm (chi phí không được hoàn lại).',
        tone: 'cancelled',
      });
      return steps;
    }

    if (isCancelled) {
      steps.push({
        key: 'cancelled',
        title: 'Đã hủy đặt chỗ',
        time: formatDateTimeShort(booking.cancelled_at || booking.updated_at),
        desc: wasPaid
          ? 'Lượt đặt đã được hủy và suất trải nghiệm đã được hoàn trả về xưởng.'
          : 'Lượt đặt chỗ đã được đóng (hủy hoặc hết hạn giữ chỗ 30 phút).',
        tone: 'cancelled',
      });
      if (booking.refund) {
        const rfSt = (booking.refund.status || '').toUpperCase();
        steps.push({
          key: 'refund',
          title:
            rfSt === 'COMPLETED'
              ? 'Đã hoàn tiền thành công'
              : rfSt === 'REJECTED'
              ? 'Yêu cầu hoàn tiền bị từ chối'
              : rfSt === 'PROCESSING'
              ? 'Đang chuyển khoản hoàn tiền'
              : 'Đang chờ Admin duyệt hoàn tiền',
          time: formatDateTimeShort(booking.refund.processed_at || booking.refund.requested_at),
          desc: `Mã hoàn tiền ${booking.refund.refund_code} · Số tiền: ${formatVND(
            booking.refund.amount_approved || booking.refund.amount_requested
          )}.`,
          tone: rfSt === 'COMPLETED' ? 'done' : rfSt === 'REJECTED' ? 'cancelled' : 'active',
        });
      }
      return steps;
    }

    steps.push(
      {
        key: 'confirm',
        title: isConfirmed ? 'Đã xác nhận & Cấp vé điện tử QR' : 'Chờ xác nhận sau thanh toán',
        time: isConfirmed ? formatDateTimeShort(booking.payment_paid_at) : 'Chưa kích hoạt',
        desc: isConfirmed
          ? `Nghệ nhân ${booking.artisan_name || 'bản địa'} đã chuẩn bị nguyên liệu và vị trí thực hành.`
          : 'Ngay khi thanh toán VNPay hoàn tất, vé điện tử & mã QR sẽ được cấp tự động.',
        tone: isConfirmed ? 'done' : 'upcoming',
      },
      {
        key: 'attend',
        title: isCheckedIn
          ? isSessionCompleted
            ? 'Đã check-in · Hoàn thành trải nghiệm'
            : 'Đã check-in tại xưởng'
          : hasEnded
          ? 'Đã qua giờ học · Chờ làng nghề điểm danh'
          : 'Check-in tại xưởng thủ công',
        time: formatDateTimeShort(booking.start_at),
        desc: isCheckedIn
          ? isSessionCompleted
            ? 'Buổi workshop đã kết thúc. Cảm ơn bạn đã đồng hành cùng nghệ nhân LocalCraft!'
            : 'Bạn đã check-in tham gia buổi trải nghiệm. Nút đánh giá sẽ mở sau khi buổi học kết thúc.'
          : hasEnded
          ? 'Buổi trải nghiệm đã kết thúc, đang chờ làng nghề xác nhận điểm danh.'
          : `Vui lòng có mặt trước 15 phút tại ${booking.location_address}.`,
        tone: isCheckedIn ? 'done' : hasEnded ? 'active' : 'upcoming',
      }
    );

    return steps;
  }, [booking, state, rawStatus, hasEnded]);

  const villageLine = booking
    ? [booking.village_name, booking.village_province].filter(Boolean).join(', ')
    : '';

  return (
    <div className="bd-page">
      {toastMsg && (
        <div className="bd-toast" role="status">
          <span>🌿</span>
          <span>{toastMsg}</span>
        </div>
      )}

      <Navbar
        isLanding={false}
        activeNav="workshops"
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToWorkshops?.()}
        onNavigateSection={handleNavbarSection}
      />

      <main className="bd-main">
        <div className="bd-container">
          {isLoading ? (
            <div>
              <div className="bd-skeleton" style={{ height: 76, marginBottom: 20 }} />
              <div className="bd-skeleton" style={{ height: 84, marginBottom: 24 }} />
              <div className="bd-grid">
                <div className="bd-left-col">
                  <div className="bd-skeleton" style={{ height: 380 }} />
                  <div className="bd-skeleton" style={{ height: 220 }} />
                </div>
                <div className="bd-right-col">
                  <div className="bd-skeleton" style={{ height: 240 }} />
                  <div className="bd-skeleton" style={{ height: 260 }} />
                </div>
              </div>
            </div>
          ) : loadError || !booking ? (
            <div className="bd-error-box">
              <h2>Không tìm thấy thông tin đặt chỗ</h2>
              <p>
                {loadError ||
                  'Lượt đặt workshop không tồn tại hoặc bạn không có quyền xem hồ sơ này.'}
              </p>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="bd-btn primary"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onBackToHistory || onNavigateToProfile}
                >
                  Quay lại lịch sử đặt workshop
                </button>
                <button
                  type="button"
                  className="bd-btn outline"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onNavigateToWorkshops}
                >
                  Khám phá Workshop
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* 1. Compact Header & Breadcrumb */}
              <header className="bd-header">
                <div>
                  <nav className="bd-breadcrumb" aria-label="Đường dẫn">
                    <button type="button" className="bd-crumb-btn" onClick={onBackToHome}>
                      Trang chủ
                    </button>
                    <span className="bd-crumb-sep">/</span>
                    <button type="button" className="bd-crumb-btn" onClick={onNavigateToProfile}>
                      Hồ sơ cá nhân
                    </button>
                    <span className="bd-crumb-sep">/</span>
                    <button
                      type="button"
                      className="bd-crumb-btn"
                      onClick={onBackToHistory || onNavigateToProfile}
                    >
                      Lịch sử đặt workshop
                    </button>
                    <span className="bd-crumb-sep">/</span>
                    <span className="bd-crumb-current">Chi tiết đặt chỗ</span>
                  </nav>

                  <h1 className="bd-title">Chi tiết đặt chỗ</h1>

                  <div className="bd-subtitle">
                    <span>Mã hồ sơ:</span>
                    <span className="bd-code-inline">{booking.booking_code}</span>
                    <button type="button" className="bd-copy-btn" onClick={handleCopyCode}>
                      Sao chép
                    </button>
                    <span>· Khởi tạo lúc {formatDateTimeShort(booking.created_at)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  className="bd-back-btn"
                  onClick={onBackToHistory || onNavigateToProfile}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                    <line x1="19" y1="12" x2="5" y2="12" />
                    <polyline points="12 19 5 12 12 5" />
                  </svg>
                  <span>Quay lại lịch sử đặt workshop</span>
                </button>
              </header>

              {/* 2. Clean 5-Metric Status Summary Strip */}
              <section className="bd-summary-bar" aria-label="Tóm tắt trạng thái">
                <div className="bd-summary-metrics">
                  <div className="bd-metric">
                    <span className="bd-metric-label">Mã đặt chỗ</span>
                    <span className="bd-metric-val mono">{booking.booking_code}</span>
                  </div>

                  <div className="bd-metric">
                    <span className="bd-metric-label">Ngày trải nghiệm</span>
                    <span className="bd-metric-val">
                      {formatFullDateVN(toDateKey(booking.start_at))}
                    </span>
                  </div>

                  <div className="bd-metric">
                    <span className="bd-metric-label">Trạng thái đặt chỗ</span>
                    <span className={`bd-pill ${statusMeta.cls}`}>
                      <span className="bd-pill-dot" />
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="bd-metric">
                    <span className="bd-metric-label">Thanh toán</span>
                    <span className={`bd-pill ${paymentMeta.cls}`}>{paymentMeta.label}</span>
                  </div>
                </div>

                <div className="bd-summary-total">
                  <span className="bd-metric-label">Tổng chi phí</span>
                  <div className="bd-total-price">{formatVND(booking.total_amount)}</div>
                </div>
              </section>

              {/* 3. Main 2-Column Content */}
              <div className="bd-grid">
                {/* ================= LEFT COLUMN ================= */}
                <div className="bd-left-col">
                  {/* Card 1: Workshop & Artisan Summary */}
                  <article className="bd-card">
                    <div className="bd-ws-hero">
                      <img
                        src={booking.workshop_image || BOOKING_FALLBACK_IMG}
                        alt={booking.workshop_name}
                      />
                      <div className="bd-ws-hero-overlay">
                        <div className="bd-ws-badges">
                          <span className="bd-ws-badge heritage">Di sản nghề cổ truyền</span>
                          {booking.workshop_code && (
                            <span className="bd-ws-badge code">{booking.workshop_code}</span>
                          )}
                        </div>
                        <div>
                          {villageLine && <div className="bd-ws-village">{villageLine}</div>}
                          <h2 className="bd-ws-name">{booking.workshop_name}</h2>
                        </div>
                      </div>
                    </div>

                    <div className="bd-card-pad">
                      <div className="bd-artisan-row">
                        <div className="bd-artisan-left">
                          {booking.artisan_avatar ? (
                            <img
                              src={booking.artisan_avatar}
                              alt={booking.artisan_name}
                              className="bd-artisan-avatar"
                            />
                          ) : (
                            <div className="bd-artisan-avatar" aria-hidden="true">
                              {getInitials(booking.artisan_name)}
                            </div>
                          )}
                          <div>
                            <div className="bd-artisan-kicker">Nghệ nhân hướng dẫn</div>
                            <div className="bd-artisan-name">
                              {booking.artisan_name || 'Nghệ nhân bản địa'}
                            </div>
                            {booking.artisan_experience_years ? (
                              <div className="bd-artisan-meta">
                                {booking.artisan_experience_years} năm kinh nghiệm chế tác truyền thống
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {booking.workshop_slug && onSelectWorkshop && (
                          <button
                            type="button"
                            className="bd-text-link"
                            onClick={() => onSelectWorkshop(booking.workshop_slug!)}
                          >
                            <span>Xem trang workshop</span>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                              <line x1="5" y1="12" x2="19" y2="12" />
                              <polyline points="12 5 19 12 12 19" />
                            </svg>
                          </button>
                        )}
                      </div>

                      <div className="bd-ws-quick-meta">
                        <div className="bd-mini-info">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <div>
                            <span className="bd-mini-label">Địa điểm xưởng</span>
                            <span className="bd-mini-val">{booking.location_address}</span>
                          </div>
                        </div>

                        <div className="bd-mini-info">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 6 12 12 16 14" />
                          </svg>
                          <div>
                            <span className="bd-mini-label">Thời lượng &amp; Thành phẩm</span>
                            <span className="bd-mini-val">
                              {booking.duration_minutes
                                ? formatDurationHours(booking.duration_minutes)
                                : formatTimeRange(booking.start_at, booking.end_at)}
                              {booking.takeaway_summary ? ` · ${booking.takeaway_summary}` : ''}
                            </span>
                          </div>
                        </div>
                      </div>

                      {booking.workshop_description && (
                        <p className="bd-ws-desc">{booking.workshop_description}</p>
                      )}
                    </div>
                  </article>

                  {/* Card 2: Booking & Contact Info */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                        <span>Thông tin lượt đặt &amp; Liên hệ</span>
                      </h3>
                    </div>

                    <div className="bd-info-grid">
                      <div className="bd-info-item">
                        <span className="bd-info-label">Thời gian tham gia</span>
                        <span className="bd-info-val">
                          {formatFullDateVN(toDateKey(booking.start_at))}
                        </span>
                        <span className="bd-info-sub">
                          {formatTimeRange(booking.start_at, booking.end_at)}
                          {booking.shift_label ? ` (${booking.shift_label})` : ''}
                        </span>
                      </div>

                      <div className="bd-info-item">
                        <span className="bd-info-label">Số lượng khách</span>
                        <span className="bd-info-val">{booking.participant_count} người tham gia</span>
                        {booking.station_badge && (
                          <span className="bd-station-chip">{booking.station_badge}</span>
                        )}
                      </div>

                      <div className="bd-info-item">
                        <span className="bd-info-label">Người đại diện</span>
                        <span className="bd-info-val">
                          {booking.contact_name || currentUser?.fullName || 'Khách trải nghiệm'}
                        </span>
                      </div>

                      <div className="bd-info-item">
                        <span className="bd-info-label">Số điện thoại</span>
                        <span className="bd-info-val">{booking.contact_phone || 'Chưa cập nhật'}</span>
                      </div>

                      <div className="bd-info-item full">
                        <span className="bd-info-label">Email nhận vé điện tử</span>
                        <span className="bd-info-val">
                          {booking.contact_email || currentUser?.email || 'Chưa cập nhật'}
                        </span>
                      </div>

                      {booking.session_focus && (
                        <div className="bd-info-item full">
                          <span className="bd-info-label">Nội dung trọng tâm của ca học</span>
                          <span className="bd-info-sub">{booking.session_focus}</span>
                        </div>
                      )}
                    </div>

                    {booking.special_request && (
                      <div className="bd-note-box">
                        <div className="bd-note-title">Ghi chú gửi nghệ nhân</div>
                        <p className="bd-note-text">“{booking.special_request}”</p>
                      </div>
                    )}
                  </section>

                  {/* Card 3: Compact Dynamic Timeline */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                        </svg>
                        <span>Tiến trình đặt chỗ</span>
                      </h3>
                    </div>

                    <ol className="bd-timeline">
                      {timelineSteps.map((step, idx) => (
                        <li key={step.key} className={`bd-tl-item ${step.tone}`}>
                          <div className="bd-tl-marker" aria-hidden="true">
                            {step.tone === 'done'
                              ? '✓'
                              : step.tone === 'cancelled'
                              ? '✕'
                              : idx + 1}
                          </div>
                          <div className="bd-tl-content">
                            <div className="bd-tl-row">
                              <span className="bd-tl-title">{step.title}</span>
                              <span className="bd-tl-time">{step.time}</span>
                            </div>
                            <p className="bd-tl-desc">{step.desc}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>
                </div>

                {/* ================= RIGHT COLUMN (STICKY) ================= */}
                <aside className="bd-right-col">
                  {/* Card 1: Actions & Policy */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 16 16 12 12 8" />
                          <line x1="8" y1="12" x2="16" y2="12" />
                        </svg>
                        <span>Thao tác đặt chỗ</span>
                      </h3>
                    </div>

                    {state === 'PENDING_CONFIRM' && (
                      <div className="bd-policy-banner warning">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span>
                          Thanh toán đã ghi nhận. Yêu cầu đang chờ quản lý làng nghề xác nhận lịch — vé điện tử &amp; mã QR Check-in sẽ được cấp ngay sau khi được duyệt.
                        </span>
                      </div>
                    )}

                    {state === 'CONFIRMED' && (
                      <div className="bd-policy-banner">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                        <span>
                          {booking.booking_policy_note ||
                            `Hỗ trợ hủy miễn phí trước ${freeCancelDeadline || '24 giờ trước giờ học'}. Xuất trình mã QR khi check-in tại xưởng.`}
                        </span>
                      </div>
                    )}

                    {state === 'UNPAID' && (
                      <div className="bd-policy-banner warning">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <rect x="2" y="5" width="20" height="14" rx="2" />
                          <line x1="2" y1="10" x2="22" y2="10" />
                        </svg>
                        <span>
                          Vui lòng hoàn tất thanh toán để gửi đơn sang làng nghề xác nhận giữ chỗ chính thức.
                        </span>
                      </div>
                    )}

                    {state === 'CANCELLED' && (
                      <div className="bd-policy-banner cancelled">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="15" y1="9" x2="9" y2="15" />
                          <line x1="9" y1="9" x2="15" y2="15" />
                        </svg>
                        <span>
                          {rawStatus === 'EXPIRED' ? (
                            <>
                              Lượt giữ chỗ này đã <strong>hết hạn thanh toán</strong> và suất trải nghiệm đã được hoàn trả về xưởng.
                            </>
                          ) : rawStatus === 'NO_SHOW' ? (
                            <>
                              Lượt đặt này được ghi nhận <strong>không tham gia</strong> vào ngày diễn ra buổi trải nghiệm. Theo chính sách, chi phí không được hoàn lại và không thể gửi đánh giá.
                            </>
                          ) : (
                            <>
                              Đơn đặt chỗ này đã hủy vào lúc{' '}
                              <strong>{formatDateTimeShort(booking.cancelled_at || booking.updated_at)}</strong>.
                            </>
                          )}
                        </span>
                      </div>
                    )}

                    {booking.refund && (
                      <div style={{ marginBottom: 12 }}>
                        <RefundStatusBanner refund={booking.refund} />
                      </div>
                    )}

                    <div className="bd-action-stack">
                      {state === 'UNPAID' && (
                        <>
                          {hasStarted || isHoldExpired ? (
                            <div className="bd-policy-banner cancelled" style={{ marginBottom: 0 }}>
                              <span>
                                {hasStarted
                                  ? 'Buổi workshop đã qua giờ bắt đầu nên không thể thanh toán hoặc hủy trực tuyến.'
                                  : 'Thời gian giữ chỗ thanh toán đã hết hạn. Vui lòng đặt lại lượt mới.'}
                              </span>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="bd-btn primary"
                                disabled={isPaying}
                                onClick={handlePayNow}
                              >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                  <rect x="2" y="5" width="20" height="14" rx="2" />
                                  <line x1="2" y1="10" x2="22" y2="10" />
                                </svg>
                                <span>
                                  {isPaying ? 'Đang kết nối VNPay...' : 'Thanh toán ngay qua VNPay'}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="bd-btn danger-outline"
                                onClick={() => {
                                  setRefundError(null);
                                  setRefundForm(EMPTY_REFUND_FORM);
                                  setShowCancelModal(true);
                                }}
                              >
                                Hủy đặt chỗ
                              </button>
                            </>
                          )}
                        </>
                      )}

                      {state === 'PENDING_CONFIRM' && !hasStarted && (
                        <button
                          type="button"
                          className="bd-btn danger-outline"
                          onClick={() => {
                            setRefundError(null);
                            setRefundForm(EMPTY_REFUND_FORM);
                            setShowCancelModal(true);
                          }}
                        >
                          Hủy yêu cầu &amp; Hoàn tiền
                        </button>
                      )}

                      {state === 'CONFIRMED' && (
                        <>
                          {hasEnded ? (
                            <div className="bd-policy-banner" style={{ marginBottom: 0 }}>
                              <span>
                                Buổi workshop đã kết thúc — đang chờ làng nghề xác nhận hoàn thành trải nghiệm.
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="bd-btn primary"
                              onClick={() => setShowQrModal(true)}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                <rect x="3" y="3" width="7" height="7" />
                                <rect x="14" y="3" width="7" height="7" />
                                <rect x="3" y="14" width="7" height="7" />
                                <path d="M14 14h3v3h-3zM18 18h3v3h-3z" />
                              </svg>
                              <span>Xem vé &amp; Mã QR Check-in</span>
                            </button>
                          )}
                          {!hasStarted && (
                            <button
                              type="button"
                              className="bd-btn danger-outline"
                              onClick={() => {
                                setRefundError(null);
                                setRefundForm(EMPTY_REFUND_FORM);
                                setShowCancelModal(true);
                              }}
                            >
                              Yêu cầu hủy &amp; Hoàn tiền
                            </button>
                          )}
                        </>
                      )}

                      {state === 'CANCELLED' &&
                        (booking.status || '').toUpperCase() === 'CANCELLED' &&
                        booking.payment_status === 'PAID' &&
                        (!booking.refund || !booking.refund.bank_account_number || booking.refund.status === 'REJECTED') && (
                          <button
                            type="button"
                            className="bd-btn clay"
                            onClick={() => {
                              setRefundError(null);
                              setRefundForm({
                                reason: booking.refund?.reason || '',
                                bank_name: booking.refund?.bank_name || '',
                                bank_account_number: booking.refund?.bank_account_number || '',
                                bank_account_holder: booking.refund?.bank_account_holder || '',
                              });
                              setShowRefundModal(true);
                            }}
                          >
                            Bổ sung TK nhận hoàn tiền
                          </button>
                        )}

                      {state === 'CHECKED_IN' && (
                        <>
                          {booking.has_review ? (
                            <div className="bd-reviewed-pill">
                              <span>✓ Bạn đã gửi đánh giá trải nghiệm</span>
                            </div>
                          ) : (booking.can_review ?? ((booking.session_status || '').toUpperCase() === 'COMPLETED')) ? (
                            <button
                              type="button"
                              className="bd-btn clay"
                              onClick={() => setShowReviewModal(true)}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="#FDE047" stroke="#FDE047" strokeWidth="1.6">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                              <span>Đánh giá trải nghiệm</span>
                            </button>
                          ) : (
                            <div className="bd-policy-banner" style={{ marginBottom: 0 }}>
                              <span>
                                Bạn đã check-in tham gia. Nút đánh giá sẽ mở ngay sau khi buổi workshop kết thúc.
                              </span>
                            </div>
                          )}
                          {booking.workshop_slug && onRebookWorkshop && (
                            <button
                              type="button"
                              className="bd-btn outline"
                              onClick={() => onRebookWorkshop(booking.workshop_slug!)}
                            >
                              Đặt lại workshop này
                            </button>
                          )}
                        </>
                      )}

                      {state === 'CANCELLED' && booking.workshop_slug && onRebookWorkshop && (
                        <button
                          type="button"
                          className="bd-btn primary"
                          onClick={() => onRebookWorkshop(booking.workshop_slug!)}
                        >
                          Đặt lại workshop này
                        </button>
                      )}
                    </div>

                    <div className="bd-support-foot">
                      <span>Cần hỗ trợ điều chỉnh lịch?</span>
                      <strong>1900 6868</strong>
                    </div>
                  </section>

                  {/* Card 2: Payment Breakdown & Reconciliation */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <rect x="2" y="5" width="20" height="14" rx="2" />
                          <line x1="2" y1="10" x2="22" y2="10" />
                        </svg>
                        <span>Chi tiết thanh toán</span>
                      </h3>
                    </div>

                    <div className="bd-pay-row">
                      <span>
                        Phí trải nghiệm ({formatVND(booking.unit_price)} × {booking.participant_count} khách)
                      </span>
                      <strong>{formatVND(booking.total_amount)}</strong>
                    </div>

                    {Array.isArray(booking.included_items) && booking.included_items.length > 0 && (
                      <div className="bd-included-list">
                        <div className="bd-included-heading">Đã bao gồm trong phí</div>
                        <ul className="bd-included-items">
                          {booking.included_items.slice(0, 4).map((item, idx) => {
                            const label = typeof item === 'string' ? item : item?.label || '';
                            const badge = typeof item === 'string' ? '' : item?.badge || '';
                            if (!label) return null;
                            return (
                              <li key={idx}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                                <span>
                                  {label}
                                  {badge ? ` (${badge})` : ''}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    <div className="bd-pay-total">
                      <span>Tổng thanh toán</span>
                      <strong>{formatVND(booking.total_amount)}</strong>
                    </div>

                    {(() => {
                      const ps = (booking.payment_status || '').toUpperCase();
                      const rf = booking.refund;
                      const rfSt = (rf?.status || '').toUpperCase();
                      const isCompletedRefund =
                        rfSt === 'COMPLETED' || ps === 'REFUNDED' || ps === 'PARTIALLY_REFUNDED';
                      const isPendingRefund = rfSt === 'REQUESTED' || rfSt === 'PROCESSING';
                      if (!isCompletedRefund && !isPendingRefund) return null;
                      const refundedAmt =
                        rf?.amount_approved && Number(rf.amount_approved) > 0
                          ? rf.amount_approved
                          : rf?.amount_requested || booking.total_amount;
                      return (
                        <div
                          style={{
                            marginTop: 10,
                            padding: '10px 12px',
                            borderRadius: 10,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            background: isCompletedRefund ? '#DCFCE7' : '#FEF3C7',
                            border: `1px solid ${isCompletedRefund ? '#86EFAC' : '#FCD34D'}`,
                            color: isCompletedRefund ? '#166534' : '#92400E',
                            fontSize: 13.5,
                            fontWeight: 700,
                          }}
                        >
                          <span>
                            {isCompletedRefund
                              ? `Số tiền đã được hoàn${ps === 'PARTIALLY_REFUNDED' ? ' (Hoàn một phần)' : ''}`
                              : rfSt === 'PROCESSING'
                                ? 'Số tiền đang chuyển khoản hoàn'
                                : 'Số tiền dự kiến hoàn'}
                          </span>
                          <strong style={{ fontSize: 15.5, fontWeight: 800 }}>
                            {isCompletedRefund ? `+${formatVND(refundedAmt)}` : formatVND(refundedAmt)}
                          </strong>
                        </div>
                      );
                    })()}

                    {(booking.payment_code || booking.payment_method) && (
                      <div className="bd-tx-box">
                        <div className="bd-tx-heading">Thông tin giao dịch đối soát</div>
                        {booking.payment_method && (
                          <div className="bd-tx-row">
                            <span>Phương thức</span>
                            <strong>{formatPaymentMethod(booking.payment_method)}</strong>
                          </div>
                        )}
                        {booking.payment_code && (
                          <div className="bd-tx-row">
                            <span>Mã thanh toán</span>
                            <strong>{booking.payment_code}</strong>
                          </div>
                        )}
                        {booking.provider_transaction_id && (
                          <div className="bd-tx-row">
                            <span>Mã tham chiếu cổng</span>
                            <strong>{booking.provider_transaction_id}</strong>
                          </div>
                        )}
                        {booking.payment_paid_at && (
                          <div className="bd-tx-row">
                            <span>Thời gian</span>
                            <strong>{formatDateTimeShort(booking.payment_paid_at)}</strong>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                </aside>
              </div>
            </>
          )}
        </div>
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

      {/* Modal 1: Printable QR & E-Ticket (chỉ dành cho booking đã xác nhận) */}
      <Modal
        isOpen={showQrModal && state === 'CONFIRMED' && Boolean(booking)}
        onClose={() => setShowQrModal(false)}
        title="Vé điện tử & Mã QR Check-in"
        maxWidth="460px"
      >
        {booking && (
          <div className="bd-ticket-box">
            <div className="bd-qr-frame">
              <BookingQrSvg code={booking.booking_code} />
            </div>

            <div>
              <div style={{ fontSize: 12, color: '#717976', fontWeight: 700, textTransform: 'uppercase' }}>
                Mã check-in tại xưởng
              </div>
              <div
                style={{
                  fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                  fontSize: 20,
                  fontWeight: 800,
                  color: '#002720',
                  marginTop: 2,
                }}
              >
                {booking.booking_code}
              </div>
            </div>

            <div className="bd-ticket-meta">
              <div style={{ gridColumn: '1 / -1' }}>
                <span>Workshop</span>
                <strong>{booking.workshop_name}</strong>
              </div>
              <div>
                <span>Ngày &amp; Giờ</span>
                <strong>
                  {formatFullDateVN(toDateKey(booking.start_at))} ·{' '}
                  {formatTimeRange(booking.start_at, booking.end_at)}
                </strong>
              </div>
              <div>
                <span>Số lượng</span>
                <strong>{booking.participant_count} người tham gia</strong>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <span>Địa điểm</span>
                <strong>{booking.location_address}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, width: '100%' }}>
              <button
                type="button"
                className="bd-btn primary"
                onClick={() => window.print()}
              >
                In / Lưu vé PDF
              </button>
              <button
                type="button"
                className="bd-btn outline"
                onClick={() => setShowQrModal(false)}
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 2: Cancel Confirmation (requires reason + bank details when PAID) */}
      <Modal
        isOpen={showCancelModal && Boolean(booking)}
        onClose={() => !isCancelling && setShowCancelModal(false)}
        title={
          booking?.payment_status === 'PAID'
            ? 'Hủy đặt chỗ & Gửi yêu cầu hoàn tiền'
            : 'Xác nhận hủy đặt chỗ'
        }
        maxWidth={booking?.payment_status === 'PAID' ? '540px' : '460px'}
      >
        {booking && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#414846' }}>
              Bạn có chắc muốn hủy lượt đặt <strong>{booking.workshop_name}</strong> (mã{' '}
              <strong>{booking.booking_code}</strong>) vào ngày{' '}
              <strong>{formatFullDateVN(toDateKey(booking.start_at))}</strong> không?
            </p>
            {booking.payment_status === 'PAID' ? (
              <>
                <div className="bd-policy-banner" style={{ marginBottom: 0 }}>
                  <span>
                    Chính sách hoàn tiền ({refundPreview.pct}%):{' '}
                    {refundPreview.summary ||
                      (refundPreview.pct === 100
                        ? 'Hủy trước 24 giờ so với giờ học — hoàn 100% phí trải nghiệm'
                        : 'Hủy trong vòng dưới 24 giờ trước giờ học — hoàn 50% phí trải nghiệm')}{' '}
                    (Dự kiến hoàn: <strong>{formatVND(refundPreview.amount)}</strong>). Vui lòng điền lý do và tài khoản nhận tiền để Quản trị viên xử lý.
                  </span>
                </div>
                <RefundRequestFormFields
                  value={refundForm}
                  onChange={setRefundForm}
                  error={refundError}
                  reasonPlaceholder="VD: Thay đổi lịch trình cá nhân, không thể tham gia đúng ngày..."
                />
              </>
            ) : (
              <div className="bd-policy-banner" style={{ marginBottom: 0 }}>
                <span>
                  Suất tham gia của bạn sẽ được mở lại cho khách khác ngay sau khi hủy.
                </span>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="bd-btn outline"
                style={{ width: 'auto', padding: '0 18px' }}
                disabled={isCancelling}
                onClick={() => setShowCancelModal(false)}
              >
                Giữ lại đặt chỗ
              </button>
              <button
                type="button"
                className="bd-btn clay"
                style={{ width: 'auto', padding: '0 20px' }}
                disabled={isCancelling}
                onClick={handleConfirmCancel}
              >
                {isCancelling
                  ? 'Đang xử lý...'
                  : booking.payment_status === 'PAID'
                  ? 'Xác nhận hủy & Gửi hoàn tiền'
                  : 'Xác nhận hủy'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 2b: Supplement Refund Bank Info */}
      <Modal
        isOpen={showRefundModal && Boolean(booking)}
        onClose={() => !isSubmittingRefund && setShowRefundModal(false)}
        title="Bổ sung thông tin nhận hoàn tiền"
        maxWidth="540px"
      >
        {booking && (
          <form onSubmit={handleSubmitRefundInfo} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, color: '#414846' }}>
              Cung cấp tài khoản ngân hàng để Quản trị viên hoàn tiền cho mã đặt chỗ{' '}
              <strong>{booking.booking_code}</strong>.
            </p>
            <RefundRequestFormFields
              value={refundForm}
              onChange={setRefundForm}
              error={refundError}
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="bd-btn outline"
                style={{ width: 'auto', padding: '0 18px' }}
                disabled={isSubmittingRefund}
                onClick={() => setShowRefundModal(false)}
              >
                Đóng
              </button>
              <button
                type="submit"
                className="bd-btn clay"
                style={{ width: 'auto', padding: '0 20px' }}
                disabled={isSubmittingRefund}
              >
                {isSubmittingRefund ? 'Đang gửi...' : 'Gửi yêu cầu hoàn tiền'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal 3: Refined Experience Review Modal with Photo Upload */}
      <ReviewModal
        isOpen={showReviewModal && Boolean(booking)}
        onClose={() => setShowReviewModal(false)}
        mode="workshop"
        targetTitle={booking?.workshop_name || 'Trải nghiệm Workshop'}
        targetSubtitle={
          [booking?.artisan_name, booking?.village_name].filter(Boolean).join(' • ') || undefined
        }
        targetImage={booking?.workshop_image || BOOKING_FALLBACK_IMG}
        isSubmitting={isSubmittingReview}
        onSubmit={handleSubmitReview}
      />
    </div>
  );
};

export default BookingDetailPage;
