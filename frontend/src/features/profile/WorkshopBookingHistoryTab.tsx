import React, { useState, useMemo } from 'react';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import ReviewModal, { ReviewModalSubmitPayload } from '@/components/ui/ReviewModal';
import {
  EMPTY_REFUND_FORM,
  RefundFormState,
  RefundRequestFormFields,
  validateRefundForm,
} from '@/components/ui/RefundRequestFormFields';
import {
  BookingDto,
  CancelWithRefundPayload,
  ReviewDto,
  bookingsApi,
  ordersApi,
  paymentsApi,
} from '@/services/api';
import {
  BOOKING_FALLBACK_IMG,
  formatFullDateVN,
  formatTimeRange,
  formatVND,
  toDateKey,
} from '@/features/workshops/bookingUtils';

type HistoryFilterKey =
  | 'ALL'
  | 'UNPAID'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'NO_SHOW'
  | 'CANCELLED';

type TimeFilterKey = 'ALL' | '30D' | '90D' | 'UPCOMING' | 'PAST';

interface WorkshopBookingHistoryTabProps {
  bookings: BookingDto[];
  isLoading: boolean;
  cancellingBookingId: number | null;
  onCancelBooking: (bookingId: number, payload?: CancelWithRefundPayload) => Promise<void>;
  onBookingUpdated?: (booking: BookingDto) => void;
  onSelectBooking?: (bookingId: number) => void;
  onExploreWorkshops?: () => void;
  onBookingReviewed?: (bookingId: number, hasReview?: boolean) => void;
  onShowToast: (msg: string) => void;
}

const PAGE_SIZE = 5;

const classifyBooking = (b: BookingDto): Exclude<HistoryFilterKey, 'ALL'> => {
  const st = (b.status || '').toUpperCase();
  if (st === 'NO_SHOW') return 'NO_SHOW';
  if (st === 'CANCELLED' || st === 'EXPIRED') return 'CANCELLED';
  if (st === 'CHECKED_IN') return 'CHECKED_IN';
  if (st === 'CONFIRMED') return 'CONFIRMED';
  // Defensive client check: unpaid PENDING booking past start_at or expires_at is cancelled/expired
  const startMs = new Date(b.start_at).getTime();
  const expMs = b.expires_at ? new Date(b.expires_at).getTime() : NaN;
  const now = Date.now();
  if ((!Number.isNaN(startMs) && startMs <= now) || (!Number.isNaN(expMs) && expMs <= now)) {
    return 'CANCELLED';
  }
  return 'UNPAID';
};

const formatPaymentMethodShort = (method?: string): string => {
  const m = (method || '').toUpperCase();
  if (m.includes('VNPAY')) return 'VNPay';
  if (m === 'MOMO') return 'MoMo';
  if (m === 'VIETQR') return 'VietQR';
  return m || 'Chuyển khoản';
};

const getHoldRemainingText = (expiresAt?: string | null, startAt?: string | null): string => {
  const targetIso = expiresAt || startAt;
  if (!targetIso) return 'Chờ thanh toán';
  let expiryMs = new Date(targetIso).getTime();
  if (startAt) {
    const startMs = new Date(startAt).getTime();
    if (!Number.isNaN(startMs)) expiryMs = Math.min(expiryMs, startMs);
  }
  if (Number.isNaN(expiryMs)) return 'Chờ thanh toán';
  const diffMs = expiryMs - Date.now();
  if (diffMs <= 0) return 'Đã hết hạn giữ chỗ';
  const totalMins = Math.ceil(diffMs / 60000);
  if (totalMins >= 60) {
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return `Còn ${hours} giờ ${mins} phút giữ chỗ`;
  }
  return `Còn ${totalMins} phút giữ chỗ`;
};

const getTerminalStatusLabel = (status?: string): string => {
  const st = (status || '').toUpperCase();
  if (st === 'EXPIRED') return 'Hết hạn giữ chỗ';
  if (st === 'NO_SHOW') return 'Không tham gia';
  return 'Đã hủy';
};

