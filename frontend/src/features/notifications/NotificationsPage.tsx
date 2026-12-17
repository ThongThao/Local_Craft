import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Navbar, { NavbarSectionKey } from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import { ProfileTab } from '@/features/profile';
import { ExploreSectionTarget } from '@/features/explore';
import { notificationsApi, NotificationDto, getAccessToken } from '@/services/api';

export interface NotificationsPageProps {
  onBackToHome?: () => void;
  onNavigateToExplore?: (section?: ExploreSectionTarget) => void;
  onNavigateToVillages?: () => void;
  onNavigateToProducts?: () => void;
  onNavigateToWorkshops?: () => void;
  onNavigateToProfile?: (tab?: ProfileTab) => void;
  onSelectBooking?: (bookingId: number) => void;
  onSelectOrder?: (orderId: number) => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onSelectStory?: (storyId: number) => void;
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

type CategoryFilter = 'ALL' | 'UNREAD' | 'ORDER' | 'WORKSHOP' | 'REFUND' | 'ACCOUNT';

interface NotifCategoryMeta {
  key: Exclude<CategoryFilter, 'ALL' | 'UNREAD'>;
  label: string;
  tone: 'order' | 'workshop' | 'refund' | 'alert' | 'account';
  typeLabel: string;
}

const classifyNotification = (notif: NotificationDto): NotifCategoryMeta => {
  const nType = (notif.notification_type || '').toUpperCase();
  const tType = (notif.target_type || '').toUpperCase();

  const isAlert =
    nType.includes('CANCELLED') ||
    nType.includes('EXPIRED') ||
    nType.includes('REJECTED') ||
    nType.includes('FAILED') ||
    nType.includes('NO_SHOW');

  if (nType.includes('REFUND') || tType === 'REFUND') {
    const typeLabel =
      nType === 'REFUND_COMPLETED'
        ? 'Hoàn tiền thành công'
        : nType === 'REFUND_PROCESSING'
          ? 'Đang chuyển khoản hoàn'
          : nType === 'REFUND_REJECTED'
            ? 'Hoàn tiền bị từ chối'
            : nType === 'ADMIN_REFUND_REQUEST'
              ? 'Yêu cầu duyệt hoàn tiền'
              : 'Yêu cầu hoàn tiền';
    return {
      key: 'REFUND',
      label: 'Hoàn tiền',
      tone: nType === 'REFUND_REJECTED' ? 'alert' : 'refund',
      typeLabel,
    };
  }

  if (
    tType === 'BOOKING' ||
    tType === 'WORKSHOP_BOOKING' ||
    tType === 'WORKSHOP_SESSION' ||
    nType.startsWith('BOOKING_') ||
    nType.startsWith('WORKSHOP_SESSION')
  ) {
    const typeLabel =
      nType === 'BOOKING_CREATED'
        ? 'Đặt chỗ mới'
        : nType === 'BOOKING_CONFIRMED'
          ? 'Xác nhận lịch Workshop'
          : nType === 'BOOKING_CHECKED_IN' || nType === 'BOOKING_COMPLETED'
            ? 'Đã check-in Workshop'
            : nType === 'BOOKING_CANCELLED'
              ? 'Hủy đặt chỗ'
              : nType === 'BOOKING_EXPIRED'
                ? 'Hết hạn giữ chỗ'
                : nType === 'BOOKING_NO_SHOW'
                  ? 'Không tham gia buổi học'
                  : nType.startsWith('WORKSHOP_SESSION')
                    ? 'Thay đổi lịch Workshop'
                    : 'Cập nhật Workshop';
    return {
      key: 'WORKSHOP',
      label: 'Workshop',
      tone: isAlert ? 'alert' : 'workshop',
      typeLabel,
    };
  }

  if (
    tType === 'ORDER' ||
    nType.startsWith('ORDER_') ||
    nType.startsWith('PAYMENT_')
  ) {
    const typeLabel =
      nType === 'ORDER_CREATED'
        ? 'Đơn hàng mới'
        : nType === 'ORDER_PAID' || nType === 'PAYMENT_SUCCESS'
          ? 'Thanh toán thành công'
          : nType === 'ORDER_CONFIRMED'
            ? 'Đã xác nhận đơn hàng'
            : nType === 'ORDER_SHIPPED'
              ? 'Đơn hàng đang giao'
              : nType === 'ORDER_COMPLETED'
                ? 'Giao hàng hoàn tất'
                : nType === 'ORDER_CANCELLED'
                  ? 'Đơn hàng đã hủy'
                  : nType === 'ORDER_EXPIRED'
                    ? 'Hết hạn thanh toán'
                    : 'Cập nhật đơn hàng';
    return {
      key: 'ORDER',
      label: 'Đơn hàng',
      tone: isAlert ? 'alert' : 'order',
      typeLabel,
    };
  }

  const accountTypeLabel =
    nType === 'WELCOME'
      ? 'Chào mừng thành viên'
      : nType === 'PASSWORD_CHANGED'
        ? 'Bảo mật tài khoản'
        : nType === 'VILLAGE_APPROVAL_REQUEST'
          ? 'Duyệt đăng ký Làng nghề'
          : nType === 'VILLAGE_APPROVED' || nType === 'VILLAGE_REQUEST_APPROVED'
            ? 'Phê duyệt Làng nghề'
            : nType === 'VILLAGE_REJECTED' || nType === 'VILLAGE_REQUEST_REJECTED'
              ? 'Từ chối đăng ký Làng nghề'
              : 'Thông báo hệ thống';

  return {
    key: 'ACCOUNT',
    label: 'Tài khoản & Hệ thống',
    tone: isAlert ? 'alert' : 'account',
    typeLabel: accountTypeLabel,
  };
};

interface TargetNavigationInfo {
  label: string;
  targetName: string;
  canNavigate: boolean;
}

const getTargetNavigationInfo = (
  notif: NotificationDto,
  isAdmin: boolean
): TargetNavigationInfo => {
  const tType = (notif.target_type || '').toUpperCase();
  const nType = (notif.notification_type || '').toUpperCase();

  if (tType === 'ORDER') {
    return {
      label: 'Xem chi tiết đơn hàng',
      targetName: notif.target_id ? `Đơn hàng #${notif.target_id}` : 'Lịch sử đơn hàng',
      canNavigate: true,
    };
  }
  if (tType === 'BOOKING' || tType === 'WORKSHOP_BOOKING' || tType === 'WORKSHOP_SESSION' || nType.startsWith('WORKSHOP_SESSION')) {
    return {
      label:
        (tType === 'BOOKING' || tType === 'WORKSHOP_BOOKING') && notif.target_id
          ? 'Xem chi tiết đặt chỗ Workshop'
          : 'Xem lịch sử Workshop',
      targetName:
        (tType === 'BOOKING' || tType === 'WORKSHOP_BOOKING') && notif.target_id
          ? `Đặt chỗ #${notif.target_id}`
          : 'Lịch sử Workshop',
      canNavigate: true,
    };
  }
  if (tType === 'SUPPORT_REQUEST' || nType.includes('SUPPORT')) {
    return {
      label: 'Xem phản hồi hỗ trợ',
      targetName: 'Yêu cầu hỗ trợ của tôi',
      canNavigate: true,
    };
  }
  if (tType === 'REVIEW' || nType.includes('REVIEW')) {
    return {
      label: 'Xem đánh giá & phản hồi nghệ nhân',
      targetName: 'Đánh giá của bạn',
      canNavigate: true,
    };
  }
  if (tType === 'REFUND' || nType === 'ADMIN_REFUND_REQUEST') {
    return {
      label: isAdmin ? 'Mở bảng xét duyệt hoàn tiền' : 'Xem trạng thái trong Hồ sơ',
      targetName: notif.target_id ? `Yêu cầu hoàn tiền #${notif.target_id}` : 'Quản lý hoàn tiền',
      canNavigate: true,
    };
  }
  if (tType === 'VILLAGE_REQUEST') {
    return {
      label: isAdmin ? 'Xem yêu cầu duyệt Làng nghề' : 'Xem trạng thái hồ sơ Làng nghề',
      targetName: 'Đăng ký Làng nghề',
      canNavigate: true,
    };
  }
  if (tType === 'PRODUCT' && notif.target_id) {
    return {
      label: 'Xem sản phẩm thủ công',
      targetName: `Sản phẩm #${notif.target_id}`,
      canNavigate: true,
    };
  }
  if (tType === 'WORKSHOP' && notif.target_id) {
    return {
      label: 'Xem thông tin Workshop',
      targetName: `Workshop #${notif.target_id}`,
      canNavigate: true,
    };
  }
  if (tType === 'VILLAGE' && notif.target_id) {
    return {
      label: 'Khám phá Làng nghề',
      targetName: `Làng nghề #${notif.target_id}`,
      canNavigate: true,
    };
  }
  if (tType === 'STORY' && notif.target_id) {
    return {
      label: 'Đọc câu chuyện di sản',
      targetName: `Câu chuyện #${notif.target_id}`,
      canNavigate: true,
    };
  }
  if (tType === 'PROFILE' || nType === 'WELCOME' || nType === 'PASSWORD_CHANGED') {
    return {
      label: 'Đi tới Hồ sơ cá nhân',
      targetName: 'Tài khoản LocalCraft',
      canNavigate: true,
    };
  }
  return {
    label: 'Đi tới Hồ sơ cá nhân',
    targetName: 'Hệ thống LocalCraft',
    canNavigate: true,
  };
};

const formatRelativeTimeVN = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Hôm qua';
  if (diffDays < 7) return `${diffDays} ngày trước`;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const formatExactDateTimeVN = (iso?: string | null): string => {
  if (!iso) return 'Chưa rõ';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa rõ';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const getDateBucketLabel = (iso?: string | null): string => {
  if (!iso) return 'Trước đó';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Trước đó';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;
  const ts = d.getTime();

  if (ts >= startOfToday) return 'Hôm nay';
  if (ts >= startOfYesterday) return 'Hôm qua';
  if (ts >= startOfWeek) return 'Trong 7 ngày qua';
  return 'Trước đó';
};

const CategoryIcon: React.FC<{ tone: NotifCategoryMeta['tone'] }> = ({ tone }) => {
  if (tone === 'order') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    );
  }
  if (tone === 'workshop') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    );
  }
  if (tone === 'refund') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polyline points="1 4 1 10 7 10" />
        <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
      </svg>
    );
  }
  if (tone === 'alert') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
};

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  onBackToHome,
  onNavigateToExplore,
  onNavigateToVillages,
  onNavigateToProducts,
  onNavigateToWorkshops,
  onNavigateToProfile,
  onSelectBooking,
  onSelectOrder,
  onSelectVillage,
  onSelectProduct,
  onSelectWorkshop,
  onSelectStory,
  onNavigateToLogin,
  onLogout,
  isLoggedIn = false,
  currentUser = null,
}) => {
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<CategoryFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [selectedNotif, setSelectedNotif] = useState<NotificationDto | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const isAuthenticated = Boolean(isLoggedIn || getAccessToken());
  const isAdmin = Boolean(currentUser?.roles?.includes('ADMIN'));

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const loadNotifications = useCallback(
    async (silent = false) => {
      if (!getAccessToken()) {
        setNotifications([]);
        setIsLoading(false);
        return;
      }
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMsg(null);
      try {
        const res = await notificationsApi.getNotifications(150);
        if (res.success && Array.isArray(res.data)) {
          setNotifications(res.data);
        } else {
          setErrorMsg(res.message || 'Không thể tải danh sách thông báo.');
        }
      } catch {
        setErrorMsg('Không thể kết nối máy chủ để tải thông báo.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    loadNotifications(false);
  }, [loadNotifications]);

  // Sync live with Navbar SSE & manual refresh events
  useEffect(() => {
    const onIncoming = (ev: Event) => {
      const incoming = (ev as CustomEvent<NotificationDto>).detail;
      if (!incoming || !incoming.notification_id) return;
      setNotifications((prev) => {
        if (prev.some((n) => n.notification_id === incoming.notification_id)) {
          return prev;
        }
        return [incoming, ...prev];
      });
    };
    const onRefresh = () => {
      loadNotifications(true);
    };
    window.addEventListener('lc:notification-received', onIncoming);
    window.addEventListener('lc:notifications-refresh', onRefresh);
    return () => {
      window.removeEventListener('lc:notification-received', onIncoming);
      window.removeEventListener('lc:notifications-refresh', onRefresh);
    };
  }, [loadNotifications]);

  const handleNavbarSection = (section: NavbarSectionKey) => {
    if (section === 'villages') {
      onNavigateToVillages?.();
    } else if (section === 'products') {
      onNavigateToProducts?.();
    } else if (section === 'workshops') {
      onNavigateToWorkshops?.();
    } else {
      onNavigateToExplore?.('explore');
    }
  };

  const handleFooterSection = (section: FooterSectionKey) => {
    if (section === 'villages') onNavigateToVillages?.();
    else if (section === 'products') onNavigateToProducts?.();
    else if (section === 'workshops') onNavigateToWorkshops?.();
    else onNavigateToExplore?.(section);
  };

  const markSingleRead = useCallback(async (notif: NotificationDto) => {
    if (notif.is_read) return notif;
    const optimisticReadAt = new Date().toISOString();
    const updatedLocal: NotificationDto = {
      ...notif,
      is_read: true,
      read_at: notif.read_at || optimisticReadAt,
    };
    setNotifications((prev) =>
      prev.map((item) =>
        item.notification_id === notif.notification_id ? updatedLocal : item
      )
    );
    setSelectedNotif((curr) =>
      curr?.notification_id === notif.notification_id ? updatedLocal : curr
    );
    try {
      const res = await notificationsApi.markAsRead(notif.notification_id);
      if (res.success && res.data) {
        setNotifications((prev) =>
          prev.map((item) =>
            item.notification_id === notif.notification_id ? res.data! : item
          )
        );
        setSelectedNotif((curr) =>
          curr?.notification_id === notif.notification_id ? res.data! : curr
        );
      }
      window.dispatchEvent(new CustomEvent('lc:notifications-refresh'));
    } catch {
      // Keep optimistic state; next refresh reconciles
    }
    return updatedLocal;
  }, []);

  const handleOpenDetailModal = async (notif: NotificationDto) => {
    setSelectedNotif(notif);
    if (!notif.is_read) {
      await markSingleRead(notif);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) =>
        item.is_read ? item : { ...item, is_read: true, read_at: item.read_at || nowIso }
      )
    );
    setSelectedNotif((curr) =>
      curr && !curr.is_read ? { ...curr, is_read: true, read_at: curr.read_at || nowIso } : curr
    );
    try {
      const res = await notificationsApi.markAllAsRead();
      if (res.success) {
        showToast('Đã đánh dấu tất cả thông báo là đã đọc');
        window.dispatchEvent(new CustomEvent('lc:notifications-refresh'));
      }
    } catch {
      showToast('Không thể cập nhật trạng thái lúc này');
      loadNotifications(true);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleDeleteNotification = async (notif: NotificationDto, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (deletingId === notif.notification_id) return;
    setDeletingId(notif.notification_id);
    try {
      const res = await notificationsApi.deleteNotification(notif.notification_id);
      if (res.success) {
        setNotifications((prev) =>
          prev.filter((item) => item.notification_id !== notif.notification_id)
        );
        if (selectedNotif?.notification_id === notif.notification_id) {
          setSelectedNotif(null);
        }
        showToast('Đã xóa thông báo');
        window.dispatchEvent(new CustomEvent('lc:notifications-refresh'));
      } else {
        showToast(res.message || 'Không thể xóa thông báo');
      }
    } catch {
      showToast('Không thể xóa thông báo lúc này');
    } finally {
      setDeletingId(null);
    }
  };

  const handleNavigateTarget = async (notif: NotificationDto, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!notif.is_read) {
      await markSingleRead(notif);
    }
    setSelectedNotif(null);

    const tType = (notif.target_type || '').toUpperCase();
    const nType = (notif.notification_type || '').toUpperCase();
    const tId = notif.target_id ? Number(notif.target_id) : null;
    const textHint = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();
    const isWorkshopHint = textHint.includes('workshop') || textHint.includes('đặt chỗ') || textHint.includes('buổi học');

    if (tType === 'ORDER') {
      if (tId && tId > 0 && onSelectOrder) {
        onSelectOrder(tId);
      } else {
        onNavigateToProfile?.('orders');
      }
      return;
    }

    if (
      tType === 'BOOKING' ||
      tType === 'WORKSHOP_BOOKING' ||
      tType === 'WORKSHOP_SESSION' ||
      nType.startsWith('WORKSHOP_SESSION')
    ) {
      if ((tType === 'BOOKING' || tType === 'WORKSHOP_BOOKING') && tId && tId > 0 && onSelectBooking) {
        onSelectBooking(tId);
      } else {
        onNavigateToProfile?.('workshops');
      }
      return;
    }

    if (tType === 'SUPPORT_REQUEST' || nType.includes('SUPPORT')) {
      onNavigateToProfile?.('support');
      return;
    }

    if (tType === 'REVIEW' || nType.includes('REVIEW')) {
      onNavigateToProfile?.(isWorkshopHint ? 'workshops' : 'orders');
      return;
    }

    if (tType === 'REFUND' || nType === 'ADMIN_REFUND_REQUEST') {
      onNavigateToProfile?.(isAdmin ? 'profile' : isWorkshopHint ? 'workshops' : 'orders');
      return;
    }

    if (tType === 'PRODUCT' && tId && onSelectProduct) {
      onSelectProduct(tId);
      return;
    }
    if (tType === 'WORKSHOP' && tId && onSelectWorkshop) {
      onSelectWorkshop(tId);
      return;
    }
    if (tType === 'VILLAGE' && tId && onSelectVillage) {
      onSelectVillage(tId);
      return;
    }
    if (tType === 'STORY' && tId && onSelectStory) {
      onSelectStory(tId);
      return;
    }

    // VILLAGE_REQUEST, PROFILE, or system fallback
    onNavigateToProfile?.('profile');
  };

  // Counts per category
  const counts = useMemo(() => {
    const map: Record<CategoryFilter, number> = {
      ALL: notifications.length,
      UNREAD: 0,
      ORDER: 0,
      WORKSHOP: 0,
      REFUND: 0,
      ACCOUNT: 0,
    };
    for (const n of notifications) {
      if (!n.is_read) map.UNREAD += 1;
      const cat = classifyNotification(n).key;
      map[cat] += 1;
    }
    return map;
  }, [notifications]);

  const NOTIF_PAGE_SIZE = 8;

  // Filtered + searched notifications
  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (activeFilter === 'UNREAD' && n.is_read) return false;
      if (
        activeFilter !== 'ALL' &&
        activeFilter !== 'UNREAD' &&
        classifyNotification(n).key !== activeFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${n.title || ''} ${n.message || ''} ${n.notification_type || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, activeFilter, searchQuery]);

  // Reset to page 1 when filter or search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [activeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredNotifications.length / NOTIF_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedNotifications = useMemo(() => {
    const start = (safePage - 1) * NOTIF_PAGE_SIZE;
    return filteredNotifications.slice(start, start + NOTIF_PAGE_SIZE);
  }, [filteredNotifications, safePage]);

  // Group current page items by date bucket preserving chronological order
  const groupedNotifications = useMemo(() => {
    const order = ['Hôm nay', 'Hôm qua', 'Trong 7 ngày qua', 'Trước đó'];
    const buckets: Record<string, NotificationDto[]> = {};
    for (const n of paginatedNotifications) {
      const label = getDateBucketLabel(n.created_at);
      if (!buckets[label]) buckets[label] = [];
      buckets[label].push(n);
    }
    return order
      .filter((label) => buckets[label] && buckets[label].length > 0)
      .map((label) => ({ label, items: buckets[label] }));
  }, [paginatedNotifications]);

  const filterTabs: Array<{ key: CategoryFilter; label: string; count: number }> = [
    { key: 'ALL', label: 'Tất cả', count: counts.ALL },
    { key: 'UNREAD', label: 'Chưa đọc', count: counts.UNREAD },
    { key: 'ORDER', label: 'Đơn hàng', count: counts.ORDER },
    { key: 'WORKSHOP', label: 'Workshop', count: counts.WORKSHOP },
    { key: 'REFUND', label: 'Hoàn tiền', count: counts.REFUND },
    { key: 'ACCOUNT', label: 'Tài khoản', count: counts.ACCOUNT },
  ];

  const selectedMeta = selectedNotif ? classifyNotification(selectedNotif) : null;
  const selectedNav = selectedNotif ? getTargetNavigationInfo(selectedNotif, isAdmin) : null;

  return (
    <div className="notif-page">
      {toastMsg && (
        <div className="notif-toast" role="status">
          <span>🌿</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Synchronized Shared Header */}
      <Navbar
        isLanding={false}
        activeNav={null}
        isLoggedIn={isLoggedIn}
        currentUser={currentUser}
        onBackToHome={onBackToHome}
        onOpenExplore={() => onNavigateToExplore?.('explore')}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={() => onNavigateToProfile?.('profile')}
        onLogout={onLogout}
        onOpenSearch={() => onNavigateToProducts?.()}
        onNavigateSection={handleNavbarSection}
      />

      <main className="notif-main">
        <div className="notif-container">
          {/* 1. Breadcrumb */}
          <nav className="notif-breadcrumb" aria-label="Đường dẫn">
            <button type="button" className="notif-crumb-btn" onClick={onBackToHome}>
              Trang chủ
            </button>
            <span>›</span>
            <span className="notif-crumb-current">Thông báo</span>
          </nav>

          {/* 2. Editorial Hero Header Card */}
          <header className="notif-hero">
            <div className="notif-hero-left">
              <div className="notif-eyebrow">
                <span className="notif-eyebrow-dot" />
                <span>TRUNG TÂM THÔNG BÁO LOCALCRAFT</span>
              </div>
              <div className="notif-title-row">
                <h1 className="notif-title">Thông báo của bạn</h1>
                {counts.UNREAD > 0 && (
                  <span className="notif-unread-pill">{counts.UNREAD} chưa đọc</span>
                )}
              </div>
              <p className="notif-subtitle">
                Theo dõi cập nhật đơn hàng thủ công, xác nhận lịch Workshop, tiến trình hoàn tiền và bảo mật tài khoản theo thời gian thực.
              </p>
            </div>

            {isAuthenticated && (
              <div className="notif-hero-right">
                <div className="notif-summary-stats">
                  <div className="notif-stat-item">
                    <span className="notif-stat-num">{counts.ALL}</span>
                    <span className="notif-stat-lbl">Tổng số</span>
                  </div>
                  <div className="notif-stat-divider" />
                  <div className="notif-stat-item accent">
                    <span className="notif-stat-num">{counts.UNREAD}</span>
                    <span className="notif-stat-lbl">Chưa đọc</span>
                  </div>
                  <div className="notif-stat-divider" />
                  <div className="notif-stat-item">
                    <span className="notif-stat-num">{counts.ALL - counts.UNREAD}</span>
                    <span className="notif-stat-lbl">Đã đọc</span>
                  </div>
                </div>

                <div className="notif-hero-actions">
                  <button
                    type="button"
                    className="notif-btn ghost"
                    disabled={isRefreshing}
                    onClick={() => loadNotifications(true)}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      className={isRefreshing ? 'notif-spin' : ''}
                    >
                      <polyline points="23 4 23 10 17 10" />
                      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                    </svg>
                    <span>{isRefreshing ? 'Đang tải...' : 'Làm mới'}</span>
                  </button>

                  <button
                    type="button"
                    className="notif-btn primary"
                    disabled={counts.UNREAD === 0 || markingAll}
                    onClick={handleMarkAllRead}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>{markingAll ? 'Đang xử lý...' : 'Đánh dấu tất cả đã đọc'}</span>
                  </button>
                </div>
              </div>
            )}
          </header>

          {/* 3. Auth Gate / Content States */}
          {!isAuthenticated ? (
            <section className="notif-empty-card">
              <div className="notif-empty-icon">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
              <h2 className="notif-empty-title">Đăng nhập để xem thông báo</h2>
              <p className="notif-empty-desc">
                Đăng nhập tài khoản LocalCraft để nhận cập nhật đơn hàng, vé điện tử Workshop và trạng thái hoàn tiền của riêng bạn.
              </p>
              <div className="notif-empty-actions">
                <button type="button" className="notif-btn primary" onClick={onNavigateToLogin}>
                  Đăng nhập ngay
                </button>
                <button type="button" className="notif-btn ghost" onClick={onBackToHome}>
                  Về trang chủ
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* 4. Filter Tabs & Search Bar */}
              <section className="notif-toolbar" aria-label="Bộ lọc thông báo">
                <div className="notif-filter-tabs" role="tablist">
                  {filterTabs.map((tab) => {
                    const isActive = activeFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`notif-filter-tab ${isActive ? 'active' : ''}`}
                        onClick={() => setActiveFilter(tab.key)}
                      >
                        <span>{tab.label}</span>
                        <span className={`notif-tab-count ${tab.key === 'UNREAD' && tab.count > 0 ? 'urgent' : ''}`}>
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="notif-search-box">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm mã đơn, workshop, nội dung..."
                    aria-label="Tìm kiếm thông báo"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="notif-search-clear"
                      onClick={() => setSearchQuery('')}
                      aria-label="Xóa từ khóa"
                    >
                      ×
                    </button>
                  )}
                </div>
              </section>

              {/* 5. Error Banner */}
              {errorMsg && (
                <div className="notif-error-banner" role="alert">
                  <span>{errorMsg}</span>
                  <button type="button" onClick={() => loadNotifications(false)}>
                    Thử lại
                  </button>
                </div>
              )}

              {/* 6. Notification List */}
              {isLoading ? (
                <div className="notif-skeleton-list" aria-busy="true">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="notif-skeleton-card">
                      <div className="notif-skel-avatar" />
                      <div className="notif-skel-body">
                        <div className="notif-skel-line short" />
                        <div className="notif-skel-line medium" />
                        <div className="notif-skel-line long" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredNotifications.length === 0 ? (
                <section className="notif-empty-card">
                  <div className="notif-empty-icon">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </div>
                  <h2 className="notif-empty-title">
                    {notifications.length === 0
                      ? 'Bạn chưa có thông báo nào'
                      : 'Không tìm thấy thông báo phù hợp'}
                  </h2>
                  <p className="notif-empty-desc">
                    {notifications.length === 0
                      ? 'Khi bạn đặt hàng thủ công, đăng ký trải nghiệm Workshop hoặc gửi yêu cầu hoàn tiền, mọi cập nhật sẽ hiển thị tại đây.'
                      : 'Thử chuyển sang mục "Tất cả" hoặc thay đổi từ khóa tìm kiếm để xem thêm thông báo.'}
                  </p>
                  <div className="notif-empty-actions">
                    {notifications.length > 0 ? (
                      <button
                        type="button"
                        className="notif-btn primary"
                        onClick={() => {
                          setActiveFilter('ALL');
                          setSearchQuery('');
                        }}
                      >
                        Xem tất cả thông báo
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="notif-btn primary"
                          onClick={() => onNavigateToWorkshops?.()}
                        >
                          Khám phá Workshop
                        </button>
                        <button
                          type="button"
                          className="notif-btn ghost"
                          onClick={() => onNavigateToProducts?.()}
                        >
                          Xem sản phẩm thủ công
                        </button>
                      </>
                    )}
                  </div>
                </section>
              ) : (
                <div className="notif-groups">
                  {groupedNotifications.map((group) => (
                    <section key={group.label} className="notif-group">
                      <div className="notif-group-header">
                        <span className="notif-group-title">{group.label}</span>
                        <span className="notif-group-line" />
                        <span className="notif-group-count">{group.items.length} thông báo</span>
                      </div>

                      <div className="notif-card-stack">
                        {group.items.map((notif) => {
                          const meta = classifyNotification(notif);
                          const navInfo = getTargetNavigationInfo(notif, isAdmin);
                          return (
                            <article
                              key={notif.notification_id}
                              className={`notif-card ${notif.is_read ? 'is-read' : 'is-unread'}`}
                              onClick={() => handleOpenDetailModal(notif)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleOpenDetailModal(notif);
                                }
                              }}
                            >
                              <div className={`notif-icon-wrap tone-${meta.tone}`}>
                                <CategoryIcon tone={meta.tone} />
                              </div>

                              <div className="notif-card-body">
                                <div className="notif-card-meta-row">
                                  <span className={`notif-cat-chip tone-${meta.tone}`}>
                                    {meta.label}
                                  </span>
                                  <span className="notif-type-text">{meta.typeLabel}</span>
                                  <span className="notif-dot-sep">·</span>
                                  <time
                                    className="notif-time-text"
                                    dateTime={notif.created_at}
                                    title={formatExactDateTimeVN(notif.created_at)}
                                  >
                                    {formatRelativeTimeVN(notif.created_at)}
                                  </time>
                                  {!notif.is_read && (
                                    <span className="notif-new-badge">Mới</span>
                                  )}
                                </div>

                                <h3 className="notif-card-title">{notif.title}</h3>
                                <p className="notif-card-message">{notif.message}</p>

                                <div className="notif-card-footer">
                                  <button
                                    type="button"
                                    className="notif-inline-link"
                                    onClick={(e) => handleNavigateTarget(notif, e)}
                                  >
                                    <span>{navInfo.label}</span>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                                      <line x1="5" y1="12" x2="19" y2="12" />
                                      <polyline points="12 5 19 12 12 19" />
                                    </svg>
                                  </button>

                                  <div className="notif-card-tools">
                                    {!notif.is_read && (
                                      <button
                                        type="button"
                                        className="notif-tool-btn"
                                        title="Đánh dấu đã đọc"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          markSingleRead(notif);
                                        }}
                                      >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                        <span>Đã đọc</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="notif-tool-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenDetailModal(notif);
                                      }}
                                    >
                                      <span>Chi tiết</span>
                                    </button>
                                    <button
                                      type="button"
                                      className="notif-tool-btn danger"
                                      title="Xóa thông báo"
                                      disabled={deletingId === notif.notification_id}
                                      onClick={(e) => handleDeleteNotification(notif, e)}
                                      aria-label="Xóa thông báo"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                                        <polyline points="3 6 5 6 21 6" />
                                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                        <path d="M10 11v6" />
                                        <path d="M14 11v6" />
                                      </svg>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                  <Pagination
                    currentPage={safePage}
                    totalItems={filteredNotifications.length}
                    pageSize={NOTIF_PAGE_SIZE}
                    itemLabel="thông báo"
                    onPageChange={(page) => {
                      setCurrentPage(page);
                      window.scrollTo({ top: 180, behavior: 'smooth' });
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Notification Detail Modal */}
      <Modal
        isOpen={Boolean(selectedNotif)}
        onClose={() => setSelectedNotif(null)}
        title="Chi tiết thông báo"
        maxWidth="600px"
      >
        {selectedNotif && selectedMeta && selectedNav && (
          <div className="notif-modal-content">
            {/* Top Status & Category Header */}
            <div className="notif-modal-hero">
              <div className={`notif-icon-wrap lg tone-${selectedMeta.tone}`}>
                <CategoryIcon tone={selectedMeta.tone} />
              </div>
              <div className="notif-modal-hero-info">
                <div className="notif-modal-badges">
                  <span className={`notif-cat-chip tone-${selectedMeta.tone}`}>
                    {selectedMeta.label}
                  </span>
                  <span className="notif-modal-type-chip">{selectedMeta.typeLabel}</span>
                  <span className={`notif-read-pill ${selectedNotif.is_read ? 'read' : 'unread'}`}>
                    {selectedNotif.is_read ? '✓ Đã đọc' : 'Chưa đọc'}
                  </span>
                </div>
                <h3 className="notif-modal-title">{selectedNotif.title}</h3>
              </div>
            </div>

            {/* Full Message Reading Surface */}
            <div className="notif-modal-message-box">
              <div className="notif-modal-box-label">Nội dung chi tiết</div>
              <p className="notif-modal-message-text">{selectedNotif.message}</p>
            </div>

            {/* Metadata Grid */}
            <div className="notif-modal-meta-grid">
              <div className="notif-modal-meta-item">
                <span className="notif-modal-meta-lbl">Thời gian gửi</span>
                <strong>{formatExactDateTimeVN(selectedNotif.created_at)}</strong>
              </div>
              <div className="notif-modal-meta-item">
                <span className="notif-modal-meta-lbl">Trạng thái đọc</span>
                <strong>
                  {selectedNotif.is_read
                    ? selectedNotif.read_at
                      ? `Đã đọc (${formatExactDateTimeVN(selectedNotif.read_at)})`
                      : 'Đã đọc'
                    : 'Chưa đọc'}
                </strong>
              </div>
              <div className="notif-modal-meta-item">
                <span className="notif-modal-meta-lbl">Liên kết liên quan</span>
                <strong>{selectedNav.targetName}</strong>
              </div>
              <div className="notif-modal-meta-item">
                <span className="notif-modal-meta-lbl">Mã thông báo</span>
                <strong>#TB-{selectedNotif.notification_id}</strong>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="notif-modal-footer">
              <button
                type="button"
                className="notif-btn danger-ghost"
                disabled={deletingId === selectedNotif.notification_id}
                onClick={() => handleDeleteNotification(selectedNotif)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                </svg>
                <span>{deletingId === selectedNotif.notification_id ? 'Đang xóa...' : 'Xóa thông báo'}</span>
              </button>

              <div className="notif-modal-footer-right">
                <button
                  type="button"
                  className="notif-btn ghost"
                  onClick={() => setSelectedNotif(null)}
                >
                  Đóng
                </button>
                {selectedNav.canNavigate && (
                  <button
                    type="button"
                    className="notif-btn primary"
                    onClick={() => handleNavigateTarget(selectedNotif)}
                  >
                    <span>{selectedNav.label}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Synchronized Shared Footer */}
      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={handleFooterSection}
      />

      <FloatingActionBubbles />
    </div>
  );
};

export default NotificationsPage;
