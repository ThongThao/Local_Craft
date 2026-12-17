import React, { useMemo, useState } from 'react';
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
  CancelWithRefundPayload,
  OrderDto,
  OrderItemDto,
  ReviewDto,
  ordersApi,
  paymentsApi,
} from '@/services/api';
import { formatVND } from '@/features/workshops/bookingUtils';

type OrderFilterKey =
  | 'ALL'
  | 'UNPAID'
  | 'PENDING_CONFIRM'
  | 'CONFIRMED'
  | 'SHIPPED'
  | 'COMPLETED'
  | 'CANCELLED';

type OrderTimeFilterKey = 'ALL' | '30D' | '90D' | 'YEAR';

interface OrderHistoryTabProps {
  orders: OrderDto[];
  isLoading: boolean;
  cancellingOrderId: number | null;
  onCancelOrder: (orderId: number, payload?: CancelWithRefundPayload) => Promise<void>;
  onConfirmReceived?: (orderId: number) => Promise<void>;
  onOrderUpdated?: (order: OrderDto) => void;
  onSelectOrder?: (orderId: number) => void;
  onExploreProducts?: () => void;
  onShowToast: (msg: string) => void;
}

const PAGE_SIZE = 5;

const classifyOrder = (order: OrderDto): Exclude<OrderFilterKey, 'ALL'> => {
  const st = (order.status || '').toUpperCase();
  if (st === 'CANCELLED') return 'CANCELLED';
  if (st === 'COMPLETED' || st === 'DELIVERED') return 'COMPLETED';
  if (st === 'SHIPPED') return 'SHIPPED';
  if (st === 'CONFIRMED' || st === 'PROCESSING' || st === 'CANCEL_REQUESTED') return 'CONFIRMED';
  const pm = (order.payment_method || 'VNPAY').toUpperCase();
  if (order.payment_status !== 'PAID' && pm !== 'COD') {
    return 'UNPAID';
  }
  return 'PENDING_CONFIRM';
};

const getOrderStatusMeta = (
  order: OrderDto
): { label: string; tone: 'unpaid' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' } => {
  if ((order.status || '').toUpperCase() === 'CANCEL_REQUESTED') {
    return { label: 'Chờ xác nhận hủy', tone: 'unpaid' };
  }
  const bucket = classifyOrder(order);
  switch (bucket) {
    case 'UNPAID':
      return { label: 'Chờ thanh toán', tone: 'unpaid' };
    case 'PENDING_CONFIRM':
      return { label: 'Chờ xác nhận', tone: 'unpaid' };
    case 'CONFIRMED':
      return { label: 'Đã xác nhận · Đang chuẩn bị', tone: 'confirmed' };
    case 'SHIPPED':
      return { label: 'Đang giao hàng', tone: 'shipped' };
    case 'COMPLETED':
      return {
        label: 'Hoàn tất',
        tone: 'delivered',
      };
    case 'CANCELLED':
      return { label: 'Đã hủy', tone: 'cancelled' };
  }
};

const getPaymentPill = (
  order: OrderDto
): { label: string; tone: 'paid' | 'cod' | 'unpaid' | 'refunded' | 'rejected' } => {
  const ps = (order.payment_status || '').toUpperCase();
  const pm = (order.payment_method || 'VNPAY').toUpperCase();
  const refundStatus = (order.refund?.status || '').toUpperCase();
  if (ps === 'PARTIALLY_REFUNDED') {
    return { label: '✓ Hoàn tiền một phần', tone: 'refunded' };
  }
  if (ps === 'REFUNDED' || refundStatus === 'COMPLETED') {
    return { label: '✓ Đã hoàn tiền', tone: 'refunded' };
  }
  if (refundStatus === 'REJECTED' && (order.status || '').toUpperCase() === 'CANCELLED') {
    return { label: 'Hoàn tiền bị từ chối', tone: 'rejected' };
  }
  if (refundStatus === 'PROCESSING') {
    return { label: 'Đang chuyển khoản hoàn', tone: 'unpaid' };
  }
  if (refundStatus === 'REQUESTED') {
    return { label: 'Chờ duyệt hoàn tiền', tone: 'unpaid' };
  }
  if (ps === 'PAID') {
    return {
      label: pm === 'VNPAY' ? 'Đã thanh toán (VNPay)' : 'Đã thanh toán',
      tone: 'paid',
    };
  }
  if (pm === 'COD') {
    return { label: 'Thanh toán khi nhận hàng (COD)', tone: 'cod' };
  }
  return { label: 'Chưa thanh toán', tone: 'unpaid' };
};