const computeWorkshopRefundPreview = (booking: BookingDto): { pct: number; amount: number; note: string } => {
  if (booking.refund_policy_preview) {
    const pct = Number(booking.refund_policy_preview.refund_percentage ?? 100);
    const amount = Math.round(Number(booking.refund_policy_preview.estimated_refund_amount ?? 0));
    const summary = booking.refund_policy_preview.summary;
    const note = summary
      ? `Áp dụng chính sách hoàn tiền (${pct}%): ${summary}`
      : `Áp dụng chính sách hoàn tiền workshop: hoàn ${pct}%.`;
    return { pct, amount, note };
  }
  const startMs = new Date(booking.start_at).getTime();
  const hoursBefore = Number.isNaN(startMs) ? 0 : (startMs - Date.now()) / 3600000;
  const pct = hoursBefore >= 24 ? 100 : 50;
  const amount = Math.round((Number(booking.total_amount || 0) * pct) / 100);
  const note =
    pct === 100
      ? 'Hủy trước giờ học từ 24 giờ trở lên — áp dụng chính sách hoàn 100%.'
      : 'Hủy trong vòng 24 giờ trước giờ học — áp dụng chính sách hoàn 50% (hỗ trợ chi phí chuẩn bị nguyên liệu cho nghệ nhân).';
  return { pct, amount, note };
};

