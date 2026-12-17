import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import Modal from '@/components/ui/Modal';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import {
  authApi,
  discoveryApi,
  bookingsApi,
  paymentsApi,
  getAccessToken,
  WorkshopDetailDto,
  WorkshopSessionDto,
  BookingDto,
  PaymentDto,
  PaymentMethodCode,
} from '@/services/api';
import {
  BOOKING_FALLBACK_IMG as FALLBACK_IMG,
  WEEKDAY_SHORT,
  formatDurationHours,
  formatFullDateVN,
  formatMonthYearVN,
  formatTimeRange,
  formatVND,
  inferShiftLabel,
  toDateKey,
} from './bookingUtils';
import WorkshopBookingConfirmStep from './WorkshopBookingConfirmStep';
import WorkshopBookingPaymentStep from './WorkshopBookingPaymentStep';
import { PaymentResultView } from '@/features/payments';

export interface WorkshopBookingPrefill {
  sessionId?: number | null;
  participantCount?: number;
  specialRequest?: string;
}

interface WorkshopBookingPageProps {
  workshopSlugOrId: string | number;
  prefill?: WorkshopBookingPrefill | null;
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: FooterSectionKey, search?: string, villageId?: number) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onBackToWorkshopDetail?: (slugOrId: string | number) => void;
  onViewBookingDetail?: (bookingId: number) => void;
  onNavigateToLogin?: () => void;
  onNavigateToProfile?: () => void;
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