const getOrderHoldText = (expiresAt?: string | null): string | null => {
  if (!expiresAt) return null;
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return null;
  if (diffMs <= 0) return 'Đã hết hạn thanh toán';
  const mins = Math.ceil(diffMs / 60000);
  return `Còn ${mins} phút để thanh toán`;
};

const formatDateShortVN = (iso?: string | null): string => {
  if (!iso) return 'Chưa rõ';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa rõ';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const OrderHistoryTab: React.FC<OrderHistoryTabProps> = ({
  orders,
  isLoading,
  cancellingOrderId,
  onCancelOrder,
  onConfirmReceived,
  onOrderUpdated,
  onSelectOrder,
  onExploreProducts,
  onShowToast,
}) => {
  const handleOpenOrderDetail = (order: OrderDto) => {
    if (onSelectOrder) {
      onSelectOrder(order.order_id);
    } else {
      window.dispatchEvent(
        new CustomEvent('lc:navigate-order', { detail: { orderId: order.order_id } })
      );
    }
  };

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<OrderFilterKey>('ALL');
  const [timeFilter, setTimeFilter] = useState<OrderTimeFilterKey>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Action states
  const [payingOrderId, setPayingOrderId] = useState<number | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<number | null>(null);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<OrderDto | null>(null);
  const [cancelRefundForm, setCancelRefundForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [refundModalOrder, setRefundModalOrder] = useState<OrderDto | null>(null);
  const [refundRequestForm, setRefundRequestForm] = useState<RefundFormState>(EMPTY_REFUND_FORM);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState<boolean>(false);

  // Review Modal state
  const [reviewOrder, setReviewOrder] = useState<OrderDto | null>(null);
  const [reviewModalMode, setReviewModalMode] = useState<'create' | 'view'>('create');
  const [existingReviews, setExistingReviews] = useState<ReviewDto[]>([]);
  const [isLoadingExistingReviews, setIsLoadingExistingReviews] = useState<boolean>(false);
  const [selectedReviewProductId, setSelectedReviewProductId] = useState<number>(0);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);
  const [reviewedProductIds, setReviewedProductIds] = useState<Set<number>>(new Set());
  const [unreviewedOverrideIds, setUnreviewedOverrideIds] = useState<Set<number>>(new Set());

  // Base filter: Search + Time (used so status pill counts stay live & accurate)
  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    const nowMs = now.getTime();
    const currentYear = now.getFullYear();

    return orders.filter((order) => {
      if (q) {
        const itemsText = (order.items || [])
          .map((it) => `${it.product_name_snapshot || ''} ${it.variant_name_snapshot || ''}`)
          .join(' ');
        const haystack = [
          order.order_code,
          order.village_name,
          order.artisan_name,
          order.recipient_name,
          order.tracking_code,
          itemsText,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (timeFilter !== 'ALL' && order.created_at) {
        const created = new Date(order.created_at);
        const createdMs = created.getTime();
        if (!Number.isNaN(createdMs)) {
          if (timeFilter === '30D' && nowMs - createdMs > 30 * 86400000) return false;
          if (timeFilter === '90D' && nowMs - createdMs > 90 * 86400000) return false;
          if (timeFilter === 'YEAR' && created.getFullYear() !== currentYear) return false;
        }
      }

      return true;
    });
  }, [orders, searchQuery, timeFilter]);

  const counts = useMemo(() => {
    const c: Record<OrderFilterKey, number> = {
      ALL: baseFiltered.length,
      UNPAID: 0,
      PENDING_CONFIRM: 0,
      CONFIRMED: 0,
      SHIPPED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    baseFiltered.forEach((order) => {
      c[classifyOrder(order)] += 1;
    });
    return c;
  }, [baseFiltered]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'ALL') return baseFiltered;
    return baseFiltered.filter((o) => classifyOrder(o) === statusFilter);
  }, [baseFiltered, statusFilter]);

  const totalOrderPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safeOrderPage = Math.min(currentPage, totalOrderPages);

  const displayedOrders = useMemo(() => {
    const start = (safeOrderPage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, safeOrderPage]);

  const handleConfirmReceivedOrder = async (order: OrderDto) => {
    setConfirmingOrderId(order.order_id);
    try {
      if (onConfirmReceived) {
        await onConfirmReceived(order.order_id);
      } else {
        const res = await ordersApi.confirmReceived(order.order_id);
        if (res.success && res.data) {
          onOrderUpdated?.(res.data);
          onShowToast('Đã xác nhận nhận hàng thành công!');
        }
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể xác nhận đã nhận hàng lúc này.');
    } finally {
      setConfirmingOrderId(null);
    }
  };

  const handleOpenRefundModal = (order: OrderDto) => {
    setRefundModalOrder(order);
    setRefundRequestForm({
      reason: order.refund?.reason || '',
      bank_name: order.refund?.bank_name || '',
      bank_account_number: order.refund?.bank_account_number || '',
      bank_account_holder: order.refund?.bank_account_holder || '',
    });
  };

  const handleSubmitRefundRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModalOrder) return;
    const errMsg = validateRefundForm(refundRequestForm);
    if (errMsg) {
      onShowToast(errMsg);
      return;
    }
    setIsSubmittingRefund(true);
    try {
      const res = await paymentsApi.createRefundRequest({
        order_id: refundModalOrder.order_id,
        reason: refundRequestForm.reason.trim(),
        bank_name: refundRequestForm.bank_name.trim(),
        bank_account_number: refundRequestForm.bank_account_number.trim().replace(/\s+/g, ''),
        bank_account_holder: refundRequestForm.bank_account_holder.trim(),
      });
      if (res.success && res.data) {
        const updatedOrder: OrderDto = {
          ...refundModalOrder,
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
        onOrderUpdated?.(updatedOrder);
        onShowToast('Đã gửi yêu cầu hoàn tiền tới Quản trị viên thành công!');
        setRefundModalOrder(null);
      } else {
        onShowToast(res.message || 'Không thể gửi yêu cầu hoàn tiền.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể gửi yêu cầu hoàn tiền lúc này.');
    } finally {
      setIsSubmittingRefund(false);
    }
  };

  const handlePayOrderNow = async (order: OrderDto) => {
    setPayingOrderId(order.order_id);
    try {
      const res = await paymentsApi.createVnpayUrl({
        order_id: order.order_id,
        bank_code: '',
        locale: 'vn',
        return_url: `${window.location.origin}/payment/vnpay-return`,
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
      setPayingOrderId(null);
    }
  };

  const getUniqueOrderProducts = (order: OrderDto): OrderItemDto[] => {
    const seen = new Set<number>();
    const list: OrderItemDto[] = [];
    (order.items || []).forEach((it) => {
      if (it.product_id && !seen.has(it.product_id)) {
        seen.add(it.product_id);
        list.push(it);
      }
    });
    return list;
  };

  const isItemReviewed = (item: OrderItemDto): boolean => {
    if (item.product_id && unreviewedOverrideIds.has(item.product_id)) return false;
    return Boolean(item.is_reviewed) || Boolean(item.product_id && reviewedProductIds.has(item.product_id));
  };

  const handleOpenReviewModal = (order: OrderDto) => {
    const prods = getUniqueOrderProducts(order).filter((p) => !isItemReviewed(p));
    if (prods.length === 0) {
      onShowToast('Bạn đã đánh giá tất cả sản phẩm trong đơn hàng này.');
      return;
    }
    setReviewModalMode('create');
    setExistingReviews([]);
    setReviewOrder(order);
    setSelectedReviewProductId(prods[0].product_id || 0);
  };

  const handleOpenViewReviewModal = async (order: OrderDto) => {
    const reviewedProds = getUniqueOrderProducts(order).filter((p) => isItemReviewed(p) && p.product_id);
    if (reviewedProds.length === 0) {
      onShowToast('Chưa có đánh giá nào cho đơn hàng này.');
      return;
    }
    setReviewModalMode('view');
    setExistingReviews([]);
    setReviewOrder(order);
    setSelectedReviewProductId(reviewedProds[0].product_id || 0);
    setIsLoadingExistingReviews(true);
    try {
      const productIdSet = new Set(reviewedProds.map((p) => p.product_id!));
      const res = await ordersApi.getMyReviews();
      if (res.success && Array.isArray(res.data)) {
        const matched = res.data.filter((r) => r.product && productIdSet.has(r.product));
        setExistingReviews(matched);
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
    const targetPid = payload.productId || selectedReviewProductId;
    if (!targetPid) {
      onShowToast('Vui lòng chọn sản phẩm muốn đánh giá.');
      return;
    }
    const targetItem = reviewOrder?.items.find((it) => it.product_id === targetPid);

    setIsSubmittingReview(true);
    try {
      const res = await ordersApi.submitProductReview({
        product: targetPid,
        rating: payload.rating,
        title: payload.title || `Đánh giá ${targetItem?.product_name_snapshot || 'tác phẩm'}`,
        content: payload.content,
        image_urls: payload.image_urls,
      });
      if (res.success) {
        onShowToast('Cảm ơn bạn đã gửi đánh giá sản phẩm thủ công!');
        setUnreviewedOverrideIds((prev) => {
          const next = new Set(prev);
          next.delete(targetPid);
          return next;
        });
        setReviewedProductIds((prev) => new Set(prev).add(targetPid));
        if (reviewOrder) {
          onOrderUpdated?.({
            ...reviewOrder,
            items: reviewOrder.items.map((it) =>
              it.product_id === targetPid ? { ...it, is_reviewed: true } : it
            ),
          });
        }
        setReviewOrder(null);
      } else {
        onShowToast(res.message || 'Không thể gửi đánh giá lúc này.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể gửi đánh giá. Có thể bạn đã đánh giá sản phẩm này rồi.');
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
        onShowToast('Đã cập nhật đánh giá sản phẩm của bạn!');
        return res.data;
      }
      onShowToast(res.message || 'Không thể cập nhật đánh giá.');
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể cập nhật đánh giá lúc này.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleDeleteReview = async (reviewId: number, deletedReview: ReviewDto) => {
    try {
      const res = await ordersApi.deleteReview(reviewId);
      if (res.success) {
        const pid = deletedReview.product;
        const remaining = existingReviews.filter((r) => r.review_id !== reviewId);
        setExistingReviews(remaining);
        if (pid) {
          setReviewedProductIds((prev) => {
            const next = new Set(prev);
            next.delete(pid);
            return next;
          });
          setUnreviewedOverrideIds((prev) => new Set(prev).add(pid));
          if (reviewOrder) {
            onOrderUpdated?.({
              ...reviewOrder,
              items: reviewOrder.items.map((it) =>
                it.product_id === pid ? { ...it, is_reviewed: false } : it
              ),
            });
          }
        }
        if (remaining.length === 0) {
          setReviewOrder(null);
        }
        onShowToast('Đã xóa đánh giá của bạn.');
      } else {
        onShowToast(res.message || 'Không thể xóa đánh giá.');
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Không thể xóa đánh giá lúc này.');
    }
  };

  const STATUS_PILLS: Array<{ key: OrderFilterKey; label: string }> = [
    { key: 'ALL', label: `Tất cả (${counts.ALL})` },
    { key: 'UNPAID', label: `Chờ thanh toán (${counts.UNPAID})` },
    { key: 'PENDING_CONFIRM', label: `Chờ xác nhận (${counts.PENDING_CONFIRM})` },
    { key: 'CONFIRMED', label: `Đang chuẩn bị (${counts.CONFIRMED})` },
    { key: 'SHIPPED', label: `Đang giao hàng (${counts.SHIPPED})` },
    { key: 'COMPLETED', label: `Hoàn tất (${counts.COMPLETED})` },
    { key: 'CANCELLED', label: `Đã hủy (${counts.CANCELLED})` },
  ];

  return (
    <div className="poh-card">
      {/* 1. Header & Search Bar */}
      <div className="poh-header">
        <div className="poh-header-left">
          <div className="poh-title-row">
            <span className="poh-title-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </span>
            <h3 className="poh-title">Lịch sử đơn hàng</h3>
            <span className="poh-count-badge">{orders.length} đơn hàng</span>
          </div>
          <p className="poh-subtitle">
            Mỗi đơn hàng được gửi trực tiếp tới từng làng nghề để nghệ nhân đóng gói và giao riêng.
          </p>
        </div>

        <div className="pbh-search-wrap poh-search-wrap">
          <span className="pbh-search-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            className="pbh-search-input"
            placeholder="Tìm theo mã đơn hàng, tác phẩm, làng nghề..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
          />
          {searchQuery && (
            <button
              type="button"
              className="poh-search-clear"
              onClick={() => {
                setSearchQuery('');
                setCurrentPage(1);
              }}
              aria-label="Xóa từ khóa"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* 2. Status Filter Pills + Time Select */}
      <div className="poh-filters-bar">
        <div className="pbh-status-pills" role="tablist" aria-label="Lọc trạng thái đơn hàng">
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

        <div className="pbh-time-filter">
          <label htmlFor="poh-time-select" className="pbh-time-label">
            Thời gian:
          </label>
          <select
            id="poh-time-select"
            className="pbh-time-select"
            value={timeFilter}
            onChange={(e) => {
              setTimeFilter(e.target.value as OrderTimeFilterKey);
              setCurrentPage(1);
            }}
          >
            <option value="ALL">Tất cả thời gian</option>
            <option value="30D">30 ngày gần đây</option>
            <option value="90D">3 tháng gần đây</option>
            <option value="YEAR">Trong năm nay</option>
          </select>
        </div>
      </div>

      {/* 3. Independent Craft Village Order Cards */}
      {isLoading ? (
        <div className="profile-empty-state">Đang tải danh sách đơn hàng...</div>
      ) : orders.length === 0 ? (
        <div className="profile-empty-state">
          <p className="profile-empty-title">Chưa có đơn hàng tác phẩm</p>
          <p className="profile-empty-desc">
            Bạn chưa đặt tác phẩm thủ công nào. Hãy khám phá tinh hoa từ các làng nghề truyền thống.
          </p>
          {onExploreProducts && (
            <button type="button" className="profile-btn-save" onClick={onExploreProducts}>
              Khám phá tác phẩm ngay
            </button>
          )}
        </div>
      ) : displayedOrders.length === 0 ? (
        <div className="profile-empty-state">
          <p className="profile-empty-title">Không tìm thấy đơn hàng phù hợp</p>
          <p className="profile-empty-desc">
            Thử thay đổi mã tìm kiếm, mốc thời gian hoặc chọn trạng thái khác.
          </p>
          <button
            type="button"
            className="pbh-btn white-outline"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('ALL');
              setTimeFilter('ALL');
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
      ) : (
        <div className="poh-list">
          {displayedOrders.map((order) => {
            const bucket = classifyOrder(order);
            const statusMeta = getOrderStatusMeta(order);
            const payPill = getPaymentPill(order);
            const items = order.items || [];
            const totalItemsQty = items.reduce((sum, it) => sum + (it.quantity || 0), 0);
            const canCancel = order.status === 'PENDING' || order.status === 'CONFIRMED';
            const uniqueProducts = getUniqueOrderProducts(order);
            const hasAnyReviewed = uniqueProducts.some((p) => isItemReviewed(p));
            const allProductsReviewed =
              uniqueProducts.length > 0 && uniqueProducts.every((p) => isItemReviewed(p));
            const vendorTitle = order.artisan_name
              ? `${order.artisan_name} • ${order.village_name || 'Làng nghề LocalCraft'}`
              : order.village_name || 'Làng nghề LocalCraft';

            return (
              <article key={order.order_id} className="poh-order-card">
                {/* Top Summary Row */}
                <div className="poh-order-top">
                  <div className="poh-order-left">
                    {/* Badges */}
                    <div className="poh-badges-row">
                      <span className={`poh-status-badge ${statusMeta.tone}`}>
                        {statusMeta.tone === 'shipped' && (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <rect x="1" y="3" width="15" height="13" />
                            <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                            <circle cx="5.5" cy="18.5" r="2.5" />
                            <circle cx="18.5" cy="18.5" r="2.5" />
                          </svg>
                        )}
                        {statusMeta.tone === 'delivered' && (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                        )}
                        {statusMeta.tone === 'unpaid' && (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <line x1="2" y1="10" x2="22" y2="10" />
                          </svg>
                        )}
                        {(statusMeta.tone === 'processing' || statusMeta.tone === 'confirmed') && (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 6 12 12 16 14" />
                          </svg>
                        )}
                        {statusMeta.tone === 'cancelled' && (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        )}
                        <span>{statusMeta.label}</span>
                      </span>

                      <span className={`poh-pay-pill ${payPill.tone}`}>
                        {payPill.tone === 'paid' && (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                        <span>{payPill.label}</span>
                      </span>
                    </div>

                    {/* Order Code + Tracking */}
                    <div className="poh-code-row">
                      <span className="pbh-code-chip">Mã: {order.order_code}</span>
                      {order.tracking_code && (
                        <span className="poh-tracking-chip">Vận đơn: {order.tracking_code}</span>
                      )}
                    </div>

                    {/* Craft Village & Artisan Title */}
                    <div className="poh-vendor-title">{vendorTitle}</div>

                    {/* Date & Items Summary */}
                    <div className="poh-meta-lines">
                      <span className="pbh-meta-line">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                        <span>Ngày đặt: {formatDateShortVN(order.created_at)}</span>
                      </span>

                      <span className="pbh-meta-line poh-meta-strong">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                        </svg>
                        <span>
                          {totalItemsQty} sản phẩm ({items.length} loại) ·{' '}
                          {order.shipping_method === 'EXPRESS'
                            ? 'Giao nhanh nội thành'
                            : 'Giao hàng tiêu chuẩn'}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Right Column: Total + Actions */}
                  <div className="poh-order-right">
                    <div className="pbh-price-box">
                      <span className="pbh-price-label">Tổng giá trị đơn hàng</span>
                      <span className={`poh-price-val ${bucket === 'UNPAID' ? 'clay' : ''}`}>
                        {formatVND(order.total_amount)}
                      </span>
                    </div>

                    <div className="pbh-actions-row">
                      {canCancel && (
                        <button
                          type="button"
                          className="pbh-btn muted"
                          disabled={cancellingOrderId === order.order_id}
                          onClick={() => {
                            setCancelRefundForm(EMPTY_REFUND_FORM);
                            setCancelTargetOrder(order);
                          }}
                        >
                          {cancellingOrderId === order.order_id
                            ? 'Đang xử lý...'
                            : (order.status || '').toUpperCase() === 'CONFIRMED'
                              ? 'Yêu cầu hủy đơn'
                              : 'Hủy đơn'}
                        </button>
                      )}

                      <button
                        type="button"
                        className={`pbh-btn ${
                          bucket === 'UNPAID' || bucket === 'SHIPPED' || bucket === 'COMPLETED'
                            ? 'white-outline'
                            : 'forest'
                        }`}
                        onClick={() => handleOpenOrderDetail(order)}
                      >
                        Xem chi tiết
                      </button>

                      {bucket === 'UNPAID' && (
                        <button
                          type="button"
                          className="pbh-btn forest"
                          disabled={
                            payingOrderId === order.order_id ||
                            (Boolean(order.expires_at) && new Date(order.expires_at!).getTime() <= Date.now())
                          }
                          onClick={() => handlePayOrderNow(order)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <line x1="2" y1="10" x2="22" y2="10" />
                          </svg>
                          <span>
                            {payingOrderId === order.order_id
                              ? 'Đang chuyển...'
                              : getOrderHoldText(order.expires_at) === 'Đã hết hạn thanh toán'
                                ? 'Đã hết hạn'
                                : 'Thanh toán ngay'}
                          </span>
                        </button>
                      )}

                      {(order.status || '').toUpperCase() === 'SHIPPED' && (
                        <button
                          type="button"
                          className="pbh-btn forest"
                          disabled={confirmingOrderId === order.order_id}
                          onClick={() => handleConfirmReceivedOrder(order)}
                        >
                          {confirmingOrderId === order.order_id ? 'Đang xác nhận...' : '✓ Đã nhận hàng'}
                        </button>
                      )}

                      {order.status === 'CANCELLED' &&
                        order.payment_status === 'PAID' &&
                        (!order.refund ||
                          (order.refund.status === 'REQUESTED' && !order.refund.bank_account_number)) && (
                          <button
                            type="button"
                            className="pbh-btn white-outline"
                            onClick={() => handleOpenRefundModal(order)}
                          >
                            {order.refund ? 'Bổ sung TK hoàn tiền' : 'Yêu cầu hoàn tiền'}
                          </button>
                        )}

                      {bucket === 'COMPLETED' && (
                        <>
                          {hasAnyReviewed && (
                            <button
                              type="button"
                              className="pbh-btn review-view"
                              onClick={() => handleOpenViewReviewModal(order)}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="#D99324" stroke="#D99324" strokeWidth="1.5">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                              <span>Xem đánh giá</span>
                            </button>
                          )}
                          {!allProductsReviewed && (
                            <button
                              type="button"
                              className="pbh-btn clay"
                              onClick={() => handleOpenReviewModal(order)}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="#FDE047" stroke="#FDE047" strokeWidth="1.5">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                              <span>Đánh giá sản phẩm</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 4. Bottom Pagination Bar */}
      <Pagination
        currentPage={safeOrderPage}
        totalItems={filteredOrders.length}
        pageSize={PAGE_SIZE}
        itemLabel="đơn hàng"
        compact
        onPageChange={(page) => {
          setCurrentPage(page);
          window.scrollTo({ top: 120, behavior: 'smooth' });
        }}
      />

      {/* Modal 2: Cancel Order Confirmation (+ Mandatory Refund Bank Details if PAID) */}
      <Modal
        isOpen={Boolean(cancelTargetOrder)}
        onClose={() => cancellingOrderId === null && setCancelTargetOrder(null)}
        title={
          (cancelTargetOrder?.status || '').toUpperCase() === 'CONFIRMED'
            ? 'Gửi yêu cầu hủy đơn tới làng nghề'
            : cancelTargetOrder?.payment_status === 'PAID'
              ? 'Hủy đơn & Gửi yêu cầu hoàn tiền'
              : 'Xác nhận hủy đơn hàng'
        }
        maxWidth={
          cancelTargetOrder?.payment_status === 'PAID' ||
          (cancelTargetOrder?.status || '').toUpperCase() === 'CONFIRMED'
            ? '560px'
            : '460px'
        }
      >
        {cancelTargetOrder && (() => {
          const isPaidOrder = (cancelTargetOrder.payment_status || '').toUpperCase() === 'PAID';
          const isConfirmedOrder = (cancelTargetOrder.status || '').toUpperCase() === 'CONFIRMED';
          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isPaidOrder) {
                  const errMsg = validateRefundForm(cancelRefundForm);
                  if (errMsg) {
                    onShowToast(errMsg);
                    return;
                  }
                } else if (isConfirmedOrder && cancelRefundForm.reason.trim().length < 5) {
                  onShowToast('Vui lòng nhập lý do yêu cầu hủy đơn (tối thiểu 5 ký tự) để gửi tới làng nghề.');
                  return;
                }
                const id = cancelTargetOrder.order_id;
                await onCancelOrder(
                  id,
                  isPaidOrder
                    ? {
                        reason: cancelRefundForm.reason.trim(),
                        bank_name: cancelRefundForm.bank_name.trim(),
                        bank_account_number: cancelRefundForm.bank_account_number.trim().replace(/\s+/g, ''),
                        bank_account_holder: cancelRefundForm.bank_account_holder.trim(),
                      }
                    : isConfirmedOrder
                      ? { reason: cancelRefundForm.reason.trim() }
                      : undefined
                );
                setCancelTargetOrder(null);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#414846' }}>
                {isConfirmedOrder ? (
                  <>
                    Đơn hàng <strong>{cancelTargetOrder.order_code}</strong> đã được{' '}
                    <strong>{cancelTargetOrder.village_name || 'làng nghề'}</strong> xác nhận. Yêu cầu hủy sẽ được
                    gửi tới làng nghề chờ xác nhận
                    {isPaidOrder
                      ? '; khi làng nghề chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động được tạo và gửi Quản trị viên.'
                      : '.'}
                  </>
                ) : (
                  <>
                    Bạn có chắc muốn hủy đơn hàng <strong>{cancelTargetOrder.order_code}</strong> với tổng
                    giá trị <strong>{formatVND(cancelTargetOrder.total_amount)}</strong> không? Tồn kho
                    sản phẩm sẽ được hoàn trả lại cho làng nghề.
                  </>
                )}
              </p>

              {isPaidOrder ? (
                <RefundRequestFormFields
                  value={cancelRefundForm}
                  onChange={setCancelRefundForm}
                  refundAmountPreview={
                    cancelTargetOrder.refund_policy_preview?.estimated_refund_amount ??
                    cancelTargetOrder.total_amount
                  }
                  policyNote={
                    isConfirmedOrder
                      ? 'Vui lòng cung cấp lý do hủy và tài khoản ngân hàng nhận hoàn tiền. Khi làng nghề chấp nhận hủy, yêu cầu hoàn tiền sẽ tự động được tạo.'
                      : cancelTargetOrder.refund_policy_preview?.summary
                        ? `Chính sách hoàn tiền: ${cancelTargetOrder.refund_policy_preview.summary}`
                        : 'Đơn hàng đã thanh toán trực tuyến. Yêu cầu hoàn tiền kèm lý do & tài khoản ngân hàng của bạn sẽ được gửi ngay tới Quản trị viên xét duyệt.'
                  }
                />
              ) : isConfirmedOrder ? (
                <div>
                  <label className="profile-input-label" style={{ display: 'block', marginBottom: 4 }}>
                    Lý do yêu cầu hủy đơn (bắt buộc ≥ 5 ký tự)
                  </label>
                  <textarea
                    className="profile-input-field"
                    rows={3}
                    value={cancelRefundForm.reason}
                    onChange={(e) =>
                      setCancelRefundForm((prev) => ({ ...prev, reason: e.target.value }))
                    }
                    placeholder="Nhập lý do gửi tới làng nghề để xét duyệt hủy đơn..."
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>
              ) : null}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="pbh-btn white-outline"
                  disabled={cancellingOrderId === cancelTargetOrder.order_id}
                  onClick={() => setCancelTargetOrder(null)}
                >
                  Giữ lại
                </button>
                <button
                  type="submit"
                  className="pbh-btn clay"
                  disabled={cancellingOrderId === cancelTargetOrder.order_id}
                >
                  {cancellingOrderId === cancelTargetOrder.order_id
                    ? 'Đang xử lý...'
                    : isConfirmedOrder
                      ? 'Gửi yêu cầu hủy tới làng nghề'
                      : isPaidOrder
                        ? 'Hủy đơn & Gửi yêu cầu hoàn tiền'
                        : 'Xác nhận hủy đơn'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Modal 2.5: Dedicated Refund / Return Request Modal */}
      <Modal
        isOpen={Boolean(refundModalOrder)}
        onClose={() => !isSubmittingRefund && setRefundModalOrder(null)}
        title={`Yêu cầu hoàn tiền đơn ${refundModalOrder?.order_code || ''}`}
        maxWidth="560px"
      >
        {refundModalOrder && (
          <form
            onSubmit={handleSubmitRefundRequest}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <RefundRequestFormFields
              value={refundRequestForm}
              onChange={setRefundRequestForm}
              refundAmountPreview={
                refundModalOrder.refund_policy_preview?.estimated_refund_amount ??
                refundModalOrder.total_amount
              }
              policyNote={
                refundModalOrder.refund_policy_preview?.summary
                  ? `Chính sách hoàn tiền: ${refundModalOrder.refund_policy_preview.summary}. Gửi đầy đủ lý do và thông tin tài khoản nhận tiền để Quản trị viên xác minh và hoàn tiền.`
                  : 'Gửi đầy đủ lý do hủy đơn và thông tin tài khoản nhận tiền để Quản trị viên xác minh và hoàn tiền nhanh nhất.'
              }
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="pbh-btn white-outline"
                disabled={isSubmittingRefund}
                onClick={() => setRefundModalOrder(null)}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="pbh-btn forest"
                disabled={isSubmittingRefund}
              >
                {isSubmittingRefund ? 'Đang gửi...' : 'Gửi yêu cầu hoàn tiền tới Admin'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal 3: Refined Product Review Modal (Create / View / Edit) */}
      <ReviewModal
        isOpen={Boolean(reviewOrder)}
        onClose={() => setReviewOrder(null)}
        mode="product"
        isViewMode={reviewModalMode === 'view'}
        existingReviews={existingReviews}
        isLoadingExisting={isLoadingExistingReviews}
        targetTitle={
          reviewOrder?.items?.[0]?.product_name_snapshot ||
          `Đơn hàng ${reviewOrder?.order_code || ''}`
        }
        targetSubtitle={reviewOrder?.village_name || `Mã đơn ${reviewOrder?.order_code || ''}`}
        targetImage={reviewOrder?.items?.[0]?.product_image}
        productOptions={
          reviewOrder
            ? getUniqueOrderProducts(reviewOrder)
                .filter((it) =>
                  reviewModalMode === 'view'
                    ? isItemReviewed(it) && Boolean(it.product_id)
                    : !isItemReviewed(it) && Boolean(it.product_id)
                )
                .map((it) => ({
                  productId: it.product_id!,
                  name: it.product_name_snapshot,
                  variant: it.variant_name_snapshot,
                  image: it.product_image,
                }))
            : []
        }
        initialProductId={selectedReviewProductId}
        isSubmitting={isSubmittingReview}
        onSubmit={handleSubmitReview}
        onUpdateReview={handleUpdateReview}
        onDeleteReview={handleDeleteReview}
      />
    </div>
  );
};

export default OrderHistoryTab;