export const WorkshopBookingHistoryTab: React.FC<WorkshopBookingHistoryTabProps> = ({
  bookings,
  isLoading,
  cancellingBookingId,
  onCancelBooking,
  onBookingUpdated,
  onSelectBooking,
  onExploreWorkshops,
  onBookingReviewed,
  onShowToast,
}) => {
  const handleOpenDetail = (booking: BookingDto) => {
    if (onSelectBooking) {
      onSelectBooking(booking.booking_id);
    } else {
      window.dispatchEvent(
        new CustomEvent('lc:navigate-booking', { detail: { bookingId: booking.booking_id } })
      );
    }
  };
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [timeFilter, setTimeFilter] = useState<TimeFilterKey>('ALL');
  const [statusFilter, setStatusFilter] = useState<HistoryFilterKey>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Action states
  const [payingBookingId, setPayingBookingId] = useState<number | null>(null);
  const [cancelTargetBooking, setCancelTargetBooking] = useState<BookingDto | null>(null);
  const [cancelRefundForm, setCancelRefundForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [refundBankModalBooking, setRefundBankModalBooking] = useState<BookingDto | null>(null);
  const [refundBankForm, setRefundBankForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState<boolean>(false);
  const [reviewBooking, setReviewBooking] = useState<BookingDto | null>(null);
  const [reviewModalMode, setReviewModalMode] = useState<'create' | 'view'>('create');
  const [existingReviews, setExistingReviews] = useState<ReviewDto[]>([]);
  const [isLoadingExistingReviews, setIsLoadingExistingReviews] = useState<boolean>(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  // Filter by search + time first so status pills always show accurate live counts
  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();

    return bookings.filter((b) => {
      if (q) {
        const haystack = [
          b.workshop_name,
          b.booking_code,
          b.artisan_name,
          b.village_name,
          b.village_province,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (timeFilter !== 'ALL') {
        const startMs = new Date(b.start_at).getTime();
        const createdMs = new Date(b.created_at).getTime();
        if (timeFilter === '30D' && now - createdMs > 30 * 86400000) return false;
        if (timeFilter === '90D' && now - createdMs > 90 * 86400000) return false;
        if (timeFilter === 'UPCOMING' && !Number.isNaN(startMs) && startMs < now) return false;
        if (timeFilter === 'PAST' && !Number.isNaN(startMs) && startMs >= now) return false;
      }

      return true;
    });
  }, [bookings, searchQuery, timeFilter]);

  const counts = useMemo(() => {
    const c = {
      ALL: baseFiltered.length,
      UNPAID: 0,
      CONFIRMED: 0,
      CHECKED_IN: 0,
      NO_SHOW: 0,
      CANCELLED: 0,
    };
    baseFiltered.forEach((b) => {
      c[classifyBooking(b)] += 1;
    });
    return c;
  }, [baseFiltered]);

  const filteredBookings = useMemo(() => {
    if (statusFilter === 'ALL') return baseFiltered;
    return baseFiltered.filter((b) => classifyBooking(b) === statusFilter);
  }, [baseFiltered, statusFilter]);

  const totalBookingPages = Math.max(1, Math.ceil(filteredBookings.length / PAGE_SIZE));
  const safeBookingPage = Math.min(currentPage, totalBookingPages);

  const displayedBookings = useMemo(() => {
    const start = (safeBookingPage - 1) * PAGE_SIZE;
    return filteredBookings.slice(start, start + PAGE_SIZE);
  }, [filteredBookings, safeBookingPage]);

  const handlePayNow = async (booking: BookingDto) => {
    setPayingBookingId(booking.booking_id);
    try {
      const returnUrl = `${window.location.origin}/payment/vnpay-return`;
      const res = await paymentsApi.createVnpayUrl({
        booking_id: booking.booking_id,
        bank_code: '',
        locale: 'vn',
        return_url: returnUrl,
      });
      if (res.success && res.data?.payment_url) {
        onShowToast('Đang chuyển hướng sang cổng thanh toán VNPay...');
        window.location.href = res.data.payment_url;
      } else {
        onShowToast(res.message || 'Không thể khởi tạo liên kết thanh toán VNPay.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Đã có lỗi khi khởi tạo thanh toán.');
    } finally {
      setPayingBookingId(null);
    }
  };

  const handleOpenReviewModal = (booking: BookingDto) => {
    setReviewModalMode('create');
    setExistingReviews([]);
    setReviewBooking(booking);
  };

  const handleOpenViewReviewModal = async (booking: BookingDto) => {
    setReviewModalMode('view');
    setExistingReviews([]);
    setReviewBooking(booking);
    setIsLoadingExistingReviews(true);
    try {
      const res = await ordersApi.getMyReviews({ booking_id: booking.booking_id });
      if (res.success && Array.isArray(res.data)) {
        setExistingReviews(res.data);
      } else {
        onShowToast(res.message || 'Không thể tải đánh giá của bạn.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể tải đánh giá lúc này.');
    } finally {
      setIsLoadingExistingReviews(false);
    }
  };

  const handleSubmitReview = async (payload: ReviewModalSubmitPayload) => {
    if (!reviewBooking) return;
    setIsSubmittingReview(true);
    try {
      const res = await bookingsApi.submitReview({
        booking: reviewBooking.booking_id,
        rating: payload.rating,
        title: payload.title || `Trải nghiệm ${reviewBooking.workshop_name}`,
        content: payload.content,
        image_urls: payload.image_urls,
      });
      if (res.success) {
        onShowToast('Cảm ơn bạn đã gửi đánh giá trải nghiệm workshop!');
        onBookingReviewed?.(reviewBooking.booking_id, true);
        setReviewBooking(null);
      } else {
        onShowToast(res.message || 'Không thể gửi đánh giá.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể gửi đánh giá lúc này.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleUpdateReview = async (
    reviewId: number,
    payload: { rating: number; title: string; content: string; image_urls: string[] }
  ) => {
    setIsSubmittingReview(true);
    try {
      const res = await ordersApi.updateReview(reviewId, payload);
      if (res.success && res.data) {
        setExistingReviews((prev) =>
          prev.map((r) => (r.review_id === reviewId ? res.data : r))
        );
        onShowToast('Đã cập nhật đánh giá trải nghiệm của bạn!');
        return res.data;
      }
      onShowToast(res.message || 'Không thể cập nhật đánh giá.');
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể cập nhật đánh giá lúc này.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleDeleteReview = async (reviewId: number) => {
    if (!reviewBooking) return;
    try {
      const res = await ordersApi.deleteReview(reviewId);
      if (res.success) {
        onBookingReviewed?.(reviewBooking.booking_id, false);
        setExistingReviews([]);
        setReviewBooking(null);
        onShowToast('Đã xóa đánh giá của bạn.');
      } else {
        onShowToast(res.message || 'Không thể xóa đánh giá.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể xóa đánh giá lúc này.');
    }
  };

  const STATUS_PILLS: Array<{ key: HistoryFilterKey; label: string }> = [
    { key: 'ALL', label: `Tất cả (${counts.ALL})` },
    { key: 'UNPAID', label: `Chờ thanh toán (${counts.UNPAID})` },
    { key: 'CONFIRMED', label: `Đã xác nhận (${counts.CONFIRMED})` },
    { key: 'CHECKED_IN', label: `Đã check-in (${counts.CHECKED_IN})` },
    ...(counts.NO_SHOW > 0 ? [{ key: 'NO_SHOW' as HistoryFilterKey, label: `Không tham gia (${counts.NO_SHOW})` }] : []),
    { key: 'CANCELLED', label: `Đã hủy (${counts.CANCELLED})` },
  ];

  return (
    <div className="pbh-card">
      {/* 1. Search & Time Filter Toolbar */}
      <div className="pbh-toolbar">
        <div className="pbh-search-wrap">
          <span className="pbh-search-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            className="pbh-search-input"
            placeholder="Tìm theo tên, mã đặt..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
          />
        </div>

        <div className="pbh-time-filter">
          <label htmlFor="pbh-time-select" className="pbh-time-label">
            Thời gian:
          </label>
          <select
            id="pbh-time-select"
            className="pbh-time-select"
            value={timeFilter}
            onChange={(e) => {
              setTimeFilter(e.target.value as TimeFilterKey);
              setCurrentPage(1);
            }}
          >
            <option value="ALL">Tất cả thời gian</option>
            <option value="30D">30 ngày gần đây</option>
            <option value="90D">3 tháng gần đây</option>
            <option value="UPCOMING">Sắp diễn ra</option>
            <option value="PAST">Đã diễn ra</option>
          </select>
        </div>
      </div>

      {/* 2. Status Filter Pills */}
      <div className="pbh-status-pills" role="tablist" aria-label="Lọc trạng thái đặt workshop">
        {STATUS_PILLS.map((pill) => (
          <button
            key={pill.key}
            type="button"
            role="tab"
            aria-selected={statusFilter === pill.key}
            className={`pbh-filter-pill ${statusFilter === pill.key ? 'active' : ''}`}
            onClick={() => {
              setStatusFilter(pill.key);
              setCurrentPage(1);
            }}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {/* 3. Booking Cards List */}
      {isLoading ? (
        <div className="profile-empty-state">Đang tải lịch sử đặt workshop...</div>
      ) : bookings.length === 0 ? (
        <div className="profile-empty-state">
          <p className="profile-empty-title">Chưa có lịch sử đặt workshop</p>
          <p className="profile-empty-desc">
            Bạn chưa tham gia hoặc đặt lịch workshop trải nghiệm nào.
          </p>
          {onExploreWorkshops && (
            <button type="button" className="profile-btn-save" onClick={onExploreWorkshops}>
              Khám phá Workshop ngay
            </button>
          )}
        </div>
      ) : displayedBookings.length === 0 ? (
        <div className="profile-empty-state">
          <p className="profile-empty-title">Không tìm thấy lượt đặt phù hợp</p>
          <p className="profile-empty-desc">
            Thử đổi từ khóa tìm kiếm, khoảng thời gian hoặc chọn trạng thái khác.
          </p>
          <button
            type="button"
            className="pbh-btn white-outline"
            onClick={() => {
              setSearchQuery('');
              setTimeFilter('ALL');
              setStatusFilter('ALL');
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
      ) : (
        <div className="pbh-list">
          {displayedBookings.map((booking) => {
            const state = classifyBooking(booking);
            const locationShort = [booking.village_name, booking.village_province]
              .filter(Boolean)
              .join(', ');
            const artisanLocation = [booking.artisan_name, locationShort || booking.location_address]
              .filter(Boolean)
              .join(' • ');
            const dateTimeLine = `${formatFullDateVN(toDateKey(booking.start_at))} · ${formatTimeRange(
              booking.start_at,
              booking.end_at
            )}`;

            return (
              <article key={booking.booking_id} className="pbh-item-card">
                {/* Left Thumbnail + Details */}
                <div className="pbh-item-left">
                  <div className="pbh-thumb-wrap">
                    <img
                      src={booking.workshop_image || BOOKING_FALLBACK_IMG}
                      alt={booking.workshop_name}
                      className="pbh-thumb"
                    />
                  </div>

                  <div className="pbh-item-body">
                    {/* Row 1: Primary Status Badge + Booking Code */}
                    <div className="pbh-badges-row">
                      {state === 'UNPAID' && (
                        <span className="pbh-status-badge unpaid">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <line x1="2" y1="10" x2="22" y2="10" />
                          </svg>
                          <span>Chờ thanh toán</span>
                        </span>
                      )}
                      {state === 'CONFIRMED' && (
                        <span className="pbh-status-badge confirmed">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          <span>Đã xác nhận</span>
                        </span>
                      )}
                      {state === 'CHECKED_IN' && (
                        <span className="pbh-status-badge completed">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                          <span>Đã check-in</span>
                        </span>
                      )}
                      {(state === 'CANCELLED' || state === 'NO_SHOW') && (
                        <span className="pbh-status-badge cancelled">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                          <span>{getTerminalStatusLabel(booking.status)}</span>
                        </span>
                      )}

                      <span className="pbh-code-chip">Mã: {booking.booking_code}</span>
                    </div>

                    {/* Row 2: Payment / Hold / Refund Sub-chip */}
                    <div className="pbh-sub-badge-row">
                      {state === 'UNPAID' && (
                        <span className="pbh-sub-chip hold">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 6 12 12 16 14" />
                          </svg>
                          <span>{getHoldRemainingText(booking.expires_at, booking.start_at)}</span>
                        </span>
                      )}
                      {state === 'CONFIRMED' && (() => {
                        const endMs = new Date(booking.end_at).getTime();
                        const hasEnded = !Number.isNaN(endMs) && endMs <= Date.now();
                        return (
                          <span className={`pbh-sub-chip ${hasEnded ? 'hold' : 'paid-method'}`}>
                            {hasEnded
                              ? 'Đã qua giờ học · Chờ làng nghề xác nhận hoàn thành'
                              : booking.payment_status === 'PAID'
                                ? `Đã thanh toán (${formatPaymentMethodShort(booking.payment_method)})`
                                : 'Đã xác nhận lịch xưởng'}
                          </span>
                        );
                      })()}
                      {state === 'CHECKED_IN' && (
                        <span className="pbh-sub-chip">
                          {(booking.session_status || '').toUpperCase() === 'COMPLETED'
                            ? 'Buổi workshop đã kết thúc · Đã thanh toán'
                            : 'Đã check-in · Chờ buổi workshop kết thúc để đánh giá'}
                        </span>
                      )}
                      {state === 'NO_SHOW' && (
                        <span className="pbh-sub-chip hold">Không hoàn tiền</span>
                      )}
                      {state === 'CANCELLED' && booking.refund && (() => {
                        const rfSt = (booking.refund.status || '').toUpperCase();
                        const chipClass =
                          rfSt === 'COMPLETED'
                            ? 'refunded'
                            : rfSt === 'REJECTED'
                              ? 'rejected'
                              : 'hold';
                        const refundedAmt =
                          booking.refund.amount_approved && Number(booking.refund.amount_approved) > 0
                            ? booking.refund.amount_approved
                            : booking.refund.amount_requested;
                        return (
                          <span className={`pbh-sub-chip ${chipClass}`}>
                            {rfSt === 'COMPLETED'
                              ? `✓ Đã hoàn tiền (${formatVND(refundedAmt)})`
                              : rfSt === 'REJECTED'
                                ? 'Hoàn tiền bị từ chối'
                                : rfSt === 'PROCESSING'
                                  ? `Đang chuyển khoản hoàn tiền (${booking.refund.refund_code})`
                                  : `Đang chờ Admin duyệt hoàn tiền (${booking.refund.refund_code})`}
                          </span>
                        );
                      })()}
                      {state === 'CANCELLED' && !booking.refund && booking.payment_status !== 'PAID' && (() => {
                        const startMs = new Date(booking.start_at).getTime();
                        const isPast = !Number.isNaN(startMs) && startMs <= Date.now();
                        return (
                          <span className="pbh-sub-chip">
                            {isPast ? 'Đã quá giờ · Chưa thanh toán' : 'Hết hạn thanh toán / Đã hủy'}
                          </span>
                        );
                      })()}
                    </div>

                    {/* Workshop Title */}
                    <h4 className="pbh-ws-title">{booking.workshop_name}</h4>

                    {/* 3 Icon Info Lines */}
                    <div className="pbh-meta-list">
                      <span className="pbh-meta-line">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        <span>{artisanLocation}</span>
                      </span>

                      <span className="pbh-meta-line">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                        <span>{dateTimeLine}</span>
                      </span>

                      <span className="pbh-meta-line">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                        </svg>
                        <span>{booking.participant_count} người tham gia</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right Price + Action Buttons */}
                <div className="pbh-item-right">
                  <div className="pbh-price-box">
                    <span className="pbh-price-label">Tổng phí trải nghiệm</span>
                    <span className={`pbh-price-val ${state === 'UNPAID' ? 'clay' : ''}`}>
                      {formatVND(booking.total_amount)}
                    </span>
                  </div>

                  <div className="pbh-actions-row">
                    {(() => {
                      const startMs = new Date(booking.start_at).getTime();
                      const hasStarted = !Number.isNaN(startMs) && startMs <= Date.now();
                      return (
                        <>
                    {state === 'UNPAID' && (
                      <>
                        {!hasStarted && (
                          <button
                            type="button"
                            className="pbh-btn muted"
                            disabled={cancellingBookingId === booking.booking_id}
                            onClick={() => setCancelTargetBooking(booking)}
                          >
                            Hủy
                          </button>
                        )}
                        <button
                          type="button"
                          className="pbh-btn white-outline"
                          onClick={() => handleOpenDetail(booking)}
                        >
                          Xem chi tiết
                        </button>
                        {!hasStarted && (
                          <button
                            type="button"
                            className="pbh-btn forest"
                            disabled={payingBookingId === booking.booking_id}
                            onClick={() => handlePayNow(booking)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <rect x="2" y="5" width="20" height="14" rx="2" />
                              <line x1="2" y1="10" x2="22" y2="10" />
                            </svg>
                            <span>
                              {payingBookingId === booking.booking_id
                                ? 'Đang chuyển...'
                                : 'Thanh toán ngay'}
                            </span>
                          </button>
                        )}
                      </>
                    )}

                    {state === 'CONFIRMED' && (
                      <>
                        {!hasStarted && (
                          <button
                            type="button"
                            className="pbh-btn muted"
                            disabled={cancellingBookingId === booking.booking_id}
                            onClick={() => setCancelTargetBooking(booking)}
                          >
                            {cancellingBookingId === booking.booking_id
                              ? 'Đang hủy...'
                              : 'Hủy đặt chỗ'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="pbh-btn forest"
                          onClick={() => handleOpenDetail(booking)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                          </svg>
                          <span>Xem chi tiết đặt chỗ</span>
                        </button>
                      </>
                    )}
                        </>
                      );
                    })()}

                    {state === 'CHECKED_IN' && (
                      <>
                        <button
                          type="button"
                          className="pbh-btn muted"
                          onClick={() => handleOpenDetail(booking)}
                        >
                          Xem chi tiết
                        </button>
                        {booking.has_review ? (
                          <button
                            type="button"
                            className="pbh-btn review-view"
                            onClick={() => handleOpenViewReviewModal(booking)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="#D99324" stroke="#D99324" strokeWidth="1.5">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                            <span>Xem đánh giá</span>
                          </button>
                        ) : (booking.can_review ?? ((booking.session_status || '').toUpperCase() === 'COMPLETED')) ? (
                          <button
                            type="button"
                            className="pbh-btn clay"
                            onClick={() => handleOpenReviewModal(booking)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="#FDE047" stroke="#FDE047" strokeWidth="1.6">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                            <span>Đánh giá trải nghiệm</span>
                          </button>
                        ) : null}
                      </>
                    )}

                    {(state === 'CANCELLED' || state === 'NO_SHOW') && (
                      <>
                        {state === 'CANCELLED' &&
                          booking.refund &&
                          ((booking.refund.status === 'REQUESTED' && !booking.refund.bank_account_number) ||
                            booking.refund.status === 'REJECTED') && (
                            <button
                              type="button"
                              className="pbh-btn primary"
                              onClick={() => {
                                setRefundBankForm({
                                  reason: booking.refund?.reason || 'Bổ sung thông tin tài khoản nhận hoàn tiền',
                                  bank_name: booking.refund?.bank_name || '',
                                  bank_account_number: booking.refund?.bank_account_number || '',
                                  bank_account_holder: booking.refund?.bank_account_holder || '',
                                });
                                setRefundBankModalBooking(booking);
                              }}
                            >
                              Bổ sung TK hoàn tiền
                            </button>
                          )}
                        <button
                          type="button"
                          className="pbh-btn white-outline"
                          onClick={() => handleOpenDetail(booking)}
                        >
                          Xem chi tiết
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 4. Bottom Pagination Bar */}
      <Pagination
        currentPage={safeBookingPage}
        totalItems={filteredBookings.length}
        pageSize={PAGE_SIZE}
        itemLabel="lượt đặt workshop"
        compact
        onPageChange={(page) => {
          setCurrentPage(page);
          window.scrollTo({ top: 120, behavior: 'smooth' });
        }}
      />

      {/* Modal 0: Cancel Confirmation Modal (+ Mandatory Refund Bank Form if PAID) */}
      <Modal
        isOpen={Boolean(cancelTargetBooking)}
        onClose={() => cancellingBookingId === null && setCancelTargetBooking(null)}
        title={
          cancelTargetBooking?.payment_status === 'PAID'
            ? 'Hủy đặt chỗ & Gửi yêu cầu hoàn tiền'
            : 'Xác nhận hủy đặt chỗ'
        }
        maxWidth={cancelTargetBooking?.payment_status === 'PAID' ? '560px' : '460px'}
      >
        {cancelTargetBooking && (() => {
          const isPaid = (cancelTargetBooking.payment_status || '').toUpperCase() === 'PAID';
          const preview = computeWorkshopRefundPreview(cancelTargetBooking);
          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isPaid) {
                  const errMsg = validateRefundForm(cancelRefundForm);
                  if (errMsg) {
                    onShowToast(errMsg);
                    return;
                  }
                }
                const id = cancelTargetBooking.booking_id;
                await onCancelBooking(
                  id,
                  isPaid
                    ? {
                        reason: cancelRefundForm.reason.trim(),
                        bank_name: cancelRefundForm.bank_name.trim(),
                        bank_account_number: cancelRefundForm.bank_account_number.trim().replace(/\s+/g, ''),
                        bank_account_holder: cancelRefundForm.bank_account_holder.trim(),
                      }
                    : undefined
                );
                setCancelTargetBooking(null);
                setCancelRefundForm(EMPTY_REFUND_FORM);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#414846' }}>
                Bạn có chắc muốn hủy lượt đặt <strong>{cancelTargetBooking.workshop_name}</strong> (mã{' '}
                <strong>{cancelTargetBooking.booking_code}</strong>) không?
              </p>

              {isPaid && (
                <RefundRequestFormFields
                  value={cancelRefundForm}
                  onChange={setCancelRefundForm}
                  refundAmountPreview={preview.amount}
                  policyNote={preview.note}
                />
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="pbh-btn white-outline"
                  disabled={cancellingBookingId === cancelTargetBooking.booking_id}
                  onClick={() => setCancelTargetBooking(null)}
                >
                  Giữ lại
                </button>
                <button
                  type="submit"
                  className="pbh-btn clay"
                  disabled={cancellingBookingId === cancelTargetBooking.booking_id}
                >
                  {cancellingBookingId === cancelTargetBooking.booking_id
                    ? 'Đang xử lý...'
                    : isPaid
                      ? 'Hủy chỗ & Gửi yêu cầu hoàn tiền'
                      : 'Xác nhận hủy'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Modal 0.5: Supplement Refund Bank Account Info */}
      <Modal
        isOpen={Boolean(refundBankModalBooking)}
        onClose={() => !isSubmittingRefund && setRefundBankModalBooking(null)}
        title={`Bổ sung TK hoàn tiền ${refundBankModalBooking?.booking_code || ''}`}
        maxWidth="560px"
      >
        {refundBankModalBooking && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const errMsg = validateRefundForm(refundBankForm);
              if (errMsg) {
                onShowToast(errMsg);
                return;
              }
              setIsSubmittingRefund(true);
              try {
                const res = await paymentsApi.createRefundRequest({
                  booking_id: refundBankModalBooking.booking_id,
                  reason: refundBankForm.reason.trim(),
                  bank_name: refundBankForm.bank_name.trim(),
                  bank_account_number: refundBankForm.bank_account_number.trim().replace(/\s+/g, ''),
                  bank_account_holder: refundBankForm.bank_account_holder.trim(),
                });
                if (res.success && res.data) {
                  const updated: BookingDto = {
                    ...refundBankModalBooking,
                    refund: {
                      refund_id: res.data.refund_id,
                      refund_code: res.data.refund_code,
                      status: res.data.status,
                      amount_requested: res.data.amount_requested,
                      amount_approved: res.data.amount_approved,
                      reason: res.data.reason,
                      bank_name: res.data.bank_name,
                      bank_account_number: res.data.bank_account_number,
                      bank_account_holder: res.data.bank_account_holder,
                      admin_note: res.data.admin_note,
                      requested_at: res.data.requested_at,
                      processed_at: res.data.processed_at,
                    },
                  };
                  onBookingUpdated?.(updated);
                  onShowToast('Đã gửi thông tin tài khoản hoàn tiền tới Quản trị viên!');
                  setRefundBankModalBooking(null);
                } else {
                  onShowToast(res.message || 'Không thể gửi yêu cầu hoàn tiền.');
                }
              } catch (err: any) {
                onShowToast(err?.message || 'Không thể gửi yêu cầu hoàn tiền.');
              } finally {
                setIsSubmittingRefund(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <RefundRequestFormFields
              value={refundBankForm}
              onChange={setRefundBankForm}
              refundAmountPreview={refundBankModalBooking.refund?.amount_requested || refundBankModalBooking.total_amount}
              policyNote="Cung cấp tài khoản nhận tiền để Quản trị viên tiến hành chuyển khoản hoàn tiền cho bạn."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="pbh-btn white-outline"
                disabled={isSubmittingRefund}
                onClick={() => setRefundBankModalBooking(null)}
              >
                Hủy
              </button>
              <button type="submit" className="pbh-btn forest" disabled={isSubmittingRefund}>
                {isSubmittingRefund ? 'Đang gửi...' : 'Gửi tới Quản trị viên'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal 2: Refined Experience Review Modal (Create / View / Edit) */}
      <ReviewModal
        isOpen={Boolean(reviewBooking)}
        onClose={() => setReviewBooking(null)}
        mode="workshop"
        isViewMode={reviewModalMode === 'view'}
        existingReviews={existingReviews}
        isLoadingExisting={isLoadingExistingReviews}
        targetTitle={reviewBooking?.workshop_name || 'Trải nghiệm Workshop'}
        targetSubtitle={
          [reviewBooking?.artisan_name, reviewBooking?.village_name].filter(Boolean).join(' • ') ||
          undefined
        }
        targetImage={reviewBooking?.workshop_image || BOOKING_FALLBACK_IMG}
        isSubmitting={isSubmittingReview}
        onSubmit={handleSubmitReview}
        onUpdateReview={handleUpdateReview}
        onDeleteReview={handleDeleteReview}
      />
    </div>
  );
};

export default WorkshopBookingHistoryTab;
