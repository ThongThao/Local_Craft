import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import Modal from '@/components/ui/Modal';
import ReviewModal, { ReviewModalSubmitPayload } from '@/components/ui/ReviewModal';
import {
  EMPTY_REFUND_FORM,
  RefundFormState,
  RefundRequestFormFields,
  RefundStatusBanner,
  validateRefundForm,
} from '@/components/ui/RefundRequestFormFields';
import {
  CancelWithRefundPayload,
  OrderDto,
  OrderItemDto,
  ordersApi,
  paymentsApi,
} from '@/services/api';
import { formatVND } from '@/features/workshops/bookingUtils';
import { ExploreSectionTarget } from '@/features/explore';

export interface OrderDetailPageProps {
  orderId: number;
  onBackToHome?: () => void;
  onBackToHistory?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToExplore?: (section?: ExploreSectionTarget) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onNavigateToLogin?: () => void;
  onLogout?: () => void;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    avatarUrl?: string;
    roles?: string[];
  } | null;
}

const FALLBACK_PRODUCT_IMG =
  'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=600&q=80';

const formatDateTimeShort = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mm}, ${dd}/${mo}/${d.getFullYear()}`;
};

const getHoldRemaining = (expiresAt?: string | null): { text: string; expired: boolean } | null => {
  if (!expiresAt) return null;
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return null;
  if (diffMs <= 0) return { text: 'Đã hết hạn thanh toán', expired: true };
  const mins = Math.ceil(diffMs / 60000);
  return { text: `Còn ${mins} phút để hoàn tất thanh toán VNPay`, expired: false };
};

export const OrderDetailPage: React.FC<OrderDetailPageProps> = ({
  orderId,
  onBackToHome,
  onBackToHistory,
  onNavigateToProfile,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onSelectVillage,
  onSelectProduct,
  onNavigateToLogin,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [order, setOrder] = useState<OrderDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Action loading states
  const [isPaying, setIsPaying] = useState<boolean>(false);
  const [isConfirmingReceived, setIsConfirmingReceived] = useState<boolean>(false);

  // Cancel / Refund modal state
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [cancelRefundForm, setCancelRefundForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);

  // Separate Refund Request / Bank Update modal
  const [showRefundModal, setShowRefundModal] = useState<boolean>(false);
  const [refundRequestForm, setRefundRequestForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState<boolean>(false);

  // Review product modal
  const [showReviewModal, setShowReviewModal] = useState<boolean>(false);
  const [selectedReviewProductId, setSelectedReviewProductId] = useState<number>(0);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const fetchOrder = useCallback(async () => {
    if (!orderId || orderId <= 0) {
      setLoadError('Mã đơn hàng không hợp lệ.');
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await ordersApi.getOrderDetail(orderId);
      if (res.success && res.data) {
        setOrder(res.data);
      } else {
        setLoadError(res.message || 'Không thể tải chi tiết đơn hàng.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Không tìm thấy đơn hàng hoặc bạn không có quyền truy cập.');
    } finally {
      setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    fetchOrder();
  }, [fetchOrder]);

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.('explore');
  };

  const handleFooterSection = (section: FooterSectionKey) => {
    if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.(section);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Đã sao chép ${label}: ${text}`);
    } catch {
      showToast(`${label}: ${text}`);
    }
  };

  const rawStatus = (order?.status || '').toUpperCase();
  const rawPayStatus = (order?.payment_status || '').toUpperCase();
  const rawPayMethod = (order?.payment_method || 'VNPAY').toUpperCase();
  const rawRefundStatus = (order?.refund?.status || '').toUpperCase();

  const isUnpaidOnline =
    rawStatus === 'PENDING' && rawPayMethod !== 'COD' && rawPayStatus !== 'PAID';
  const holdInfo = isUnpaidOnline ? getHoldRemaining(order?.expires_at) : null;
  const canCancel = rawStatus === 'PENDING' || rawStatus === 'CONFIRMED';

  const statusMeta = useMemo(() => {
    if (isUnpaidOnline) {
      return { label: 'Chờ thanh toán', cls: 'unpaid' };
    }
    switch (rawStatus) {
      case 'PENDING':
        return { label: 'Chờ xác nhận', cls: 'pending_confirm' };
      case 'CONFIRMED':
        return { label: 'Đã xác nhận & Đang chuẩn bị', cls: 'confirmed' };
      case 'CANCEL_REQUESTED':
        return { label: 'Chờ xác nhận hủy', cls: 'unpaid' };
      case 'SHIPPED':
        return { label: 'Đang giao hàng', cls: 'confirmed' };
      case 'COMPLETED':
        return { label: 'Hoàn tất', cls: 'completed' };
      case 'CANCELLED':
        return { label: 'Đã hủy', cls: 'cancelled' };
      default:
        return { label: rawStatus || 'Đang xử lý', cls: 'pending_confirm' };
    }
  }, [rawStatus, isUnpaidOnline]);

  const paymentMeta = useMemo(() => {
    if (rawPayStatus === 'PARTIALLY_REFUNDED') {
      return { label: '✓ Hoàn tiền một phần', cls: 'paid' };
    }
    if (rawPayStatus === 'REFUNDED' || rawRefundStatus === 'COMPLETED') {
      return { label: '✓ Đã hoàn tiền', cls: 'paid' };
    }
    if (rawRefundStatus === 'REJECTED' && rawStatus === 'CANCELLED') {
      return { label: 'Hoàn tiền bị từ chối', cls: 'cancelled' };
    }
    if (rawRefundStatus === 'PROCESSING') {
      return { label: 'Đang chuyển khoản hoàn', cls: 'unpaid' };
    }
    if (rawRefundStatus === 'REQUESTED') {
      return { label: 'Chờ duyệt hoàn tiền', cls: 'unpaid' };
    }
    if (rawPayStatus === 'PAID') {
      return {
        label: rawPayMethod === 'VNPAY' ? 'Đã thanh toán (VNPay)' : 'Đã thanh toán',
        cls: 'paid',
      };
    }
    if (rawPayMethod === 'COD') {
      return { label: 'Thanh toán khi nhận hàng (COD)', cls: 'unpaid' };
    }
    return { label: 'Chưa thanh toán', cls: 'unpaid' };
  }, [rawPayStatus, rawPayMethod, rawRefundStatus]);

  const reviewableItems = useMemo(() => {
    if (!order || rawStatus !== 'COMPLETED') return [];
    const seen = new Set<number>();
    const list: OrderItemDto[] = [];
    for (const item of order.items || []) {
      const pid = item.product_id || 0;
      if (pid > 0 && !seen.has(pid) && !item.is_reviewed) {
        seen.add(pid);
        list.push(item);
      }
    }
    return list;
  }, [order, rawStatus]);

  const renderStepIcon = (iconKey: string) => {
    switch (iconKey) {
      case 'placed':
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
          </svg>
        );
      case 'payment':
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <line x1="2" y1="10" x2="22" y2="10" />
          </svg>
        );
      case 'confirmed':
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
            <line x1="12" y1="22.08" x2="12" y2="12" />
          </svg>
        );
      case 'shipped':
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1" y="3" width="15" height="13" />
            <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
            <circle cx="5.5" cy="18.5" r="2.5" />
            <circle cx="18.5" cy="18.5" r="2.5" />
          </svg>
        );
      case 'completed':
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
        );
      case 'cancelled':
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
          </svg>
        );
      case 'refund':
      default:
        return (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
          </svg>
        );
    }
  };

  const statusStepperSteps = useMemo(() => {
    if (!order) return [];
    const wasPaid =
      rawPayStatus === 'PAID' ||
      rawPayStatus === 'REFUNDED' ||
      rawPayStatus === 'PARTIALLY_REFUNDED';
    const isCancelled = rawStatus === 'CANCELLED';
    const isCancelRequested = rawStatus === 'CANCEL_REQUESTED';
    const isConfirmedPlus =
      rawStatus === 'CONFIRMED' ||
      rawStatus === 'CANCEL_REQUESTED' ||
      rawStatus === 'SHIPPED' ||
      rawStatus === 'COMPLETED';
    const isShippedPlus = rawStatus === 'SHIPPED' || rawStatus === 'COMPLETED';
    const isCompleted = rawStatus === 'COMPLETED';

    const items: Array<{
      key: string;
      label: string;
      sub: string;
      tone: 'done' | 'active' | 'upcoming' | 'cancelled';
    }> = [
      {
        key: 'placed',
        label: 'Đã đặt hàng',
        sub: formatDateTimeShort(order.placed_at || order.created_at),
        tone: 'done',
      },
    ];

    if (rawPayMethod !== 'COD') {
      items.push({
        key: 'payment',
        label: wasPaid ? 'Đã thanh toán' : 'Chờ thanh toán',
        sub: wasPaid ? 'VNPay' : isCancelled ? 'Chưa TT' : 'Thanh toán VNPay',
        tone: wasPaid ? 'done' : isCancelled ? 'cancelled' : 'active',
      });
    }

    if (isCancelRequested) {
      items.push(
        {
          key: 'confirmed',
          label: 'Đã xác nhận',
          sub: 'Xưởng đã nhận đơn',
          tone: 'done',
        },
        {
          key: 'cancelled',
          label: 'Chờ duyệt hủy',
          sub: formatDateTimeShort(order.refund?.requested_at || order.updated_at),
          tone: 'active',
        }
      );
      if (wasPaid) {
        items.push({
          key: 'refund',
          label: 'Hoàn tiền',
          sub: 'Tạo sau khi duyệt hủy',
          tone: 'upcoming',
        });
      }
      return items;
    }

    if (isCancelled) {
      items.push({
        key: 'cancelled',
        label: 'Đơn đã hủy',
        sub: formatDateTimeShort(order.updated_at || order.created_at),
        tone: 'cancelled',
      });
      if (order.refund) {
        const rfSt = (order.refund.status || '').toUpperCase();
        items.push({
          key: 'refund',
          label:
            rfSt === 'COMPLETED'
              ? 'Đã hoàn tiền'
              : rfSt === 'PROCESSING'
                ? 'Đang chuyển khoản'
                : rfSt === 'REJECTED'
                  ? 'Từ chối hoàn tiền'
                  : 'Chờ duyệt hoàn',
          sub: formatDateTimeShort(order.refund.processed_at || order.refund.requested_at),
          tone: rfSt === 'COMPLETED' ? 'done' : rfSt === 'REJECTED' ? 'cancelled' : 'active',
        });
      }
      return items;
    }

    items.push(
      {
        key: 'confirmed',
        label: isConfirmedPlus ? 'Đang chuẩn bị' : 'Chờ xác nhận',
        sub: isConfirmedPlus ? 'Xưởng đã nhận đơn' : 'Đang chờ xưởng',
        tone: isConfirmedPlus ? 'done' : isUnpaidOnline ? 'upcoming' : 'active',
      },
      {
        key: 'shipped',
        label: 'Đang giao hàng',
        sub: order.shipped_at
          ? formatDateTimeShort(order.shipped_at)
          : isShippedPlus
            ? 'Đang vận chuyển'
            : 'Chưa giao',
        tone: isCompleted ? 'done' : rawStatus === 'SHIPPED' ? 'active' : 'upcoming',
      },
      {
        key: 'completed',
        label: 'Hoàn tất',
        sub: order.delivered_at
          ? formatDateTimeShort(order.delivered_at)
          : isCompleted
            ? 'Đã nhận hàng'
            : 'Chờ nhận hàng',
        tone: isCompleted ? 'done' : 'upcoming',
      }
    );

    return items;
  }, [order, rawStatus, rawPayStatus, rawPayMethod, isUnpaidOnline]);

  const timelineSteps = useMemo(() => {
    if (!order) return [];
    const wasPaid =
      rawPayStatus === 'PAID' ||
      rawPayStatus === 'REFUNDED' ||
      rawPayStatus === 'PARTIALLY_REFUNDED';
    const isCancelled = rawStatus === 'CANCELLED';
    const isCancelRequested = rawStatus === 'CANCEL_REQUESTED';
    const isConfirmedPlus =
      rawStatus === 'CONFIRMED' ||
      rawStatus === 'CANCEL_REQUESTED' ||
      rawStatus === 'SHIPPED' ||
      rawStatus === 'COMPLETED';
    const isShippedPlus = rawStatus === 'SHIPPED' || rawStatus === 'COMPLETED';
    const isCompleted = rawStatus === 'COMPLETED';

    const steps: Array<{
      key: string;
      title: string;
      time: string;
      desc: string;
      tone: 'done' | 'active' | 'upcoming' | 'cancelled';
    }> = [
      {
        key: 'placed',
        title: 'Đặt hàng thành công',
        time: formatDateTimeShort(order.placed_at || order.created_at),
        desc: `Đơn hàng ${order.order_code} đã được gửi trực tiếp tới ${order.village_name || 'làng nghề LocalCraft'}.`,
        tone: 'done',
      },
    ];

    if (rawPayMethod !== 'COD') {
      steps.push({
        key: 'payment',
        title: wasPaid ? 'Đã thanh toán qua VNPay' : 'Thanh toán đơn hàng qua VNPay',
        time: wasPaid
          ? formatDateTimeShort(order.placed_at || order.created_at)
          : isCancelled
            ? '—'
            : holdInfo?.text || 'Đang chờ thanh toán',
        desc: wasPaid
          ? 'Thanh toán trực tuyến đã được ghi nhận thành công.'
          : isCancelled
            ? 'Đơn hàng đã hủy hoặc hết hạn giữ đơn trước khi hoàn tất thanh toán.'
            : 'Vui lòng hoàn tất thanh toán VNPay trong thời hạn giữ đơn để làng nghề bắt đầu chuẩn bị tác phẩm.',
        tone: wasPaid ? 'done' : isCancelled ? 'cancelled' : 'active',
      });
    }

    if (isCancelRequested) {
      steps.push(
        {
          key: 'confirmed',
          title: 'Đã xác nhận & Đang chuẩn bị tại xưởng',
          time: 'Xưởng đã tiếp nhận',
          desc: `Nghệ nhân tại ${order.village_name || 'làng nghề'} đã xác nhận đơn hàng.`,
          tone: 'done',
        },
        {
          key: 'cancel_requested',
          title: 'Đang chờ làng nghề xác nhận yêu cầu hủy',
          time: formatDateTimeShort(order.refund?.requested_at || order.updated_at),
          desc:
            (order.refund?.reason ? `Lý do hủy: “${order.refund.reason}”. ` : '') +
            (wasPaid
              ? `Nếu ${order.village_name || 'làng nghề'} chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động chuyển sang chờ Quản trị viên duyệt.`
              : `Đang chờ ${order.village_name || 'làng nghề'} kiểm tra và xác nhận hủy đơn.`),
          tone: 'active',
        }
      );
      return steps;
    }

    if (isCancelled) {
      steps.push({
        key: 'cancelled',
        title: 'Đơn hàng đã hủy',
        time: formatDateTimeShort(order.updated_at || order.created_at),
        desc: wasPaid
          ? 'Đơn hàng đã được hủy và tồn kho tác phẩm đã được hoàn trả về xưởng.'
          : 'Đơn hàng đã đóng (do khách hủy hoặc hết hạn thanh toán).',
        tone: 'cancelled',
      });

      if (order.refund) {
        const rfSt = (order.refund.status || '').toUpperCase();
        const amt =
          order.refund.amount_approved && Number(order.refund.amount_approved) > 0
            ? order.refund.amount_approved
            : order.refund.amount_requested;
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
          time: formatDateTimeShort(order.refund.processed_at || order.refund.requested_at),
          desc: `Mã hoàn tiền ${order.refund.refund_code} · Số tiền: ${formatVND(amt)}.`,
          tone: rfSt === 'COMPLETED' ? 'done' : rfSt === 'REJECTED' ? 'cancelled' : 'active',
        });
      }
      return steps;
    }

    steps.push(
      {
        key: 'confirmed',
        title: isConfirmedPlus
          ? 'Đã xác nhận & Đang chuẩn bị tại xưởng'
          : 'Chờ làng nghề xác nhận đơn',
        time: isConfirmedPlus ? 'Nghệ nhân đang đóng gói' : 'Đang chờ',
        desc: isConfirmedPlus
          ? `Nghệ nhân tại ${order.village_name || 'làng nghề'} đã kiểm tra và đóng gói cẩn thận tác phẩm thủ công.`
          : 'Làng nghề sẽ sớm xác nhận và chuẩn bị đóng gói tác phẩm cho bạn.',
        tone: isConfirmedPlus ? 'done' : isUnpaidOnline ? 'upcoming' : 'active',
      },
      {
        key: 'shipped',
        title: isShippedPlus ? 'Đang giao hàng' : 'Bàn giao vận chuyển',
        time: order.shipped_at
          ? formatDateTimeShort(order.shipped_at)
          : isShippedPlus
            ? 'Đang vận chuyển'
            : 'Chưa bàn giao',
        desc: isShippedPlus
          ? `Đơn vị vận chuyển đang giao tới ${order.shipping_address}${order.tracking_code ? ` · Vận đơn: ${order.tracking_code}` : ''}.`
          : `Hình thức: ${order.shipping_method === 'EXPRESS' ? 'Giao nhanh nội thành' : 'Giao hàng tiêu chuẩn'}.`,
        tone: isCompleted ? 'done' : rawStatus === 'SHIPPED' ? 'active' : 'upcoming',
      },
      {
        key: 'completed',
        title: isCompleted ? 'Giao hàng hoàn tất' : 'Xác nhận nhận hàng',
        time: order.delivered_at
          ? formatDateTimeShort(order.delivered_at)
          : isCompleted
            ? 'Hoàn tất'
            : 'Chưa hoàn tất',
        desc: isCompleted
          ? 'Cảm ơn bạn đã ủng hộ nghệ nhân và bảo tồn nghề thủ công truyền thống LocalCraft.'
          : 'Khi nhận được tác phẩm nguyên vẹn, hãy bấm "✓ Xác nhận đã nhận hàng" để hoàn tất đơn.',
        tone: isCompleted ? 'done' : 'upcoming',
      }
    );

    return steps;
  }, [order, rawStatus, rawPayStatus, rawPayMethod, isUnpaidOnline, holdInfo]);

  const handlePayNow = async () => {
    if (!order || isPaying) return;
    setIsPaying(true);
    try {
      const res = await paymentsApi.createVnpayUrl({
        order_id: order.order_id,
        return_url: `${window.location.origin}/payment/vnpay-return`,
      });
      if (res.success && res.data?.payment_url) {
        window.location.href = res.data.payment_url;
        return;
      }
      showToast(res.message || 'Không thể khởi tạo cổng thanh toán VNPay.');
    } catch (err: any) {
      showToast(err?.message || 'Lỗi kết nối cổng thanh toán VNPay.');
    } finally {
      setIsPaying(false);
    }
  };

  const handleConfirmReceived = async () => {
    if (!order || isConfirmingReceived) return;
    setIsConfirmingReceived(true);
    try {
      const res = await ordersApi.confirmReceived(order.order_id);
      if (res.success && res.data) {
        setOrder(res.data);
        showToast('Cảm ơn bạn! Đơn hàng đã được chuyển sang Hoàn tất.');
      } else {
        showToast(res.message || 'Không thể xác nhận đã nhận hàng.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi xác nhận đã nhận hàng.');
    } finally {
      setIsConfirmingReceived(false);
    }
  };

  const handleSubmitCancel = async () => {
    if (!order || isCancelling) return;
    const isPaid = rawPayStatus === 'PAID';
    const isConfirmedOrder = rawStatus === 'CONFIRMED';
    let payload: CancelWithRefundPayload | undefined;
    if (isPaid) {
      const validationErr = validateRefundForm(cancelRefundForm);
      if (validationErr) {
        setCancelError(validationErr);
        return;
      }
      payload = {
        reason: cancelRefundForm.reason.trim(),
        bank_name: cancelRefundForm.bank_name.trim(),
        bank_account_number: cancelRefundForm.bank_account_number.trim(),
        bank_account_holder: cancelRefundForm.bank_account_holder.trim().toUpperCase(),
      };
    } else if (isConfirmedOrder) {
      if (cancelRefundForm.reason.trim().length < 5) {
        setCancelError('Vui lòng nhập lý do yêu cầu hủy đơn (tối thiểu 5 ký tự) để gửi tới làng nghề.');
        return;
      }
      payload = { reason: cancelRefundForm.reason.trim() };
    } else if (cancelRefundForm.reason.trim()) {
      payload = { reason: cancelRefundForm.reason.trim() };
    }

    setCancelError(null);
    setIsCancelling(true);
    try {
      const res = await ordersApi.cancelOrder(order.order_id, payload);
      if (res.success && res.data) {
        setOrder(res.data);
        setShowCancelModal(false);
        setCancelRefundForm(EMPTY_REFUND_FORM);
        showToast(
          res.message ||
            (isConfirmedOrder
              ? 'Đã gửi yêu cầu hủy đơn tới làng nghề, vui lòng chờ xác nhận!'
              : isPaid
                ? 'Đã hủy đơn và gửi yêu cầu hoàn tiền tới Quản trị viên!'
                : 'Đã hủy đơn hàng thành công.')
        );
      } else {
        setCancelError(res.message || 'Không thể hủy đơn hàng lúc này.');
      }
    } catch (err: any) {
      setCancelError(err?.message || 'Lỗi khi hủy đơn hàng.');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleOpenRefundModal = () => {
    if (!order) return;
    setRefundError(null);
    setRefundRequestForm({
      reason: order.refund?.reason || '',
      bank_name: order.refund?.bank_name || '',
      bank_account_number: order.refund?.bank_account_number || '',
      bank_account_holder: order.refund?.bank_account_holder || '',
    });
    setShowRefundModal(true);
  };

  const handleSubmitRefundRequest = async () => {
    if (!order || isSubmittingRefund) return;
    const errMsg = validateRefundForm(refundRequestForm);
    if (errMsg) {
      setRefundError(errMsg);
      return;
    }
    setRefundError(null);
    setIsSubmittingRefund(true);
    try {
      const res = await paymentsApi.createRefundRequest({
        order_id: order.order_id,
        reason: refundRequestForm.reason.trim(),
        bank_name: refundRequestForm.bank_name.trim(),
        bank_account_number: refundRequestForm.bank_account_number.trim(),
        bank_account_holder: refundRequestForm.bank_account_holder.trim().toUpperCase(),
      });
      if (res.success) {
        await fetchOrder();
        setShowRefundModal(false);
        showToast('Đã gửi thông tin yêu cầu hoàn tiền tới Quản trị viên!');
      } else {
        setRefundError(res.message || 'Không thể gửi yêu cầu hoàn tiền.');
      }
    } catch (err: any) {
      setRefundError(err?.message || 'Lỗi khi gửi yêu cầu hoàn tiền.');
    } finally {
      setIsSubmittingRefund(false);
    }
  };

  const handleOpenReviewModal = (productId?: number) => {
    const firstPid = productId || reviewableItems[0]?.product_id || 0;
    if (!firstPid) {
      showToast('Bạn đã đánh giá tất cả sản phẩm trong đơn hàng này.');
      return;
    }
    setSelectedReviewProductId(firstPid);
    setShowReviewModal(true);
  };

  const handleSubmitReview = async (payload: ReviewModalSubmitPayload) => {
    const targetPid = payload.productId || selectedReviewProductId;
    if (!targetPid || isSubmittingReview) return;
    setIsSubmittingReview(true);
    try {
      const res = await ordersApi.submitProductReview({
        product: targetPid,
        rating: payload.rating,
        title: payload.title,
        content: payload.content,
        image_urls: payload.image_urls,
      });
      if (res.success) {
        setShowReviewModal(false);
        await fetchOrder();
        showToast('Cảm ơn bạn đã gửi đánh giá tác phẩm thủ công!');
      } else {
        showToast(res.message || 'Không thể gửi đánh giá lúc này.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể gửi đánh giá lúc này.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const totalItemQuantity = useMemo(
    () => (order?.items || []).reduce((sum, it) => sum + Number(it.quantity || 0), 0),
    [order]
  );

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
        activeNav="products"
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={onNavigateToProfile}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToProducts?.()}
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
                  <div className="bd-skeleton" style={{ height: 320 }} />
                  <div className="bd-skeleton" style={{ height: 220 }} />
                </div>
                <div className="bd-right-col">
                  <div className="bd-skeleton" style={{ height: 240 }} />
                  <div className="bd-skeleton" style={{ height: 260 }} />
                </div>
              </div>
            </div>
          ) : loadError || !order ? (
            <div className="bd-error-box">
              <h2>Không tìm thấy thông tin đơn hàng</h2>
              <p>
                {loadError ||
                  'Đơn hàng không tồn tại hoặc bạn không có quyền xem hồ sơ này.'}
              </p>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="bd-btn primary"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onBackToHistory || onNavigateToProfile}
                >
                  Quay lại lịch sử đơn hàng
                </button>
                <button
                  type="button"
                  className="bd-btn outline"
                  style={{ width: 'auto', padding: '0 22px' }}
                  onClick={onNavigateToProducts}
                >
                  Khám phá sản phẩm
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
                      Lịch sử đơn hàng
                    </button>
                    <span className="bd-crumb-sep">/</span>
                    <span className="bd-crumb-current">Chi tiết đơn hàng</span>
                  </nav>

                  <h1 className="bd-title">Chi tiết đơn hàng</h1>

                  <div className="bd-subtitle">
                    <span>Mã đơn hàng:</span>
                    <span className="bd-code-inline">{order.order_code}</span>
                    <button
                      type="button"
                      className="bd-copy-btn"
                      onClick={() => handleCopyText(order.order_code, 'mã đơn hàng')}
                    >
                      Sao chép
                    </button>
                    <span>· Đặt lúc {formatDateTimeShort(order.placed_at || order.created_at)}</span>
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
                  <span>Quay lại lịch sử đơn hàng</span>
                </button>
              </header>

              {/* 2. Clean 5-Metric Status Summary Strip */}
              <section className="bd-summary-bar" aria-label="Tóm tắt trạng thái đơn hàng">
                <div className="bd-summary-metrics">
                  <div className="bd-metric">
                    <span className="bd-metric-label">Mã đơn hàng</span>
                    <span className="bd-metric-val mono">{order.order_code}</span>
                  </div>

                  <div className="bd-metric">
                    <span className="bd-metric-label">Làng nghề chế tác</span>
                    <span className="bd-metric-val">
                      {order.village_name || 'Làng nghề LocalCraft'}
                    </span>
                  </div>

                  <div className="bd-metric">
                    <span className="bd-metric-label">Trạng thái đơn hàng</span>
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
                  <span className="bd-metric-label">Tổng thanh toán</span>
                  <div className="bd-total-price">{formatVND(order.total_amount)}</div>
                </div>
              </section>

              {/* 2.5 Horizontal Icon Status Stepper Bar */}
              {statusStepperSteps.length > 0 && (
                <section className="od-stepper-card" aria-label="Thanh biểu tượng trạng thái đơn hàng">
                  <ol className="od-stepper-track">
                    {statusStepperSteps.map((st) => (
                      <li key={st.key} className={`od-stepper-step ${st.tone}`}>
                        <div className="od-stepper-icon" aria-hidden="true">
                          {renderStepIcon(st.key)}
                        </div>
                        <span className="od-stepper-label">{st.label}</span>
                        <span className="od-stepper-sub">{st.sub}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {/* 3. Main 2-Column Content */}
              <div className="bd-grid">
                {/* ================= LEFT COLUMN ================= */}
                <div className="bd-left-col">
                  {/* Card 1: Craft Village & Ordered Products */}
                  <section className="bd-card bd-card-pad">
                    <div className="od-vendor-head">
                      <div>
                        <div className="od-vendor-kicker">Làng nghề thủ công thực hiện</div>
                        <h2 className="od-vendor-name">
                          {order.artisan_name
                            ? `${order.artisan_name} • ${order.village_name || 'LocalCraft'}`
                            : order.village_name || 'Làng nghề LocalCraft'}
                        </h2>
                        <div className="od-vendor-sub">
                          <span>
                            {order.shipping_method === 'EXPRESS'
                              ? 'Giao nhanh nội thành'
                              : 'Giao hàng tiêu chuẩn'}
                          </span>
                          <span>· {totalItemQuantity} sản phẩm</span>
                          {order.packaging_note && <span>· {order.packaging_note}</span>}
                        </div>
                      </div>

                      {(order.village_slug || order.village) && onSelectVillage && (
                        <button
                          type="button"
                          className="bd-text-link"
                          onClick={() => onSelectVillage(order.village_slug || order.village!)}
                        >
                          <span>Xem làng nghề</span>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <line x1="5" y1="12" x2="19" y2="12" />
                            <polyline points="12 5 19 12 12 19" />
                          </svg>
                        </button>
                      )}
                    </div>

                    <div className="od-item-list">
                      {(order.items || []).map((item) => {
                        const targetSlugOrId = item.product_slug || item.product_id;
                        return (
                          <div key={item.order_item_id} className="od-item-row">
                            <img
                              src={item.product_image || FALLBACK_PRODUCT_IMG}
                              alt={item.product_name_snapshot}
                              className="od-item-thumb"
                              onClick={() =>
                                targetSlugOrId && onSelectProduct?.(targetSlugOrId)
                              }
                              style={{ cursor: targetSlugOrId ? 'pointer' : 'default' }}
                            />
                            <div className="od-item-body">
                              <button
                                type="button"
                                className="od-item-title"
                                onClick={() =>
                                  targetSlugOrId && onSelectProduct?.(targetSlugOrId)
                                }
                              >
                                {item.product_name_snapshot}
                              </button>
                              <div className="od-item-meta">
                                <span>Phân loại: {item.variant_name_snapshot}</span>
                                {item.sku_snapshot && <span>· SKU: {item.sku_snapshot}</span>}
                              </div>
                              <div className="od-item-qty">
                                Số lượng: <strong>{item.quantity}</strong> ×{' '}
                                {formatVND(item.unit_price)}
                              </div>

                              {rawStatus === 'COMPLETED' && item.product_id && (
                                <div className="od-item-review-row">
                                  {item.is_reviewed ? (
                                    <span className="od-reviewed-pill">✓ Đã đánh giá sản phẩm</span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="od-review-btn"
                                      onClick={() => handleOpenReviewModal(item.product_id!)}
                                    >
                                      ★ Đánh giá sản phẩm này
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="od-item-price">{formatVND(item.line_total)}</div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Card 2: Recipient & Shipping Info */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                        <span>Thông tin người nhận &amp; Giao hàng</span>
                      </h3>
                    </div>

                    <div className="bd-info-grid">
                      <div className="bd-info-item">
                        <span className="bd-info-label">Người nhận hàng</span>
                        <span className="bd-info-val">{order.recipient_name}</span>
                      </div>

                      <div className="bd-info-item">
                        <span className="bd-info-label">Số điện thoại</span>
                        <span className="bd-info-val">{order.recipient_phone}</span>
                      </div>

                      {order.recipient_email && (
                        <div className="bd-info-item">
                          <span className="bd-info-label">Email nhận hóa đơn</span>
                          <span className="bd-info-val">{order.recipient_email}</span>
                        </div>
                      )}

                      <div className="bd-info-item">
                        <span className="bd-info-label">Hình thức giao hàng</span>
                        <span className="bd-info-val">
                          {order.shipping_method === 'EXPRESS'
                            ? 'Giao nhanh nội thành'
                            : 'Giao hàng tiêu chuẩn'}
                        </span>
                      </div>

                      {order.tracking_code && (
                        <div className="bd-info-item full">
                          <span className="bd-info-label">Mã vận đơn theo dõi</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span className="bd-code-inline">{order.tracking_code}</span>
                            <button
                              type="button"
                              className="bd-copy-btn"
                              onClick={() => handleCopyText(order.tracking_code!, 'mã vận đơn')}
                            >
                              Sao chép
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="bd-info-item full">
                        <span className="bd-info-label">Địa chỉ giao hàng</span>
                        <span className="bd-info-val">{order.shipping_address}</span>
                      </div>
                    </div>

                    {order.shipping_note && (
                      <div className="bd-note-box">
                        <div className="bd-note-title">Ghi chú giao hàng</div>
                        <p className="bd-note-text">“{order.shipping_note}”</p>
                      </div>
                    )}
                  </section>

                  {/* Card 3: Dynamic Order Progress Timeline */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                        </svg>
                        <span>Tiến trình đơn hàng</span>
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
                  {/* Card 1: Actions, Policy & Refund Banner */}
                  <section className="bd-card bd-card-pad">
                    <div className="bd-card-head">
                      <h3 className="bd-card-title">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 16 16 12 12 8" />
                          <line x1="8" y1="12" x2="16" y2="12" />
                        </svg>
                        <span>Thao tác đơn hàng</span>
                      </h3>
                    </div>

                    {isUnpaidOnline && (
                      <div className={`bd-policy-banner ${holdInfo?.expired ? 'cancelled' : 'warning'}`}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span>
                          {holdInfo?.expired
                            ? 'Thời hạn giữ đơn VNPay đã hết hạn. Vui lòng đặt lại đơn mới.'
                            : `${holdInfo?.text || 'Đơn hàng đang chờ thanh toán VNPay'}. Hoàn tất thanh toán để làng nghề tiến hành đóng gói.`}
                        </span>
                      </div>
                    )}

                    {rawStatus === 'CONFIRMED' && (
                      <div className="bd-policy-banner">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                        <span>
                          Làng nghề đã xác nhận và đang chuẩn bị sản phẩm. Nếu bạn muốn hủy, yêu cầu sẽ được gửi tới{' '}
                          <strong>{order.village_name || 'làng nghề'}</strong> để xác nhận trước khi hủy đơn.
                          {rawRefundStatus === 'REJECTED' && order.refund?.admin_note
                            ? ` (Yêu cầu hủy trước đó đã bị từ chối: ${order.refund.admin_note})`
                            : ''}
                        </span>
                      </div>
                    )}

                    {rawStatus === 'CANCEL_REQUESTED' && (
                      <div className="bd-policy-banner warning">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span>
                          Yêu cầu hủy đơn đã được gửi tới <strong>{order.village_name || 'làng nghề'}</strong> và đang chờ xác nhận.
                          {order.refund?.reason ? ` Lý do: “${order.refund.reason}”.` : ''}
                          {rawPayStatus === 'PAID'
                            ? ' Khi làng nghề chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động chuyển tới Quản trị viên duyệt.'
                            : ''}
                        </span>
                      </div>
                    )}

                    {rawStatus === 'SHIPPED' && (
                      <div className="bd-policy-banner">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <rect x="1" y="3" width="15" height="13" />
                          <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                          <circle cx="5.5" cy="18.5" r="2.5" />
                          <circle cx="18.5" cy="18.5" r="2.5" />
                        </svg>
                        <span>
                          Đơn hàng đang trên đường giao tới bạn (không thể hủy khi đang vận chuyển). Sau khi nhận hàng nguyên vẹn, hãy bấm xác nhận bên dưới.
                        </span>
                      </div>
                    )}

                    {rawStatus === 'CANCELLED' && (
                      <div className="bd-policy-banner cancelled">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="15" y1="9" x2="9" y2="15" />
                          <line x1="9" y1="9" x2="15" y2="15" />
                        </svg>
                        <span>
                          Đơn hàng này đã bị hủy. Các tác phẩm thủ công đã được hoàn trả tồn kho về làng nghề.
                        </span>
                      </div>
                    )}

                    {order.refund &&
                      rawRefundStatus !== 'DRAFT' &&
                      !(rawRefundStatus === 'REJECTED' && rawStatus !== 'CANCELLED') && (
                        <div style={{ marginBottom: 14 }}>
                          <RefundStatusBanner
                            refund={order.refund}
                            onUpdateBankInfo={handleOpenRefundModal}
                          />
                        </div>
                      )}

                    <div className="bd-action-stack">
                      {isUnpaidOnline && !holdInfo?.expired && (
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
                          <span>{isPaying ? 'Đang kết nối VNPay...' : 'Thanh toán ngay qua VNPay'}</span>
                        </button>
                      )}

                      {rawStatus === 'SHIPPED' && (
                        <button
                          type="button"
                          className="bd-btn primary"
                          disabled={isConfirmingReceived}
                          onClick={handleConfirmReceived}
                        >
                          <span>
                            {isConfirmingReceived
                              ? 'Đang xác nhận...'
                              : '✓ Xác nhận đã nhận hàng'}
                          </span>
                        </button>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          className="bd-btn danger-outline"
                          onClick={() => {
                            setCancelError(null);
                            setCancelRefundForm(EMPTY_REFUND_FORM);
                            setShowCancelModal(true);
                          }}
                        >
                          {rawStatus === 'CONFIRMED'
                            ? 'Gửi yêu cầu hủy đơn'
                            : rawPayStatus === 'PAID'
                              ? 'Hủy đơn & Yêu cầu hoàn tiền'
                              : 'Hủy đơn hàng'}
                        </button>
                      )}

                      {rawStatus === 'CANCELLED' &&
                        rawPayStatus === 'PAID' &&
                        (!order.refund ||
                          (rawRefundStatus === 'REQUESTED' && !order.refund.bank_account_number) ||
                          rawRefundStatus === 'REJECTED') && (
                          <button
                            type="button"
                            className="bd-btn clay"
                            onClick={handleOpenRefundModal}
                          >
                            {order.refund && !order.refund.bank_account_number
                              ? 'Bổ sung tài khoản nhận hoàn tiền'
                              : 'Gửi yêu cầu hoàn tiền'}
                          </button>
                        )}

                      {rawStatus === 'COMPLETED' && reviewableItems.length > 0 && (
                        <button
                          type="button"
                          className="bd-btn clay"
                          onClick={() => handleOpenReviewModal()}
                        >
                          ★ Đánh giá sản phẩm ({reviewableItems.length})
                        </button>
                      )}

                      {(rawStatus === 'COMPLETED' || rawStatus === 'CANCELLED') && (
                        <button
                          type="button"
                          className="bd-btn outline"
                          onClick={onNavigateToProducts}
                        >
                          Tiếp tục khám phá sản phẩm
                        </button>
                      )}
                    </div>

                    <div className="bd-support-foot">
                      <span>Cần hỗ trợ về đơn hàng?</span>
                      <strong>1900 6868</strong>
                    </div>
                  </section>

                  {/* Card 2: Payment & Refund Breakdown */}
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
                      <span>Tạm tính ({totalItemQuantity} sản phẩm)</span>
                      <strong>{formatVND(order.subtotal)}</strong>
                    </div>

                    <div className="bd-pay-row" style={{ marginTop: 8 }}>
                      <span>Phí vận chuyển</span>
                      <strong>{formatVND(order.shipping_fee)}</strong>
                    </div>

                    <div className="bd-pay-total">
                      <span>Tổng thanh toán</span>
                      <strong>{formatVND(order.total_amount)}</strong>
                    </div>

                    {(() => {
                      const rf = order.refund;
                      const isCompletedRefund =
                        rawRefundStatus === 'COMPLETED' ||
                        rawPayStatus === 'REFUNDED' ||
                        rawPayStatus === 'PARTIALLY_REFUNDED';
                      const isPendingRefund =
                        rawRefundStatus === 'REQUESTED' || rawRefundStatus === 'PROCESSING';
                      if (!isCompletedRefund && !isPendingRefund) return null;
                      const refundedAmt =
                        rf?.amount_approved && Number(rf.amount_approved) > 0
                          ? rf.amount_approved
                          : rf?.amount_requested || order.total_amount;
                      return (
                        <div
                          className={`od-refund-highlight ${isCompletedRefund ? 'completed' : 'pending'}`}
                        >
                          <span>
                            {isCompletedRefund
                              ? `Số tiền đã được hoàn${rawPayStatus === 'PARTIALLY_REFUNDED' ? ' (Hoàn một phần)' : ''}`
                              : rawRefundStatus === 'PROCESSING'
                                ? 'Số tiền đang chuyển khoản hoàn'
                                : 'Số tiền dự kiến hoàn (chờ duyệt)'}
                          </span>
                          <strong>
                            {isCompletedRefund
                              ? `+${formatVND(refundedAmt)}`
                              : formatVND(refundedAmt)}
                          </strong>
                        </div>
                      );
                    })()}

                    <div className="bd-tx-box">
                      <div className="bd-tx-heading">Thông tin giao dịch đối soát</div>
                      <div className="bd-tx-row">
                        <span>Phương thức</span>
                        <strong>
                          {rawPayMethod === 'COD'
                            ? 'Thanh toán khi nhận hàng (COD)'
                            : 'Thanh toán trực tuyến VNPay'}
                        </strong>
                      </div>
                      <div className="bd-tx-row">
                        <span>Trạng thái thanh toán</span>
                        <strong>{paymentMeta.label}</strong>
                      </div>
                      <div className="bd-tx-row">
                        <span>Mã đơn hàng</span>
                        <strong>{order.order_code}</strong>
                      </div>
                      <div className="bd-tx-row">
                        <span>Thời gian đặt</span>
                        <strong>{formatDateTimeShort(order.placed_at || order.created_at)}</strong>
                      </div>
                      {order.refund && (
                        <div className="bd-tx-row">
                          <span>Mã hoàn tiền</span>
                          <strong>{order.refund.refund_code}</strong>
                        </div>
                      )}
                    </div>
                  </section>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Cancel Order Modal (with Refund Bank Details if PAID) */}
      <Modal
        isOpen={showCancelModal}
        onClose={() => !isCancelling && setShowCancelModal(false)}
        title={
          rawStatus === 'CONFIRMED'
            ? `Gửi yêu cầu hủy đơn ${order?.order_code || ''} tới làng nghề`
            : rawPayStatus === 'PAID'
              ? `Hủy đơn & Yêu cầu hoàn tiền ${order?.order_code || ''}`
              : `Xác nhận hủy đơn ${order?.order_code || ''}`
        }
        maxWidth="540px"
      >
        {order && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {rawPayStatus === 'PAID' ? (
              <RefundRequestFormFields
                value={cancelRefundForm}
                onChange={(next) => {
                  setCancelError(null);
                  setCancelRefundForm(next);
                }}
                refundAmountPreview={
                  order.refund_policy_preview?.estimated_refund_amount || order.total_amount
                }
                policyNote={
                  rawStatus === 'CONFIRMED'
                    ? `Đơn hàng đã được ${order.village_name || 'làng nghề'} xác nhận. Yêu cầu hủy sẽ gửi tới làng nghề chờ duyệt; khi làng nghề chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động được tạo và gửi Quản trị viên theo thông tin tài khoản bên dưới.`
                    : order.refund_policy_preview?.summary ||
                      'Đơn hàng đã thanh toán VNPay. Sau khi hủy, yêu cầu hoàn tiền sẽ gửi tới Quản trị viên duyệt chuyển khoản.'
                }
                error={cancelError}
                reasonPlaceholder="Nhập lý do hủy đơn hàng (ví dụ: đổi địa chỉ, đặt nhầm số lượng...)"
              />
            ) : (
              <>
                <p style={{ margin: 0, fontSize: 14, color: '#414846', lineHeight: 1.6 }}>
                  {rawStatus === 'CONFIRMED' ? (
                    <>
                      Đơn hàng <strong>{order.order_code}</strong> đã được <strong>{order.village_name || 'làng nghề'}</strong> xác nhận. Yêu cầu hủy sẽ được gửi tới làng nghề để chờ xét duyệt.
                    </>
                  ) : (
                    <>
                      Bạn có chắc muốn hủy đơn hàng <strong>{order.order_code}</strong>? Tồn kho sản phẩm sẽ được hoàn trả ngay cho làng nghề.
                    </>
                  )}
                </p>
                {cancelError && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: '#FEE2E2',
                      color: '#991B1B',
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {cancelError}
                  </div>
                )}
                <div>
                  <label className="profile-input-label" style={{ display: 'block', marginBottom: 4 }}>
                    {rawStatus === 'CONFIRMED' ? 'Lý do yêu cầu hủy đơn (bắt buộc ≥ 5 ký tự)' : 'Lý do hủy đơn (không bắt buộc)'}
                  </label>
                  <textarea
                    className="profile-input-field"
                    rows={2}
                    value={cancelRefundForm.reason}
                    onChange={(e) =>
                      setCancelRefundForm((prev) => ({ ...prev, reason: e.target.value }))
                    }
                    placeholder="Chia sẻ lý do giúp LocalCraft phục vụ bạn tốt hơn..."
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="bd-btn outline"
                style={{ width: 'auto', padding: '0 18px' }}
                disabled={isCancelling}
                onClick={() => setShowCancelModal(false)}
              >
                Quay lại
              </button>
              <button
                type="button"
                className="bd-btn danger-outline"
                style={{ width: 'auto', padding: '0 18px' }}
                disabled={isCancelling}
                onClick={handleSubmitCancel}
              >
                {isCancelling
                  ? 'Đang xử lý...'
                  : rawStatus === 'CONFIRMED'
                    ? 'Gửi yêu cầu hủy tới làng nghề'
                    : rawPayStatus === 'PAID'
                      ? 'Xác nhận hủy & Gửi hoàn tiền'
                      : 'Xác nhận hủy đơn'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Refund Bank Info Request / Update Modal */}
      <Modal
        isOpen={showRefundModal}
        onClose={() => !isSubmittingRefund && setShowRefundModal(false)}
        title={`Thông tin hoàn tiền ${order?.order_code || ''}`}
        maxWidth="540px"
      >
        {order && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <RefundRequestFormFields
              value={refundRequestForm}
              onChange={(next) => {
                setRefundError(null);
                setRefundRequestForm(next);
              }}
              refundAmountPreview={
                order.refund?.amount_requested ||
                order.refund_policy_preview?.estimated_refund_amount ||
                order.total_amount
              }
              policyNote={
                order.refund_policy_preview?.summary ||
                'Vui lòng điền chính xác tài khoản ngân hàng để Quản trị viên tiến hành chuyển khoản hoàn tiền.'
              }
              error={refundError}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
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
                type="button"
                className="bd-btn primary"
                style={{ width: 'auto', padding: '0 18px' }}
                disabled={isSubmittingRefund}
                onClick={handleSubmitRefundRequest}
              >
                {isSubmittingRefund ? 'Đang gửi...' : 'Gửi thông tin hoàn tiền'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Refined Product Review Modal with Photo Upload */}
      <ReviewModal
        isOpen={showReviewModal && Boolean(order)}
        onClose={() => setShowReviewModal(false)}
        mode="product"
        targetTitle={
          order?.items?.[0]?.product_name_snapshot || `Đơn hàng ${order?.order_code || ''}`
        }
        targetSubtitle={order?.village_name || `Mã đơn ${order?.order_code || ''}`}
        targetImage={order?.items?.[0]?.product_image}
        productOptions={reviewableItems
          .filter((it) => it.product_id)
          .map((it) => ({
            productId: it.product_id!,
            name: it.product_name_snapshot,
            variant: it.variant_name_snapshot,
            image: it.product_image,
          }))}
        initialProductId={selectedReviewProductId}
        isSubmitting={isSubmittingReview}
        onSubmit={handleSubmitReview}
      />

      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={handleFooterSection}
      />

      <FloatingActionBubbles />
    </div>
  );
};

export default OrderDetailPage;