export const WorkshopBookingPage: React.FC<WorkshopBookingPageProps> = ({
  workshopSlugOrId,
  prefill = null,
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onBackToWorkshopDetail,
  onViewBookingDetail,
  onNavigateToLogin,
  onNavigateToProfile,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [workshop, setWorkshop] = useState<WorkshopDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Step 1: Date & Shift
  const [selectedDateKey, setSelectedDateKey] = useState<string>('');
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);

  // Step 2: Participants
  const [participantCount, setParticipantCount] = useState<number>(
    prefill?.participantCount || 2
  );

  // Step 3: Contact Info
  const [contactName, setContactName] = useState<string>(
    currentUser?.fullName || currentUser?.full_name || ''
  );
  const [contactPhone, setContactPhone] = useState<string>('');
  const [contactEmail, setContactEmail] = useState<string>(currentUser?.email || '');
  const [specialRequest, setSpecialRequest] = useState<string>(prefill?.specialRequest || '');
  const [agreedTerms, setAgreedTerms] = useState<boolean>(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Multi-step Checkout State (1: Thông tin, 2: Xác nhận, 3: Thanh toán)
  const [bookingStep, setBookingStep] = useState<1 | 2 | 3>(1);
  const [confirmAgreed, setConfirmAgreed] = useState<boolean>(true);
  const [confirmError, setConfirmError] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>('VNPAY');

  // Submit & Confirmation State
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [pendingBooking, setPendingBooking] = useState<BookingDto | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingDto | null>(null);
  const [confirmedPayment, setConfirmedPayment] = useState<PaymentDto | null>(null);
  const [policyModalOpen, setPolicyModalOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Refs for smooth step jumping
  const step1Ref = useRef<HTMLElement | null>(null);
  const step2Ref = useRef<HTMLElement | null>(null);
  const step3Ref = useRef<HTMLElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  // Load Workshop Detail + Sessions
  const fetchWorkshop = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await discoveryApi.getWorkshopDetail(workshopSlugOrId);
      if (res.success && res.data) {
        const data = res.data;
        setWorkshop(data);
        const sessions = data.sessions || [];
        if (sessions.length > 0) {
          const minP = data.min_participants || 1;
          const prefilledSes = prefill?.sessionId
            ? sessions.find(
              (s) =>
                s.session_id === prefill.sessionId &&
                s.status === 'OPEN' &&
                s.remaining_seats >= minP
            )
            : null;
          const firstOpen =
            prefilledSes ||
            sessions.find((s) => s.status === 'OPEN' && s.remaining_seats >= minP) ||
            sessions[0];

          setSelectedDateKey(toDateKey(firstOpen.start_at));
          setSelectedSessionId(firstOpen.session_id);

          const maxP = Math.max(minP, firstOpen.remaining_seats || 1);
          const desired = prefill?.participantCount || Math.min(2, maxP);
          setParticipantCount(
            firstOpen.remaining_seats >= minP
              ? Math.max(minP, Math.min(desired, firstOpen.remaining_seats))
              : minP
          );
        }
      } else {
        setLoadError(res.message || 'Không tìm thấy thông tin workshop.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Đã có lỗi khi tải dữ liệu đặt trải nghiệm.');
    } finally {
      setIsLoading(false);
    }
  }, [workshopSlugOrId, prefill?.sessionId, prefill?.participantCount]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    fetchWorkshop();
  }, [fetchWorkshop]);

  // Pre-fill user contact details from backend profile if authenticated
  useEffect(() => {
    if (!getAccessToken()) return;
    authApi
      .getMe()
      .then((res) => {
        if (res.success && res.data) {
          setContactName((prev) => prev || res.data.full_name || '');
          setContactPhone((prev) => prev || res.data.phone || '');
          setContactEmail((prev) => prev || res.data.email || '');
        }
      })
      .catch(() => {
        // Fallback to currentUser prop already in state
      });
  }, []);

  // Group sessions into up to 7 unique calendar dates
  const dateGroups = useMemo(() => {
    const map = new Map<string, WorkshopSessionDto[]>();
    (workshop?.sessions || []).forEach((ses) => {
      const key = toDateKey(ses.start_at);
      const list = map.get(key) || [];
      list.push(ses);
      map.set(key, list);
    });

    return Array.from(map.entries())
      .slice(0, 21)
      .map(([dateKey, sessions]) => {
        const d = new Date(`${dateKey}T00:00:00`);
        const minP = workshop?.min_participants || 1;
        const openSessions = sessions.filter((s) => {
          const reqMin = s.booked_participants > 0 ? 1 : minP;
          return s.status === 'OPEN' && s.remaining_seats >= reqMin;
        });
        const totalRemaining = openSessions.reduce((sum, s) => sum + s.remaining_seats, 0);
        const minShiftRemaining = openSessions.reduce(
          (min, s) => Math.min(min, s.remaining_seats),
          openSessions.length > 0 ? openSessions[0].remaining_seats : 0
        );
        return {
          dateKey,
          weekday: WEEKDAY_SHORT[d.getDay()],
          day: d.getDate(),
          sessions,
          isAllFull: openSessions.length === 0,
          totalRemaining,
          minShiftRemaining,
        };
      });
  }, [workshop]);

  const shiftsForSelectedDate = useMemo(() => {
    const group = dateGroups.find((g) => g.dateKey === selectedDateKey);
    return group ? group.sessions : [];
  }, [dateGroups, selectedDateKey]);

  const selectedSession = useMemo(() => {
    return (workshop?.sessions || []).find((s) => s.session_id === selectedSessionId) || null;
  }, [workshop, selectedSessionId]);

  const effectiveMinParticipants =
    selectedSession && selectedSession.booked_participants > 0
      ? 1
      : workshop?.min_participants || 1;
  const minParticipants = effectiveMinParticipants;
  const maxSelectableSeats = selectedSession
    ? Math.max(0, selectedSession.remaining_seats)
    : 10;

  const unitPrice = selectedSession
    ? Number(selectedSession.price_per_person)
    : Number(workshop?.price_per_person || 0);
  const totalAmount = unitPrice * participantCount;

  const isSessionReady = Boolean(
    selectedSession &&
      selectedSession.status === 'OPEN' &&
      selectedSession.remaining_seats >= minParticipants
  );

  const getSessionMinParticipants = (ses: WorkshopSessionDto): number => {
    const baseMin = Math.max(1, workshop?.min_participants || 1);
    return ses.booked_participants > 0 ? 1 : baseMin;
  };

  const handleSelectDate = (dateKey: string) => {
    const group = dateGroups.find((g) => g.dateKey === dateKey);
    if (!group || group.isAllFull) return;
    setSelectedDateKey(dateKey);
    const firstAvail =
      group.sessions.find((s) => s.status === 'OPEN' && s.remaining_seats >= getSessionMinParticipants(s)) ||
      group.sessions[0];
    if (firstAvail) {
      const sesMin = getSessionMinParticipants(firstAvail);
      setSelectedSessionId(firstAvail.session_id);
      if (firstAvail.remaining_seats >= sesMin) {
        setParticipantCount((curr) =>
          Math.max(sesMin, Math.min(curr, firstAvail.remaining_seats))
        );
      }
    }
  };

  const handleSelectShift = (ses: WorkshopSessionDto) => {
    const sesMin = getSessionMinParticipants(ses);
    if (ses.status !== 'OPEN' || ses.remaining_seats < sesMin) return;
    setSelectedSessionId(ses.session_id);
    setParticipantCount((curr) =>
      Math.max(sesMin, Math.min(curr, ses.remaining_seats))
    );
  };

  const scrollToStep = (step: 1 | 2 | 3) => {
    const target =
      step === 1 ? step1Ref.current : step === 2 ? step2Ref.current : step3Ref.current;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (
      !selectedSession ||
      selectedSession.status !== 'OPEN' ||
      selectedSession.remaining_seats < minParticipants
    ) {
      errors.session =
        selectedSession && selectedSession.remaining_seats > 0 && selectedSession.remaining_seats < minParticipants
          ? `Ca học này chỉ còn ${selectedSession.remaining_seats} chỗ, chưa đủ tối thiểu ${minParticipants} học viên.`
          : 'Vui lòng chọn ngày và khung giờ còn chỗ trống.';
    } else if (participantCount > selectedSession.remaining_seats) {
      errors.session = `Số lượng người tham gia vượt quá số chỗ còn lại (${selectedSession.remaining_seats} chỗ).`;
    }
    if (!contactName.trim()) {
      errors.contactName = 'Vui lòng nhập họ và tên người đại diện.';
    }
    const cleanPhone = contactPhone.replace(/\s+/g, '');
    if (!cleanPhone) {
      errors.contactPhone = 'Vui lòng nhập số điện thoại liên lạc.';
    } else if (!/^[0-9+]{9,15}$/.test(cleanPhone)) {
      errors.contactPhone = 'Số điện thoại không hợp lệ (cần 9–15 chữ số).';
    }
    if (!contactEmail.trim()) {
      errors.contactEmail = 'Vui lòng nhập email nhận vé điện tử.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      errors.contactEmail = 'Địa chỉ email chưa đúng định dạng.';
    }
    if (!agreedTerms) {
      errors.terms = 'Vui lòng đồng ý với Điều khoản dịch vụ và Chính sách hoàn hủy.';
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      if (errors.session) scrollToStep(1);
      else scrollToStep(3);
      return false;
    }
    return true;
  };

  const handleProceedToConfirm = () => {
    if (!workshop) return;
    if (!validateForm()) {
      showToast('Vui lòng kiểm tra lại thông tin còn thiếu trước khi tiếp tục.');
      return;
    }
    setConfirmError('');
    setBookingStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToEdit = (focusSection?: 1 | 2 | 3) => {
    if (pendingBooking) {
      showToast('Lượt đặt chỗ đã được khởi tạo và giữ chỗ. Vui lòng hoàn tất thanh toán hoặc hủy trong Hồ sơ → Workshop.');
      return;
    }
    setBookingStep(1);
    setConfirmError('');
    if (focusSection) {
      setTimeout(() => scrollToStep(focusSection), 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleProceedToPayment = () => {
    if (!workshop) return;
    if (!confirmAgreed) {
      setConfirmError('Vui lòng xác nhận đã kiểm tra thông tin và đồng ý với điều khoản.');
      showToast('Vui lòng tích chọn xác nhận điều khoản trước khi tiếp tục.');
      return;
    }
    setConfirmError('');
    setBookingStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCompletePayment = async () => {
    if (!workshop) return;
    if (!getAccessToken()) {
      showToast('Vui lòng đăng nhập để thanh toán và nhận vé điện tử.');
      onNavigateToLogin?.();
      return;
    }
    if (!validateForm()) {
      setBookingStep(1);
      showToast('Vui lòng kiểm tra lại thông tin còn thiếu trước khi thanh toán.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Reuse pendingBooking if already created on a previous attempt to prevent duplicate seat locks
      let targetBooking = pendingBooking;
      if (!targetBooking) {
        const bookingRes = await bookingsApi.createBooking({
          workshop_id: workshop.workshop_id,
          session_id: selectedSession?.session_id,
          participant_count: participantCount,
          contact_name: contactName.trim(),
          contact_phone: contactPhone.trim(),
          contact_email: contactEmail.trim(),
          special_request: specialRequest.trim() || undefined,
        });

        if (!bookingRes.success || !bookingRes.data) {
          showToast(bookingRes.message || 'Không thể khởi tạo đơn đặt chỗ workshop.');
          return;
        }
        targetBooking = bookingRes.data;
        setPendingBooking(targetBooking);
      }

      // 2. Always route through real signed VNPay v2.1.0 gateway (never fake auto-success)
      const returnUrl = `${window.location.origin}/payment/vnpay-return`;
      const vnpayRes = await paymentsApi.createVnpayUrl({
        booking_id: targetBooking.booking_id,
        bank_code: '',
        locale: 'vn',
        return_url: returnUrl,
      });

      if (vnpayRes.success && vnpayRes.data?.payment_url) {
        showToast(
          vnpayRes.data.gateway_mode === 'VNPAY_GATEWAY'
            ? 'Đang chuyển hướng sang cổng thanh toán VNPay...'
            : 'Đang mở cổng thử nghiệm VNPay Sandbox...'
        );
        window.location.href = vnpayRes.data.payment_url;
        return;
      }

      showToast(vnpayRes.message || 'Không thể khởi tạo liên kết thanh toán VNPay. Vui lòng thử lại.');
    } catch (err: any) {
      showToast(err?.message || 'Đã xảy ra lỗi trong quá trình xử lý thanh toán.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'workshops') {
      onNavigateToWorkshops?.();
    } else if (section === 'villages') {
      onNavigateToVillages?.();
    } else if (section === 'products') {
      onNavigateToProducts?.();
    } else {
      onNavigateToExplore?.(section);
    }
  };

  const detail = workshop?.detail || null;
  const villageInfo = workshop?.village_info || null;
  const artisanInfo = workshop?.artisan_info || null;
  const artisanDisplayName =
    artisanInfo?.display_name || workshop?.artisan_name || 'Nghệ nhân bản địa';
  const villageShortName = (villageInfo?.village_name || workshop?.village_name || 'làng nghề')
    .replace(/^Làng\s+/i, '');
  const ratingScore = workshop?.average_rating ? workshop.average_rating.toFixed(1) : 'Mới';
  const reviewCount = workshop?.review_count || 0;

  const includedPerks =
    detail?.included_items && detail.included_items.length > 0
      ? detail.included_items
      : [
        { label: 'Toàn bộ nguyên liệu & dụng cụ thực hành', badge: 'Miễn phí' },
        { label: 'Đóng gói & bảo quản thành phẩm mang về', badge: 'Miễn phí' },
        { label: 'Trà đặc sản làng nghề đón tiếp', badge: 'Kèm theo' },
      ];

  return (
    <div className="wb-page">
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

      <main className="wb-main">
        {/* 1. Top Breadcrumb Bar (hidden on Payment Result screen which renders its own breadcrumb) */}
        {!confirmedBooking && (
        <div className="wb-breadcrumb-bar">
          <div className="wb-breadcrumb-inner">
            <nav className="wb-breadcrumbs" aria-label="Breadcrumb">
              <button
                type="button"
                className="wb-breadcrumb-link"
                onClick={onBackToHome}
              >
                Trang chủ
              </button>
              <span className="wb-breadcrumb-sep">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              {bookingStep === 1 && !confirmedBooking && (
                <>
                  <button
                    type="button"
                    className="wb-breadcrumb-link"
                    onClick={() => onNavigateToExplore?.('explore')}
                  >
                    Khám phá
                  </button>
                  <span className="wb-breadcrumb-sep">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </span>
                </>
              )}
              <button
                type="button"
                className="wb-breadcrumb-link"
                onClick={onNavigateToWorkshops}
              >
                Workshop
              </button>
              <span className="wb-breadcrumb-sep">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </span>
              {bookingStep === 3 && !confirmedBooking ? (
                <>
                  <button
                    type="button"
                    className="wb-breadcrumb-link"
                    disabled={Boolean(pendingBooking)}
                    onClick={() => {
                      if (pendingBooking) {
                        showToast('Lượt đặt chỗ đã được giữ. Vui lòng hoàn tất thanh toán hoặc quản lý trong Hồ sơ.');
                        return;
                      }
                      setBookingStep(2);
                    }}
                  >
                    Đặt workshop
                  </button>
                  <span className="wb-breadcrumb-sep">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </span>
                  <span className="wb-breadcrumb-current">Thanh toán</span>
                </>
              ) : bookingStep === 2 && !confirmedBooking ? (
                <>
                  <button
                    type="button"
                    className="wb-breadcrumb-link"
                    onClick={() => handleBackToEdit()}
                  >
                    Đặt workshop
                  </button>
                  <span className="wb-breadcrumb-sep">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </span>
                  <span className="wb-breadcrumb-current">Xác nhận</span>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="wb-breadcrumb-link"
                    onClick={() =>
                      onBackToWorkshopDetail?.(workshop?.slug || workshopSlugOrId)
                    }
                  >
                    Chi tiết workshop
                  </button>
                  <span className="wb-breadcrumb-sep">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </span>
                  <span className="wb-breadcrumb-current">Đặt trải nghiệm</span>
                </>
              )}
            </nav>

            {bookingStep === 3 && !confirmedBooking ? (
              <button
                type="button"
                className="wb-back-link"
                disabled={Boolean(pendingBooking)}
                onClick={() => {
                  if (pendingBooking) {
                    showToast('Lượt đặt chỗ đã được khởi tạo và giữ chỗ. Vui lòng hoàn tất thanh toán hoặc quản lý trong Hồ sơ → Workshop.');
                    return;
                  }
                  setBookingStep(2);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Quay lại xác nhận</span>
              </button>
            ) : bookingStep === 2 && !confirmedBooking ? (
              <button
                type="button"
                className="wb-back-link"
                onClick={() => handleBackToEdit()}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Quay lại chỉnh sửa thông tin</span>
              </button>
            ) : (
              <button
                type="button"
                className="wb-back-link"
                onClick={() =>
                  onBackToWorkshopDetail?.(workshop?.slug || workshopSlugOrId)
                }
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Quay lại chi tiết workshop</span>
              </button>
            )}
          </div>
        </div>
        )}

        {/* Loading State */}
        {isLoading ? (
          <div className="wb-container" style={{ paddingTop: 32 }}>
            <div className="wb-skeleton" style={{ height: 96, marginBottom: 24 }} />
            <div className="wb-grid">
              <div className="wb-left-col">
                <div className="wb-skeleton" style={{ height: 180 }} />
                <div className="wb-skeleton" style={{ height: 290 }} />
                <div className="wb-skeleton" style={{ height: 220 }} />
              </div>
              <div className="wb-skeleton" style={{ height: 560 }} />
            </div>
          </div>
        ) : loadError || !workshop ? (
          <div className="wb-container" style={{ paddingTop: 56, textAlign: 'center' }}>
            <h2 style={{ color: '#002720', marginBottom: 10 }}>
              Không tìm thấy thông tin đặt workshop
            </h2>
            <p style={{ color: '#414846', marginBottom: 22 }}>
              {loadError || 'Workshop bạn chọn hiện không khả dụng hoặc đã ngừng nhận lịch.'}
            </p>
            <button type="button" className="wb-btn-solid" onClick={onNavigateToWorkshops}>
              Quay lại danh sách Workshop
            </button>
          </div>
        ) : confirmedBooking ? (
          /* ================================================================
             UNIFIED PAYMENT RESULT SCREEN (Step 4 — Thanh toán thành công)
             ================================================================ */
          <PaymentResultView
            status="SUCCESS"
            payment={confirmedPayment}
            booking={confirmedBooking}
            onBackToHome={onBackToHome}
            onBackToPayment={() => {
              setConfirmedBooking(null);
              setConfirmedPayment(null);
              setBookingStep(3);
            }}
            onViewBookingDetail={
              confirmedBooking?.booking_id && onViewBookingDetail
                ? () => onViewBookingDetail(confirmedBooking.booking_id)
                : onNavigateToProfile
            }
            onContinueExplore={() => onNavigateToExplore?.('explore')}
          />
        ) : (
          /* ================================================================
             MAIN BOOKING WORKFLOW
             ================================================================ */
          <>
            {/* 2. Page Header & 3-Step Indicator */}
            <section className="wb-header-section">
              <div className="wb-container">
                <div className="wb-header-row">
                  <div className="wb-header-copy">
                    <span className="wb-eyebrow-pill">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                        <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                      </svg>
                      {bookingStep === 3
                        ? 'THANH TOÁN AN TOÀN & BẢO MẬT'
                        : 'GIỮ CHỖ TRỰC TIẾP VỚI NGHỆ NHÂN'}
                    </span>
                    <h1 className="wb-title">
                      {bookingStep === 3 ? 'Thanh toán' : 'Đặt trải nghiệm'}
                    </h1>
                    <p className="wb-subtitle">
                      {bookingStep === 3
                        ? 'Vui lòng kiểm tra thông tin và lựa chọn phương thức thanh toán để hoàn tất giao dịch.'
                        : `Hoàn tất thông tin để giữ chỗ workshop di sản của bạn cùng nghệ nhân ${villageShortName}.`}
                    </p>
                  </div>

                  {/* 3-Step Booking Flow Indicator (Thông tin -> Xác nhận -> Thanh toán) */}
                  <div className="wb-stepper" role="list" aria-label="Tiến trình đặt trải nghiệm">
                    {bookingStep >= 2 ? (
                      <button
                        type="button"
                        className={`wb-step-pill done ${pendingBooking ? '' : 'clickable'}`}
                        role="listitem"
                        disabled={Boolean(pendingBooking)}
                        onClick={() => handleBackToEdit()}
                      >
                        <span className="wb-step-dot">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                        <span className="wb-step-label">Thông tin</span>
                      </button>
                    ) : (
                      <div className="wb-step-pill active" role="listitem" aria-current="step">
                        <span className="wb-step-dot">1</span>
                        <span className="wb-step-label">Thông tin</span>
                      </div>
                    )}

                    <span
                      className={`wb-step-line ${bookingStep >= 2 ? 'filled' : ''}`}
                      aria-hidden="true"
                    />

                    {bookingStep === 3 ? (
                      <button
                        type="button"
                        className={`wb-step-pill done ${pendingBooking ? '' : 'clickable'}`}
                        role="listitem"
                        disabled={Boolean(pendingBooking)}
                        onClick={() => {
                          if (pendingBooking) {
                            showToast('Lượt đặt chỗ đã được giữ. Vui lòng tiếp tục thanh toán hoặc hủy trong Hồ sơ.');
                            return;
                          }
                          setBookingStep(2);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                      >
                        <span className="wb-step-dot">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                        <span className="wb-step-label">Xác nhận</span>
                      </button>
                    ) : (
                      <div
                        className={`wb-step-pill ${bookingStep === 2 ? 'active' : ''}`}
                        role="listitem"
                        aria-current={bookingStep === 2 ? 'step' : undefined}
                      >
                        <span className="wb-step-dot">2</span>
                        <span className="wb-step-label">Xác nhận</span>
                      </div>
                    )}

                    <span
                      className={`wb-step-line ${bookingStep >= 3 ? 'filled' : ''}`}
                      aria-hidden="true"
                    />

                    <div
                      className={`wb-step-pill ${bookingStep === 3 ? 'active' : ''}`}
                      role="listitem"
                      aria-current={bookingStep === 3 ? 'step' : undefined}
                    >
                      <span className="wb-step-dot">3</span>
                      <span className="wb-step-label">Thanh toán</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Main 2-Column Content (Step 1: Thông tin | Step 2: Xác nhận | Step 3: Thanh toán) */}
            {bookingStep === 3 ? (
              <WorkshopBookingPaymentStep
                workshop={workshop}
                selectedDateKey={selectedDateKey}
                selectedSession={selectedSession}
                participantCount={participantCount}
                unitPrice={unitPrice}
                totalAmount={totalAmount}
                artisanDisplayName={artisanDisplayName}
                paymentMethod={paymentMethod}
                isLoggedIn={isLoggedIn}
                hasAuthToken={Boolean(getAccessToken())}
                isProcessingPayment={isSubmitting}
                onSelectPaymentMethod={setPaymentMethod}
                onBackToConfirm={() => {
                  if (pendingBooking) {
                    showToast('Lượt đặt chỗ đã được khởi tạo. Đang chuyển về Hồ sơ → Workshop để bạn quản lý.');
                    onNavigateToProfile?.();
                    return;
                  }
                  setBookingStep(2);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onNavigateToLogin={onNavigateToLogin}
                onPayNow={handleCompletePayment}
              />
            ) : bookingStep === 2 ? (
              <WorkshopBookingConfirmStep
                workshop={workshop}
                selectedDateKey={selectedDateKey}
                selectedSession={selectedSession}
                participantCount={participantCount}
                unitPrice={unitPrice}
                totalAmount={totalAmount}
                contactName={contactName}
                contactPhone={contactPhone}
                contactEmail={contactEmail}
                specialRequest={specialRequest}
                artisanDisplayName={artisanDisplayName}
                villageShortName={villageShortName}
                includedPerks={includedPerks}
                isLoggedIn={isLoggedIn}
                hasAuthToken={Boolean(getAccessToken())}
                confirmAgreed={confirmAgreed}
                confirmError={confirmError}
                isSubmitting={isSubmitting}
                onChangeConfirmAgreed={(checked) => {
                  setConfirmAgreed(checked);
                  if (checked) setConfirmError('');
                }}
                onEditStep={handleBackToEdit}
                onOpenPolicy={() => setPolicyModalOpen(true)}
                onNavigateToLogin={onNavigateToLogin}
                onSubmitBooking={handleProceedToPayment}
              />
            ) : (
              <section className="wb-container">
              <div className="wb-grid">
                {/* LEFT COLUMN */}
                <div className="wb-left-col">
                  {/* Card 0: Selected Workshop Summary */}
                  <div className="wb-card wb-ws-summary">
                    <div className="wb-ws-thumb-wrap">
                      <img
                        src={workshop.cover_image_url || FALLBACK_IMG}
                        alt={workshop.workshop_name}
                        className="wb-ws-thumb"
                      />
                      <span className="wb-ws-code-badge">
                        Mã: {detail?.workshop_code || `WS-${workshop.workshop_id}`}
                      </span>
                    </div>

                    <div className="wb-ws-info">
                      <div>
                        <div className="wb-ws-badges">
                          <span className="wb-mint-badge">
                            {detail?.experience_badge
                              ? detail.experience_badge
                                .toLowerCase()
                                .replace(/^./, (c) => c.toUpperCase())
                              : 'Trải nghiệm thủ công di sản'}
                          </span>
                          {detail?.artisan_lineage && (
                            <span className="wb-lineage-text">• {detail.artisan_lineage}</span>
                          )}
                        </div>

                        <h2 className="wb-ws-name" style={{ marginTop: 6 }}>
                          {workshop.workshop_name}
                        </h2>

                        <div className="wb-ws-meta-grid" style={{ marginTop: 8 }}>
                          <span className="wb-ws-meta-item">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            <span>{workshop.location_address}</span>
                          </span>
                          <span className="wb-ws-meta-item">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            <span>
                              {formatDurationHours(workshop.duration_minutes)} thực hành chuyên sâu
                            </span>
                          </span>
                          <span className="wb-ws-meta-item">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                              <circle cx="12" cy="7" r="4" />
                            </svg>
                            <span>{artisanDisplayName}</span>
                          </span>
                        </div>
                      </div>

                      <div className="wb-ws-foot">
                        <span className="wb-ws-takeaway">
                          {detail?.takeaway_summary
                            ? `Bao gồm thành phẩm — ${detail.takeaway_summary}`
                            : 'Bao gồm toàn bộ nguyên liệu & thành phẩm mang về'}
                        </span>
                        <button
                          type="button"
                          className="wb-change-ws-btn"
                          onClick={onNavigateToWorkshops}
                        >
                          Thay đổi workshop
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Card 1: Step 1 — Date & Shift Selection */}
                  <section className="wb-card" ref={step1Ref} style={{ scrollMarginTop: 96 }}>
                    <div className="wb-card-header">
                      <div className="wb-card-header-left">
                        <span className="wb-step-badge">1</span>
                        <h3 className="wb-card-title">Chọn ngày &amp; khung giờ trải nghiệm</h3>
                      </div>
                      <span className="wb-month-badge">{formatMonthYearVN(selectedDateKey)}</span>
                    </div>

                    <span className="wb-sub-label">Ngày tổ chức có sẵn</span>
                    {dateGroups.length === 0 ? (
                      <div className="wb-callout-muted" style={{ marginBottom: 16 }}>
                        Hiện chưa có lịch mở sẵn cho workshop này. Vui lòng liên hệ hotline 1900 6868.
                      </div>
                    ) : (
                      <div className="wb-dates-grid">
                        {dateGroups.map((g) => {
                          const isActive = g.dateKey === selectedDateKey;
                          const isLow = !g.isAllFull && g.minShiftRemaining <= 2;
                          return (
                            <button
                              key={g.dateKey}
                              type="button"
                              disabled={g.isAllFull}
                              className={`wb-date-tile ${isActive ? 'active' : ''} ${g.isAllFull ? 'full' : ''
                                }`}
                              onClick={() => handleSelectDate(g.dateKey)}
                            >
                              <span className="wb-date-weekday">{g.weekday}</span>
                              <span className="wb-date-num">{g.day}</span>
                              <span className={`wb-date-status ${isLow ? 'low' : ''}`}>
                                {g.isAllFull
                                  ? 'Đã kín'
                                  : isActive
                                    ? 'Còn chỗ'
                                    : `Còn ${g.minShiftRemaining} chỗ`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <span className="wb-sub-label">Khung giờ trải nghiệm</span>
                    <div className="wb-shifts-grid">
                      {shiftsForSelectedDate.map((ses) => {
                        const isNotEnoughMin =
                          ses.status === 'OPEN' &&
                          ses.remaining_seats > 0 &&
                          ses.remaining_seats < minParticipants;
                        const isFull =
                          ses.status !== 'OPEN' || ses.remaining_seats < minParticipants;
                        const isActive = ses.session_id === selectedSessionId && !isFull;
                        const isLow = !isFull && ses.remaining_seats <= 3;
                        return (
                          <button
                            key={ses.session_id}
                            type="button"
                            disabled={isFull}
                            className={`wb-shift-card ${isActive ? 'active' : ''} ${isFull ? 'full' : ''
                              }`}
                            onClick={() => handleSelectShift(ses)}
                          >
                            <div className="wb-shift-top">
                              <span className="wb-shift-radio-wrap">
                                <span className="wb-radio">
                                  <span className="wb-radio-dot" />
                                </span>
                                <span className="wb-shift-title">{inferShiftLabel(ses)}</span>
                              </span>

                              <span
                                className={`wb-seat-pill ${isFull ? 'full' : isLow ? 'low' : ''
                                  }`}
                              >
                                {isNotEnoughMin
                                  ? `Chỉ còn ${ses.remaining_seats}/${minParticipants} chỗ`
                                  : isFull
                                    ? 'Đã kín chỗ'
                                    : `Còn ${ses.remaining_seats} chỗ`}
                              </span>
                            </div>

                            <div>
                              <div className="wb-shift-time">
                                {formatTimeRange(ses.start_at, ses.end_at)}
                              </div>
                              <div className="wb-shift-focus">
                                {ses.session_focus || 'Thực hành trực tiếp cùng nghệ nhân'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {formErrors.session && (
                      <div className="wb-field-error" style={{ marginTop: 10 }}>
                        {formErrors.session}
                      </div>
                    )}
                  </section>

                  {/* Card 2: Step 2 — Participant Count */}
                  <section className="wb-card" ref={step2Ref} style={{ scrollMarginTop: 96 }}>
                    <div className="wb-card-header">
                      <div className="wb-card-header-left">
                        <span className="wb-step-badge">2</span>
                        <h3 className="wb-card-title">Số lượng người tham gia</h3>
                      </div>
                    </div>

                    <div className="wb-qty-box">
                      <div className="wb-qty-info">
                        <div className="wb-qty-title-row">
                          <span className="wb-qty-heading">
                            {detail?.participant_eligibility || 'Người lớn & Trẻ em từ 6 tuổi'}
                          </span>
                          <span className="wb-station-badge">
                            {detail?.station_badge || '1 bộ dụng cụ / người'}
                          </span>
                        </div>

                        <div className="wb-qty-price-row">
                          <span className="wb-qty-price">{formatVND(unitPrice)}</span>
                          <span className="wb-qty-unit">/ học viên trọn gói</span>
                        </div>

                        <p className="wb-qty-desc">
                          {detail?.included_summary ||
                            'Bao gồm toàn bộ nguyên vật liệu truyền thống, hướng dẫn kèm cặp trực tiếp từ nghệ nhân và thành phẩm mang về.'}
                        </p>
                      </div>

                      <div className="wb-stepper-control">
                        <button
                          type="button"
                          className="wb-stepper-btn minus"
                          disabled={participantCount <= minParticipants}
                          onClick={() =>
                            setParticipantCount((c) => Math.max(minParticipants, c - 1))
                          }
                          aria-label="Giảm số lượng học viên"
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                        </button>

                        <span className="wb-stepper-count">{participantCount}</span>

                        <button
                          type="button"
                          className="wb-stepper-btn plus"
                          disabled={participantCount >= maxSelectableSeats}
                          onClick={() =>
                            setParticipantCount((c) => Math.min(maxSelectableSeats, c + 1))
                          }
                          aria-label="Tăng số lượng học viên"
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <div className="wb-callout-muted">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="16" x2="12" y2="12" />
                        <line x1="12" y1="8" x2="12.01" y2="8" />
                      </svg>
                      <span>
                        Khóa học giới hạn tối đa{' '}
                        <strong>{selectedSession?.capacity || workshop.max_capacity || 8} học viên / ca</strong>{' '}
                        để bảo đảm <strong>{artisanDisplayName}</strong> kèm cặp uốn nắn kỹ thuật
                        trực tiếp từng người.
                      </span>
                    </div>
                  </section>

                  {/* Card 3: Step 3 — Contact Information */}
                  <section className="wb-card" ref={step3Ref} style={{ scrollMarginTop: 96 }}>
                    <div className="wb-card-header">
                      <div className="wb-card-header-left">
                        <span className="wb-step-badge">3</span>
                        <h3 className="wb-card-title">Thông tin liên hệ nhận vé &amp; xác nhận</h3>
                      </div>
                    </div>

                    <div className="wb-form-grid">
                      {/* Full Name */}
                      <div className="wb-field">
                        <label htmlFor="wb-contact-name" className="wb-field-label">
                          Họ và tên người đại diện <span className="wb-required">*</span>
                        </label>
                        <div className="wb-input-wrap">
                          <input
                            id="wb-contact-name"
                            type="text"
                            className={`wb-input ${formErrors.contactName ? 'error' : ''}`}
                            placeholder="Nguyễn Hoàng Minh"
                            value={contactName}
                            onChange={(e) => {
                              setContactName(e.target.value);
                              if (formErrors.contactName) {
                                setFormErrors((prev) => ({ ...prev, contactName: '' }));
                              }
                            }}
                          />
                          <span className="wb-input-icon">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                              <circle cx="12" cy="7" r="4" />
                            </svg>
                          </span>
                        </div>
                        {formErrors.contactName && (
                          <span className="wb-field-error">{formErrors.contactName}</span>
                        )}
                      </div>

                      {/* Phone */}
                      <div className="wb-field">
                        <label htmlFor="wb-contact-phone" className="wb-field-label">
                          Số điện thoại liên lạc <span className="wb-required">*</span>
                        </label>
                        <div className="wb-input-wrap">
                          <input
                            id="wb-contact-phone"
                            type="tel"
                            className={`wb-input ${formErrors.contactPhone ? 'error' : ''}`}
                            placeholder="0912 345 678"
                            value={contactPhone}
                            onChange={(e) => {
                              setContactPhone(e.target.value);
                              if (formErrors.contactPhone) {
                                setFormErrors((prev) => ({ ...prev, contactPhone: '' }));
                              }
                            }}
                          />
                          <span className="wb-input-icon">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                            </svg>
                          </span>
                        </div>
                        {formErrors.contactPhone && (
                          <span className="wb-field-error">{formErrors.contactPhone}</span>
                        )}
                      </div>

                      {/* Email */}
                      <div className="wb-field full">
                        <label htmlFor="wb-contact-email" className="wb-field-label">
                          Email nhận vé điện tử <span className="wb-required">*</span>
                        </label>
                        <div className="wb-input-wrap">
                          <input
                            id="wb-contact-email"
                            type="email"
                            className={`wb-input ${formErrors.contactEmail ? 'error' : ''}`}
                            placeholder="hoangminh.nguyen@email.com"
                            value={contactEmail}
                            onChange={(e) => {
                              setContactEmail(e.target.value);
                              if (formErrors.contactEmail) {
                                setFormErrors((prev) => ({ ...prev, contactEmail: '' }));
                              }
                            }}
                          />
                          <span className="wb-input-icon">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                              <polyline points="22,6 12,13 2,6" />
                            </svg>
                          </span>
                        </div>
                        <span className="wb-field-hint">
                          Vé trải nghiệm kèm sơ đồ chỉ đường vào xưởng sẽ được gửi qua email này.
                        </span>
                        {formErrors.contactEmail && (
                          <span className="wb-field-error">{formErrors.contactEmail}</span>
                        )}
                      </div>

                      {/* Special Request */}
                      <div className="wb-field full">
                        <label htmlFor="wb-special-request" className="wb-field-label">
                          Ghi chú cho nghệ nhân hoặc yêu cầu đặc biệt (không bắt buộc)
                        </label>
                        <textarea
                          id="wb-special-request"
                          className="wb-textarea"
                          placeholder="Ví dụ: Chúng tôi đi nhóm gia đình có trẻ nhỏ, muốn trải nghiệm tạo dáng bình hoa để bàn làm việc..."
                          value={specialRequest}
                          onChange={(e) => setSpecialRequest(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="wb-terms-block">
                      <label className="wb-checkbox-label">
                        <input
                          type="checkbox"
                          className="wb-checkbox-input"
                          checked={agreedTerms}
                          onChange={(e) => {
                            setAgreedTerms(e.target.checked);
                            if (formErrors.terms) {
                              setFormErrors((prev) => ({ ...prev, terms: '' }));
                            }
                          }}
                        />
                        <span>
                          Tôi đã đọc và đồng ý với{' '}
                          <button
                            type="button"
                            className="wb-policy-link"
                            onClick={() => setPolicyModalOpen(true)}
                          >
                            Điều khoản dịch vụ
                          </button>{' '}
                          và{' '}
                          <button
                            type="button"
                            className="wb-policy-link"
                            onClick={() => setPolicyModalOpen(true)}
                          >
                            Chính sách hoàn hủy &amp; hoàn tiền
                          </button>{' '}
                          của LocalCraft.
                        </span>
                      </label>
                      {formErrors.terms && (
                        <span className="wb-field-error">{formErrors.terms}</span>
                      )}

                      <div className="wb-policy-box">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                          <polyline points="9 12 11 14 15 10" />
                        </svg>
                        <span>
                          <strong>Chính sách linh hoạt:</strong>{' '}
                          {detail?.booking_policy_note ||
                            'Miễn phí dời lịch hoặc hủy chỗ trước 24 giờ. Hỗ trợ đóng gói an toàn và hướng dẫn tận tâm trực tiếp tại xưởng làng nghề.'}
                        </span>
                      </div>
                    </div>
                  </section>
                </div>

                {/* RIGHT COLUMN — STICKY SUMMARY CARD */}
                <aside className="wb-summary-card">
                  <div className="wb-summary-head">
                    <h3 className="wb-summary-title">Tóm tắt đặt chỗ</h3>
                    <span className="wb-mint-badge">Xác thực làng nghề</span>
                  </div>

                  {/* Mini Workshop Preview */}
                  <div className="wb-summary-mini">
                    <img
                      src={workshop.cover_image_url || FALLBACK_IMG}
                      alt={workshop.workshop_name}
                      className="wb-summary-mini-img"
                    />
                    <div className="wb-summary-mini-info">
                      <span className="wb-summary-mini-name">{workshop.workshop_name}</span>
                      <span className="wb-summary-mini-artisan">{artisanDisplayName}</span>
                      <span className="wb-summary-mini-rating">
                        ★ {ratingScore} ({reviewCount} đánh giá)
                      </span>
                    </div>
                  </div>

                  {/* White Schedule Recap Card */}
                  <div className="wb-recap-box">
                    <div className="wb-recap-row">
                      <span className="wb-recap-label">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                        <span>Ngày học:</span>
                      </span>
                      <span className="wb-recap-val">{formatFullDateVN(selectedDateKey)}</span>
                    </div>

                    <div className="wb-recap-row">
                      <span className="wb-recap-label">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span>Khung giờ:</span>
                      </span>
                      <span className="wb-recap-val">
                        {selectedSession
                          ? `${formatTimeRange(selectedSession.start_at, selectedSession.end_at)} (${inferShiftLabel(selectedSession)})`
                          : 'Chưa chọn ca'}
                      </span>
                    </div>

                    <div className="wb-recap-row">
                      <span className="wb-recap-label">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                        </svg>
                        <span>Số lượng:</span>
                      </span>
                      <span className="wb-recap-val">{participantCount} người tham gia</span>
                    </div>

                    <div className="wb-recap-row">
                      <span className="wb-recap-label">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        <span>Địa điểm:</span>
                      </span>
                      <span className="wb-recap-val">{workshop.location_address}</span>
                    </div>
                  </div>

                  {/* Fee Breakdown */}
                  <div className="wb-price-list">
                    <div className="wb-price-row tuition">
                      <span>
                        Học phí ({formatVND(unitPrice)} × {participantCount})
                      </span>
                      <span className="wb-price-row-val">{formatVND(totalAmount)}</span>
                    </div>

                    {includedPerks.map((perk, idx) => (
                      <div key={idx} className="wb-price-row">
                        <span>{perk.label}</span>
                        <span className="wb-price-row-perk">{perk.badge}</span>
                      </div>
                    ))}

                    <div className="wb-price-divider" />

                    <div className="wb-total-row">
                      <div>
                        <div className="wb-total-label">Tổng thanh toán</div>
                        <div className="wb-total-sub">Đã bao gồm thuế &amp; dụng cụ</div>
                      </div>
                      <div className="wb-total-amount">{formatVND(totalAmount)}</div>
                    </div>
                  </div>

                  {!isLoggedIn && !getAccessToken() && (
                    <div className="wb-auth-notice">
                      <span>Đăng nhập để lưu vé điện tử &amp; theo dõi lịch hẹn.</span>
                      <button type="button" onClick={onNavigateToLogin}>
                        Đăng nhập
                      </button>
                    </div>
                  )}

                  {/* Step 1 CTA -> Proceed to Step 2 Confirmation */}
                  <button
                    type="button"
                    className="wb-submit-btn"
                    disabled={!isSessionReady}
                    onClick={handleProceedToConfirm}
                  >
                    <span>Tiếp tục xác nhận</span>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>

                  {/* Trust Badges */}
                  <div className="wb-trust-list">
                    <div className="wb-trust-line">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <polyline points="9 12 11 14 15 10" />
                      </svg>
                      <span>Bảo chứng uy tín Hiệp hội Làng nghề Việt Nam</span>
                    </div>
                    <div className="wb-trust-line">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                        <polyline points="22,6 12,13 2,6" />
                      </svg>
                      <span>Làng nghề xác nhận nhanh qua Email &amp; tài khoản</span>
                    </div>
                    <div className="wb-trust-line">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                      <span>
                        Hotline hỗ trợ làng nghề 24/7: <strong>1900 6868</strong>
                      </span>
                    </div>
                  </div>
                </aside>
              </div>
            </section>
            )}
          </>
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

      {/* Terms & Cancellation Policy Modal */}
      <Modal
        isOpen={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title="Điều khoản & Chính sách hoàn hủy LocalCraft"
        maxWidth="560px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14, lineHeight: 1.6, color: '#414846' }}>
          <div>
            <strong style={{ color: '#002720' }}>1. Chính sách hủy &amp; hoàn tiền theo Workshop</strong>
            <p style={{ margin: '4px 0 0' }}>
              {workshop?.refund_policy?.summary ||
                'Hủy trước 24 giờ so với giờ học: hoàn 100% · Hủy trong vòng dưới 24 giờ trước giờ học: hoàn 50% (hỗ trợ chi phí chuẩn bị nguyên liệu cho nghệ nhân).'}
            </p>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#5D6663' }}>
              Khi hủy lượt đặt đã thanh toán, vui lòng nhập lý do và thông tin tài khoản ngân hàng nhận tiền để Quản trị viên xác minh và hoàn tiền.
            </p>
          </div>
          <div>
            <strong style={{ color: '#002720' }}>2. Cam kết trải nghiệm cùng nghệ nhân bản địa</strong>
            <p style={{ margin: '4px 0 0' }}>
              Mỗi ca học giới hạn sĩ số tối đa để nghệ nhân trực tiếp hướng dẫn. Toàn bộ nguyên vật liệu,
              dụng cụ thực hành và trà đón tiếp đều đã nằm trong học phí niêm yết.
            </p>
          </div>
          <div>
            <strong style={{ color: '#002720' }}>3. Thành phẩm &amp; vận chuyển</strong>
            <p style={{ margin: '4px 0 0' }}>
              {detail?.booking_policy_note ||
                'Thành phẩm hoàn thiện ngay trong buổi sẽ được đóng hộp mang về. Với tác phẩm cần nung lò, xưởng sẽ đóng gói chống sốc và gửi tận nơi sau 3–5 ngày.'}
            </p>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <button
              type="button"
              className="wb-btn-solid"
              onClick={() => setPolicyModalOpen(false)}
            >
              Đã hiểu
            </button>
          </div>
        </div>
      </Modal>

      {/* Toast Notification */}
      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: 26,
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#002720',
            color: '#fcf9f3',
            padding: '12px 22px',
            borderRadius: 9999,
            fontSize: 14,
            fontWeight: 600,
            boxShadow: '0 10px 28px rgba(0, 39, 32, 0.28)',
            zIndex: 1200,
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};

export default WorkshopBookingPage;
