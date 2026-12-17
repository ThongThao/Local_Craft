import React, { useState, useRef, useEffect, useMemo } from 'react';
import Navbar from '@/components/layout/Navbar';
import Footer, { FooterSectionKey } from '@/components/layout/Footer';
import FloatingActionBubbles from '@/components/ui/FloatingActionBubbles';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import VnAddressFields from '@/components/ui/VnAddressSelector';
import {
  fetchVnProvinces,
  fetchVnWards,
  formatVnFullAddress,
  parseVnAddressString,
} from '@/services/api/vnAddress';
import WorkshopBookingHistoryTab from './WorkshopBookingHistoryTab';
import OrderHistoryTab from './OrderHistoryTab';
import PreferencesTab from './PreferencesTab';
import FavoritesTab from './FavoritesTab';
import SupportRequestsTab from './SupportRequestsTab';
import {
  authApi,
  uploadApi,
  bookingsApi,
  ordersApi,
  paymentsApi,
  recommendationsApi,
  supportApi,
  BookingDto,
  OrderDto,
  RefundDto,
  CancelWithRefundPayload,
  FavoriteItemDto,
  UserPreferencesDto,
  SupportRequestCategory,
  SupportRequestDto,
} from '@/services/api';

export type ProfileTab = 'profile' | 'workshops' | 'orders' | 'favorites' | 'preferences' | 'support';

interface ProfilePageProps {
  onBackToHome?: () => void;
  onNavigateToLogin?: () => void;
  onChangePassword?: () => void;
  onExploreWorkshops?: () => void;
  onSelectBooking?: (bookingId: number) => void;
  onSelectOrder?: (orderId: number) => void;
  onSelectVillage?: (slugOrId: string | number) => void;
  onSelectProduct?: (slugOrId: string | number) => void;
  onSelectWorkshop?: (slugOrId: string | number) => void;
  onSelectStory?: (storyId: number) => void;
  onProfileUpdated?: (user: { email: string; fullName?: string; avatarUrl?: string; roles?: string[] }) => void;
  onNavigateToExplore?: (section?: FooterSectionKey) => void;
  userEmail?: string;
  userFullName?: string;
  initialTab?: ProfileTab;
}

const formatCurrency = (val?: string | number | null): string => {
  if (val === undefined || val === null || val === '') return '0 đ';
  const num = Number(val);
  if (Number.isNaN(num)) return '0 đ';
  return `${Math.round(num).toLocaleString('vi-VN')} đ`;
};

const formatDateTime = (val?: string | null): string => {
  if (!val) return 'Chưa có';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Chưa có';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatMonthYear = (val?: string | null): string => {
  if (!val) return 'Chưa có';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Chưa có';
  return d.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });
};

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
};

const getRoleLabel = (roles: string[]): string => {
  if (roles.includes('ADMIN')) return 'Quản trị viên hệ thống';
  if (roles.includes('CRAFT_VILLAGE')) return 'Quản lý làng nghề';
  if (roles.includes('TOURIST')) return 'Khách du lịch trải nghiệm';
  return 'Chưa có';
};

export const ProfilePage: React.FC<ProfilePageProps> = ({
  onBackToHome,
  onNavigateToLogin,
  onExploreWorkshops,
  onSelectBooking,
  onSelectOrder,
  onSelectVillage,
  onSelectProduct,
  onSelectWorkshop,
  onSelectStory,
  onProfileUpdated,
  onNavigateToExplore,
  userEmail,
  userFullName,
  initialTab = 'profile',
}) => {
  // Navigation tabs
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Form states (Synchronized with backend DB)
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [birthDate, setBirthDate] = useState<string>('');
  const [gender, setGender] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [addrProvince, setAddrProvince] = useState<string>('');
  const [addrWard, setAddrWard] = useState<string>('');
  const [addrDetail, setAddrDetail] = useState<string>('');
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [roles, setRoles] = useState<string[]>([]);

  // Admin Refund requests management
  const [adminRefunds, setAdminRefunds] = useState<RefundDto[]>([]);
  const [adminRefundFilter, setAdminRefundFilter] = useState<'PENDING' | 'ALL'>('PENDING');
  const [adminRefundPage, setAdminRefundPage] = useState<number>(1);
  const [reviewingRefund, setReviewingRefund] = useState<RefundDto | null>(null);
  const [refundReviewStatus, setRefundReviewStatus] = useState<'COMPLETED' | 'PROCESSING' | 'REJECTED'>('COMPLETED');
  const [refundAdminNote, setRefundAdminNote] = useState<string>('');
  const [isReviewingRefund, setIsReviewingRefund] = useState<boolean>(false);
  const [createdAt, setCreatedAt] = useState<string>('');
  const [emailVerifiedAt, setEmailVerifiedAt] = useState<string>('');
  const [passwordChangedAt, setPasswordChangedAt] = useState<string>('');
  const [lastLogin, setLastLogin] = useState<string>('');
  const [managedVillageId, setManagedVillageId] = useState<number | null>(null);
  const [managedVillageStatus, setManagedVillageStatus] = useState<string | null>(null);

  // Subtab data from backend
  const [bookingsList, setBookingsList] = useState<BookingDto[]>([]);
  const [ordersList, setOrdersList] = useState<OrderDto[]>([]);
  const [favoritesList, setFavoritesList] = useState<FavoriteItemDto[]>([]);
  const [preferences, setPreferences] = useState<UserPreferencesDto | null>(null);
  const [supportRequests, setSupportRequests] = useState<SupportRequestDto[]>([]);
  const [supportInitialCategory, setSupportInitialCategory] = useState<SupportRequestCategory>('EMAIL_CHANGE');

  // Loading & action states
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);
  const [isLoadingTab, setIsLoadingTab] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [cancellingBookingId, setCancellingBookingId] = useState<number | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<number | null>(null);
  const [removingFavoriteId, setRemovingFavoriteId] = useState<number | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Authenticated Change Password Modal state
  const [changePwOpen, setChangePwOpen] = useState<boolean>(false);
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [isChangingPw, setIsChangingPw] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const applyPreferencesToForm = (pref: UserPreferencesDto | null) => {
    setPreferences(pref);
  };

  const applyUserToState = (u: {
    full_name?: string | null;
    email?: string | null;
    phone?: string | null;
    birth_date?: string | null;
    gender?: string | null;
    address?: string | null;
    avatar_url?: string | null;
    roles?: string[] | null;
    managed_village_id?: number | null;
    managed_village_status?: string | null;
    created_at?: string | null;
    email_verified_at?: string | null;
    password_changed_at?: string | null;
    last_login?: string | null;
  }) => {
    setFullName(u.full_name || '');
    setEmail(u.email || '');
    setPhone(u.phone || '');
    setBirthDate(u.birth_date || '');
    setGender(u.gender || '');
    const savedAddress = u.address || '';
    setAddress(savedAddress);
    setAddrDetail(savedAddress);
    setAddrProvince('');
    setAddrWard('');
    if (savedAddress.trim()) {
      Promise.all([fetchVnProvinces(), fetchVnWards()])
        .then(([provs, wards]) => {
          const parsed = parseVnAddressString(savedAddress, provs, wards);
          if (parsed.province) {
            setAddrProvince(parsed.province);
            setAddrWard(parsed.ward);
            setAddrDetail(parsed.detail || savedAddress);
          }
        })
        .catch(() => {});
    }
    setAvatarUrl(u.avatar_url || '');
    setRoles(Array.isArray(u.roles) ? u.roles : []);
    setManagedVillageId(u.managed_village_id ?? null);
    setManagedVillageStatus(u.managed_village_status ?? null);
    setCreatedAt(u.created_at || '');
    setEmailVerifiedAt(u.email_verified_at || '');
    setPasswordChangedAt(u.password_changed_at || '');
    setLastLogin(u.last_login || '');
  };

  // Load all user profile & activity data from backend DB on mount
  useEffect(() => {
    let isMounted = true;
    setIsLoadingInitial(true);

    Promise.allSettled([
      authApi.getMe(),
      bookingsApi.getMyBookings(),
      ordersApi.getMyOrders(),
      recommendationsApi.getFavorites(),
      recommendationsApi.getUserPreferences(),
      supportApi.getMyRequests(),
    ])
      .then(([meRes, bookingsRes, ordersRes, favoritesRes, prefsRes, supportRes]) => {
        if (!isMounted) return;

        if (meRes.status === 'fulfilled' && meRes.value.success && meRes.value.data) {
          applyUserToState(meRes.value.data);
          if (Array.isArray(meRes.value.data.roles) && meRes.value.data.roles.includes('ADMIN')) {
            paymentsApi
              .getRefunds()
              .then((rr) => {
                if (isMounted && rr.success && Array.isArray(rr.data)) {
                  setAdminRefunds(rr.data);
                }
              })
              .catch(() => {});
          }
        }

        if (bookingsRes.status === 'fulfilled' && bookingsRes.value.success) {
          setBookingsList(Array.isArray(bookingsRes.value.data) ? bookingsRes.value.data : []);
        } else {
          setBookingsList([]);
        }

        if (ordersRes.status === 'fulfilled' && ordersRes.value.success) {
          setOrdersList(Array.isArray(ordersRes.value.data) ? ordersRes.value.data : []);
        } else {
          setOrdersList([]);
        }

        if (favoritesRes.status === 'fulfilled' && favoritesRes.value.success) {
          setFavoritesList(Array.isArray(favoritesRes.value.data) ? favoritesRes.value.data : []);
        } else {
          setFavoritesList([]);
        }

        if (prefsRes.status === 'fulfilled' && prefsRes.value.success && prefsRes.value.data) {
          applyPreferencesToForm(prefsRes.value.data);
        } else {
          applyPreferencesToForm(null);
        }

        if (supportRes.status === 'fulfilled' && supportRes.value.success) {
          setSupportRequests(Array.isArray(supportRes.value.data) ? supportRes.value.data : []);
        } else {
          setSupportRequests([]);
        }
      })
      .finally(() => {
        if (isMounted) setIsLoadingInitial(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Listen to Navbar realtime notification tab-switch events
  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<{ tab?: ProfileTab }>;
      const targetTab = custom.detail?.tab;
      if (targetTab) {
        handleTabChange(targetTab);
      }
    };
    window.addEventListener('lc:open-profile-tab', handler);
    return () => window.removeEventListener('lc:open-profile-tab', handler);
  }, []);

  // Compute real activity stats ONLY from verified/completed activities
  const activeBookingsCount = useMemo(
    () =>
      bookingsList.filter(
        (b) => b.status === 'CONFIRMED' || b.status === 'CHECKED_IN'
      ).length,
    [bookingsList]
  );

  const activeOrdersCount = useMemo(
    () =>
      ordersList.filter(
        (o) => o.status === 'COMPLETED'
      ).length,
    [ordersList]
  );

  // Handle avatar upload to Cloudinary
  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      showToast('Kích thước ảnh vượt quá 10MB. Vui lòng chọn ảnh nhỏ hơn.');
      return;
    }

    const previousAvatar = avatarUrl;
    const tempUrl = URL.createObjectURL(file);
    setAvatarUrl(tempUrl);
    setIsUploadingAvatar(true);
    showToast('Đang tải ảnh lên Cloudinary...');

    try {
      const res = await uploadApi.uploadImage(file, 'localcraft/avatars');
      if (res.success && res.data?.secure_url) {
        setAvatarUrl(res.data.secure_url);
        showToast('Tải ảnh lên thành công! Bấm "Lưu thay đổi" để cập nhật tài khoản.');
      } else {
        setAvatarUrl(previousAvatar);
        showToast(res.message || 'Tải ảnh thất bại. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setAvatarUrl(previousAvatar);
      showToast(err.message || 'Lỗi khi tải ảnh lên Cloudinary.');
    } finally {
      URL.revokeObjectURL(tempUrl);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setIsUploadingAvatar(false);
    }
  };

  // Handle Cancel / Reset to DB values
  const handleCancel = () => {
    authApi
      .getMe()
      .then((res) => {
        if (res.success && res.data) {
          applyUserToState(res.data);
          showToast('Đã khôi phục thông tin từ hệ thống.');
        }
      })
      .catch(() => {
        showToast('Không thể tải lại thông tin từ máy chủ.');
      });
  };

  // Handle Save to backend DB
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploadingAvatar) {
      showToast('Ảnh đại diện đang được tải lên, vui lòng đợi vài giây rồi bấm lưu.');
      return;
    }
    if (!fullName.trim()) {
      showToast('Vui lòng nhập họ và tên (*).');
      return;
    }
    if (phone.trim()) {
      const cleanedPhone = phone.trim().replace(/[\s\-\.]/g, '');
      if (!/^[0-9+]{9,15}$/.test(cleanedPhone)) {
        showToast('Số điện thoại không hợp lệ (cần 9–15 chữ số).');
        return;
      }
    }

    const safeAvatarUrl =
      avatarUrl && (avatarUrl.startsWith('http://') || avatarUrl.startsWith('https://'))
        ? avatarUrl
        : null;

    setIsSaving(true);
    try {
      const res = await authApi.updateMe({
        full_name: fullName.trim(),
        phone: phone.trim() || null,
        birth_date: birthDate || null,
        gender: (gender as 'MALE' | 'FEMALE' | 'OTHER') || null,
        address: address.trim() || null,
        avatar_url: safeAvatarUrl,
      });
      if (res.success && res.data) {
        applyUserToState(res.data);
        onProfileUpdated?.({
          email: res.data.email,
          fullName: res.data.full_name,
          avatarUrl: res.data.avatar_url || undefined,
          roles: res.data.roles || [],
        });
      }
      showToast('Cập nhật thông tin tài khoản thành công!');
    } catch (err: any) {
      showToast(err.message || 'Cập nhật thông tin thất bại. Vui lòng thử lại.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      showToast('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.');
      return;
    }
    if (newPassword.length < 8) {
      showToast('Mật khẩu mới cần tối thiểu 8 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      showToast('Mật khẩu xác nhận không khớp.');
      return;
    }
    setIsChangingPw(true);
    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (res.success) {
        const changedAt = (res.data as any)?.password_changed_at || new Date().toISOString();
        setPasswordChangedAt(changedAt);
        showToast('Đổi mật khẩu thành công!');
        setChangePwOpen(false);
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.');
    } finally {
      setIsChangingPw(false);
    }
  };

  const handleCancelBooking = async (bookingId: number, payload?: CancelWithRefundPayload) => {
    setCancellingBookingId(bookingId);
    try {
      const res = await bookingsApi.cancelBooking(bookingId, payload);
      if (res.success && res.data) {
        setBookingsList((prev) =>
          prev.map((b) => (b.booking_id === bookingId ? res.data : b))
        );
        showToast(
          payload
            ? 'Đã hủy workshop và gửi yêu cầu hoàn tiền đến Quản trị viên.'
            : 'Hủy đơn đăng ký workshop thành công.'
        );
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể hủy đơn đăng ký workshop.');
      throw err;
    } finally {
      setCancellingBookingId(null);
    }
  };

  const handleCancelOrder = async (orderId: number, payload?: CancelWithRefundPayload) => {
    setCancellingOrderId(orderId);
    try {
      const res = await ordersApi.cancelOrder(orderId, payload);
      if (res.success && res.data) {
        setOrdersList((prev) =>
          prev.map((o) => (o.order_id === orderId ? res.data : o))
        );
        showToast(
          payload
            ? 'Đã hủy đơn hàng và gửi yêu cầu hoàn tiền đến Quản trị viên.'
            : 'Đã hủy đơn hàng và hoàn tồn kho thành công.'
        );
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể hủy đơn hàng này.');
      throw err;
    } finally {
      setCancellingOrderId(null);
    }
  };

  const handleConfirmReceived = async (orderId: number) => {
    try {
      const res = await ordersApi.confirmReceived(orderId);
      if (res.success && res.data) {
        setOrdersList((prev) =>
          prev.map((o) => (o.order_id === orderId ? res.data : o))
        );
        showToast('Cảm ơn bạn đã xác nhận đã nhận tác phẩm!');
      } else {
        showToast(res.message || 'Không thể xác nhận nhận hàng lúc này.');
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể xác nhận nhận hàng.');
    }
  };

  const handleSubmitRefundReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingRefund) return;
    if (refundReviewStatus === 'REJECTED' && !refundAdminNote.trim()) {
      showToast('Vui lòng nhập lý do từ chối hoàn tiền để thông báo cho khách hàng.');
      return;
    }
    setIsReviewingRefund(true);
    try {
      const res = await paymentsApi.reviewRefund(reviewingRefund.refund_id, {
        status: refundReviewStatus,
        admin_note: refundAdminNote.trim() || undefined,
      });
      if (res.success && res.data) {
        setAdminRefunds((prev) =>
          prev.map((rf) => (rf.refund_id === reviewingRefund.refund_id ? res.data : rf))
        );
        setReviewingRefund(null);
        setRefundAdminNote('');
        showToast(
          refundReviewStatus === 'COMPLETED'
            ? 'Đã xác nhận hoàn tiền thành công và gửi thông báo realtime tới khách hàng!'
            : refundReviewStatus === 'REJECTED'
            ? 'Đã từ chối yêu cầu hoàn tiền và thông báo cho khách hàng.'
            : 'Đã cập nhật trạng thái xử lý yêu cầu hoàn tiền.'
        );
      } else {
        showToast(res.message || 'Không thể cập nhật yêu cầu hoàn tiền.');
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể xử lý yêu cầu hoàn tiền.');
    } finally {
      setIsReviewingRefund(false);
    }
  };

  const handleRemoveFavorite = async (item: FavoriteItemDto) => {
    setRemovingFavoriteId(item.favorite_id);
    try {
      const res = await recommendationsApi.toggleFavorite(item.target_type, item.target_id);
      if (res.success) {
        setFavoritesList((prev) => prev.filter((f) => f.favorite_id !== item.favorite_id));
        showToast('Đã bỏ lưu khỏi bộ sưu tập yêu thích.');
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể cập nhật bộ sưu tập yêu thích.');
    } finally {
      setRemovingFavoriteId(null);
    }
  };

  const handleTabChange = async (tab: ProfileTab) => {
    setActiveTab(tab);
    if (tab === 'profile') return;

    setIsLoadingTab(true);
    try {
      if (tab === 'workshops') {
        const res = await bookingsApi.getMyBookings();
        setBookingsList(Array.isArray(res.data) ? res.data : []);
      } else if (tab === 'orders') {
        const res = await ordersApi.getMyOrders();
        setOrdersList(Array.isArray(res.data) ? res.data : []);
      } else if (tab === 'favorites') {
        const res = await recommendationsApi.getFavorites();
        setFavoritesList(Array.isArray(res.data) ? res.data : []);
      } else if (tab === 'preferences') {
        const res = await recommendationsApi.getUserPreferences();
        applyPreferencesToForm(res.data || null);
      } else if (tab === 'support') {
        const res = await supportApi.getMyRequests();
        setSupportRequests(Array.isArray(res.data) ? res.data : []);
      }
    } catch (err: any) {
      showToast(err.message || 'Không thể tải dữ liệu từ máy chủ.');
    } finally {
      setIsLoadingTab(false);
    }
  };

  const displayEmail = email || userEmail || '';
  const displayName = fullName || userFullName || '';

  return (
    <div className="profile-page-canvas">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="toast-container">
          <span>🌿</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Ambient background glows */}
      <div className="profile-ambient-orb-1" />
      <div className="profile-ambient-orb-2" />

      {/* Navigation Header */}
      <Navbar
        isLanding={false}
        onBackToHome={onBackToHome}
        onOpenLogin={onNavigateToLogin}
        onOpenProfile={(subTab) => {
          if (subTab) handleTabChange(subTab);
        }}
        onLogout={onNavigateToLogin}
        onOpenExplore={() => (onNavigateToExplore ? onNavigateToExplore('explore') : onExploreWorkshops?.())}
        onNavigateSection={(section) => onNavigateToExplore?.(section)}
        onOpenSearch={() => onNavigateToExplore?.('explore')}
        isLoggedIn={true}
        currentUser={{
          email: displayEmail,
          fullName: displayName,
          avatarUrl: avatarUrl || undefined,
          roles,
          managedVillageId,
          managedVillageStatus,
        }}
      />

      {/* Main Content */}
      <main className="profile-main-wrapper">
        {/* Master Two-Column Grid: Left Navigation Sidebar + Right Tab Workspace */}
        <div className="profile-master-grid">
          {/* ================= LEFT NAVIGATION SIDEBAR ================= */}
          <aside className="profile-nav-sidebar" aria-label="Điều hướng hồ sơ">
            <div className="profile-nav-heading">Tài khoản của bạn</div>
            <nav className="profile-subtabs-bar">
              <button
                type="button"
                onClick={() => handleTabChange('profile')}
                className={`profile-tab-item ${activeTab === 'profile' ? 'active' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <span className="profile-tab-label">Hồ sơ cá nhân</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('workshops')}
                className={`profile-tab-item ${activeTab === 'workshops' ? 'active' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <span className="profile-tab-label">Lịch sử đặt workshop</span>
                <span className="profile-tab-badge">{bookingsList.length}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('orders')}
                className={`profile-tab-item ${activeTab === 'orders' ? 'active' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
                <span className="profile-tab-label">Đơn hàng tác phẩm</span>
                <span className="profile-tab-badge">{ordersList.length}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('favorites')}
                className={`profile-tab-item ${activeTab === 'favorites' ? 'active' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
                <span className="profile-tab-label">Bộ sưu tập yêu thích</span>
                <span className="profile-tab-badge">{favoritesList.length}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('preferences')}
                className={`profile-tab-item ${activeTab === 'preferences' ? 'active' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                <span className="profile-tab-label">Cá nhân hóa</span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('support')}
                className={`profile-tab-item ${activeTab === 'support' ? 'active' : ''}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  <line x1="9" y1="9" x2="15" y2="9" />
                  <line x1="9" y1="13" x2="13" y2="13" />
                </svg>
                <span className="profile-tab-label">Yêu cầu hỗ trợ</span>
                {supportRequests.length > 0 && (
                  <span className="profile-tab-badge">{supportRequests.length}</span>
                )}
              </button>

              {roles.includes('CRAFT_VILLAGE') && (
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('lc:navigate-village-onboarding'))
                  }
                  className="profile-tab-item"
                  style={{
                    marginTop: 6,
                    background: 'rgba(152, 70, 40, 0.08)',
                    color: '#984628',
                    fontWeight: 700,
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                  <span className="profile-tab-label">
                    {managedVillageId ? 'Hồ sơ Làng nghề' : 'Khởi tạo Làng nghề'}
                  </span>
                </button>
              )}
            </nav>
          </aside>

          {/* ================= RIGHT COLUMN ================= */}
          <section className="profile-content-column">
            {activeTab === 'profile' && (
              <>
                {/* Profile Identity & Avatar Hero Banner (Only on Hồ sơ cá nhân tab) */}
                <div className="profile-overview-banner">
                  <div className="profile-overview-left">
                    <div className="profile-overview-avatar-col">
                      <div className="profile-avatar-wrapper compact">
                        <div className="profile-avatar-img-box compact">
                          {avatarUrl ? (
                            <img
                              src={avatarUrl}
                              alt={fullName || 'Ảnh đại diện'}
                              className="profile-avatar-img"
                            />
                          ) : (
                            <div className="profile-avatar-initials" aria-label="Chưa có ảnh đại diện">
                              {getInitials(fullName)}
                            </div>
                          )}
                        </div>

                        <div
                          onClick={() => fileInputRef.current?.click()}
                          className="profile-avatar-edit-badge"
                          title="Thay đổi ảnh đại diện"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                            <circle cx="12" cy="13" r="4" />
                          </svg>
                        </div>

                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleAvatarFileChange}
                          style={{ display: 'none' }}
                        />
                      </div>
                    </div>

                    <div className="profile-overview-info">
                      <div className="profile-overview-name-row">
                        <h2 className="profile-identity-name">
                          {isLoadingInitial ? 'Đang tải...' : fullName || 'Chưa có'}
                        </h2>
                        <div className="profile-role-badge-pill inline">
                          <span className="profile-role-badge-dot" />
                          <span className="profile-role-badge-text">
                            {isLoadingInitial ? 'Đang tải...' : getRoleLabel(roles)}
                          </span>
                        </div>
                      </div>
                      <p className="profile-identity-email compact">
                        {isLoadingInitial ? 'Đang tải...' : email || 'Chưa có'}
                      </p>
                      <div className="profile-overview-subline">
                        <span>
                          Thành viên từ: <strong>{isLoadingInitial ? '...' : formatMonthYear(createdAt)}</strong>
                        </span>
                        <span className="profile-overview-dot">·</span>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploadingAvatar}
                          className="profile-avatar-change-btn inline"
                          style={{ opacity: isUploadingAvatar ? 0.7 : 1, cursor: isUploadingAvatar ? 'wait' : 'pointer' }}
                        >
                          {isUploadingAvatar ? 'Đang tải lên Cloudinary...' : 'Thay đổi ảnh đại diện'}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="profile-overview-stats">
                    <button
                      type="button"
                      className="profile-stat-chip"
                      onClick={() => handleTabChange('workshops')}
                    >
                      <span className="profile-stat-chip-val highlight">{activeBookingsCount}</span>
                      <span className="profile-stat-chip-lbl">Workshop</span>
                    </button>
                    <button
                      type="button"
                      className="profile-stat-chip"
                      onClick={() => handleTabChange('orders')}
                    >
                      <span className="profile-stat-chip-val">
                        {activeOrdersCount}/{ordersList.length}
                      </span>
                      <span className="profile-stat-chip-lbl">Đơn hoàn tất</span>
                    </button>
                    <button
                      type="button"
                      className="profile-stat-chip"
                      onClick={() => handleTabChange('favorites')}
                    >
                      <span className="profile-stat-chip-val">{favoritesList.length}</span>
                      <span className="profile-stat-chip-lbl">Yêu thích</span>
                    </button>
                  </div>
                </div>

                {/* Craft Village Onboarding / Status Shortcut Banner */}
                {roles.includes('CRAFT_VILLAGE') && (
                  <div
                    className="profile-form-card"
                    style={{
                      marginBottom: 18,
                      padding: '18px 22px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                      flexWrap: 'wrap',
                      background:
                        managedVillageStatus === 'REJECTED'
                          ? '#fff6f5'
                          : managedVillageStatus === 'ACTIVE'
                          ? '#f3faf6'
                          : '#fcf7ef',
                      borderColor:
                        managedVillageStatus === 'REJECTED'
                          ? 'rgba(192, 57, 43, 0.28)'
                          : 'rgba(152, 70, 40, 0.24)',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 800,
                          letterSpacing: '0.07em',
                          textTransform: 'uppercase',
                          color: managedVillageStatus === 'REJECTED' ? '#b42318' : '#984628',
                          marginBottom: 4,
                        }}
                      >
                        {!managedVillageId
                          ? 'BƯỚC TIẾP THEO · KHỞI TẠO HỒ SƠ LÀNG NGHỀ'
                          : managedVillageStatus === 'PENDING'
                          ? 'HỒ SƠ LÀNG NGHỀ · ĐANG CHỜ PHÊ DUYỆT'
                          : managedVillageStatus === 'REJECTED'
                          ? 'HỒ SƠ LÀNG NGHỀ · CẦN BỔ SUNG THÔNG TIN'
                          : managedVillageStatus === 'ACTIVE'
                          ? 'HỒ SƠ LÀNG NGHỀ · ĐANG HOẠT ĐỘNG'
                          : 'HỒ SƠ LÀNG NGHỀ · TẠM DỪNG'}
                      </div>
                      <div style={{ fontSize: 14, color: '#002720', lineHeight: 1.55 }}>
                        {!managedVillageId
                          ? 'Tài khoản của bạn chưa khởi tạo hồ sơ Làng nghề. Hoàn thiện thông tin làng nghề để gửi Quản trị viên xét duyệt.'
                          : managedVillageStatus === 'PENDING'
                          ? 'Hồ sơ Làng nghề của bạn đang chờ Quản trị viên xét duyệt. Bạn có thể xem tiến trình hoặc cập nhật thêm thông tin.'
                          : managedVillageStatus === 'REJECTED'
                          ? 'Quản trị viên đã gửi phản hồi cần bổ sung cho hồ sơ Làng nghề của bạn. Vui lòng chỉnh sửa và gửi duyệt lại.'
                          : 'Xem trạng thái hiển thị hoặc cập nhật thông tin di sản của Làng nghề.'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {managedVillageStatus === 'ACTIVE' && (
                        <button
                          type="button"
                          className="profile-btn-save"
                          style={{ whiteSpace: 'nowrap', background: '#984628' }}
                          onClick={() =>
                            window.dispatchEvent(new CustomEvent('lc:navigate-artisan-dashboard'))
                          }
                        >
                          Mở Bảng điều khiển Làng nghề →
                        </button>
                      )}
                      <button
                        type="button"
                        className={managedVillageStatus === 'ACTIVE' ? 'profile-btn-cancel' : 'profile-btn-save'}
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={() =>
                          window.dispatchEvent(new CustomEvent('lc:navigate-village-onboarding'))
                        }
                      >
                        {!managedVillageId
                          ? 'Hoàn thiện hồ sơ Làng nghề →'
                          : managedVillageStatus === 'REJECTED'
                          ? 'Xem phản hồi & Gửi duyệt lại →'
                          : 'Quản lý hồ sơ Làng nghề →'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Admin Panel: Refund Requests Management */}
                {roles.includes('ADMIN') && (() => {
                  const pendingRefunds = adminRefunds.filter((r) =>
                    ['REQUESTED', 'PROCESSING'].includes((r.status || '').toUpperCase())
                  );
                  const displayedRefunds =
                    adminRefundFilter === 'PENDING' ? pendingRefunds : adminRefunds;
                  return (
                    <div className="profile-form-card" style={{ marginBottom: 18 }}>
                      <div className="profile-card-header-row">
                        <div className="profile-card-header-title-box">
                          <h3 className="profile-card-section-title">
                            Yêu cầu hoàn tiền từ khách hàng ({pendingRefunds.length} chờ xử lý)
                          </h3>
                          <p className="profile-card-section-desc">
                            Kiểm tra lý do hủy/hoàn tiền, đối soát tài khoản nhận tiền và xác nhận hoàn tiền.
                          </p>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={adminRefundFilter === 'PENDING' ? 'profile-btn-save' : 'profile-btn-cancel'}
                            style={{ padding: '6px 12px', fontSize: 12 }}
                            onClick={() => {
                              setAdminRefundFilter('PENDING');
                              setAdminRefundPage(1);
                            }}
                          >
                            Chờ xử lý ({pendingRefunds.length})
                          </button>
                          <button
                            type="button"
                            className={adminRefundFilter === 'ALL' ? 'profile-btn-save' : 'profile-btn-cancel'}
                            style={{ padding: '6px 12px', fontSize: 12 }}
                            onClick={() => {
                              setAdminRefundFilter('ALL');
                              setAdminRefundPage(1);
                            }}
                          >
                            Tất cả ({adminRefunds.length})
                          </button>
                        </div>
                      </div>
                      {displayedRefunds.length === 0 ? (
                        <div style={{ fontSize: 13.5, color: '#717976', padding: '12px 0' }}>
                          Không có yêu cầu hoàn tiền nào trong danh mục này.
                        </div>
                      ) : (() => {
                        const REFUND_PAGE_SIZE = 5;
                        const totalRefundPages = Math.max(1, Math.ceil(displayedRefunds.length / REFUND_PAGE_SIZE));
                        const safeRefundPage = Math.min(adminRefundPage, totalRefundPages);
                        const pagedRefunds = displayedRefunds.slice(
                          (safeRefundPage - 1) * REFUND_PAGE_SIZE,
                          safeRefundPage * REFUND_PAGE_SIZE
                        );
                        return (
                        <>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          {pagedRefunds.map((rf) => {
                            const st = (rf.status || '').toUpperCase();
                            const canReview = ['REQUESTED', 'PROCESSING'].includes(st);
                            return (
                              <div
                                key={rf.refund_id}
                                style={{
                                  padding: 14,
                                  borderRadius: 10,
                                  background: '#f6f3ed',
                                  border: '1px solid rgba(0,39,32,0.08)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 8,
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                                  <div>
                                    <div style={{ fontWeight: 700, color: '#002720', fontSize: 14.5 }}>
                                      {rf.refund_code} ·{' '}
                                      {rf.order_code
                                        ? `Đơn hàng ${rf.order_code}`
                                        : rf.booking_code
                                        ? `Workshop ${rf.booking_code}`
                                        : `Giao dịch ${rf.payment_code || ''}`}
                                    </div>
                                    <div style={{ fontSize: 12.5, color: '#414846', marginTop: 2 }}>
                                      Khách hàng: <strong>{rf.requester_name || 'Khách hàng'}</strong>
                                      {rf.requester_email ? ` (${rf.requester_email})` : ''} · Số tiền:{' '}
                                      <strong style={{ color: '#984628' }}>{formatCurrency(rf.amount_requested)}</strong>
                                    </div>
                                  </div>
                                  <span
                                    className={`profile-status-pill ${
                                      st === 'COMPLETED'
                                        ? 'status-confirmed'
                                        : st === 'REJECTED'
                                        ? 'status-cancelled'
                                        : 'status-pending'
                                    }`}
                                  >
                                    {st === 'REQUESTED'
                                      ? 'Chờ duyệt'
                                      : st === 'PROCESSING'
                                      ? 'Đang chuyển khoản'
                                      : st === 'COMPLETED'
                                      ? 'Đã hoàn tiền'
                                      : st === 'REJECTED'
                                      ? 'Đã từ chối'
                                      : st}
                                  </span>
                                </div>

                                <div style={{ fontSize: 13, color: '#2b3330', background: '#fff', padding: '10px 12px', borderRadius: 8 }}>
                                  <div><strong>Lý do:</strong> {rf.reason || 'Chưa cung cấp'}</div>
                                  <div style={{ marginTop: 4 }}>
                                    <strong>TK nhận tiền:</strong>{' '}
                                    {rf.bank_account_number
                                      ? `${rf.bank_name} · STK ${rf.bank_account_number} · ${rf.bank_account_holder}`
                                      : 'Khách chưa cung cấp thông tin ngân hàng'}
                                  </div>
                                  {rf.admin_note && (
                                    <div style={{ marginTop: 4, color: '#717976' }}>
                                      <strong>Ghi chú Admin:</strong> {rf.admin_note}
                                    </div>
                                  )}
                                </div>

                                {canReview && (
                                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      className="profile-btn-save"
                                      style={{ padding: '7px 14px', fontSize: 12.5 }}
                                      onClick={() => {
                                        setReviewingRefund(rf);
                                        setRefundReviewStatus('COMPLETED');
                                        setRefundAdminNote('');
                                      }}
                                    >
                                      ✓ Xác nhận đã hoàn tiền
                                    </button>
                                    <button
                                      type="button"
                                      className="profile-btn-cancel"
                                      style={{ padding: '7px 14px', fontSize: 12.5 }}
                                      onClick={() => {
                                        setReviewingRefund(rf);
                                        setRefundReviewStatus('PROCESSING');
                                        setRefundAdminNote('');
                                      }}
                                    >
                                      Đang xử lý
                                    </button>
                                    <button
                                      type="button"
                                      className="profile-btn-danger-outline"
                                      style={{ padding: '7px 14px', fontSize: 12.5 }}
                                      onClick={() => {
                                        setReviewingRefund(rf);
                                        setRefundReviewStatus('REJECTED');
                                        setRefundAdminNote('');
                                      }}
                                    >
                                      Từ chối
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <Pagination
                          currentPage={safeRefundPage}
                          totalItems={displayedRefunds.length}
                          pageSize={REFUND_PAGE_SIZE}
                          itemLabel="yêu cầu hoàn tiền"
                          compact
                          onPageChange={(p) => setAdminRefundPage(p)}
                        />
                        </>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* Form Card: Hồ sơ chi tiết */}
                <div className="profile-form-card">
                  <div className="profile-card-header-row">
                    <div className="profile-card-header-title-box">
                      <h3 className="profile-card-section-title">Hồ sơ chi tiết</h3>
                      <p className="profile-card-section-desc">
                        Thông tin dùng để xác thực quyền tham dự và gửi chứng thư tác phẩm chế tác tay.
                      </p>
                    </div>
                    <span className="profile-req-badge">* Trường bắt buộc</span>
                  </div>

                  <form onSubmit={handleSave} className="profile-detail-form">
                    <div className="profile-form-grid">
                      {/* Field 1: Họ và tên */}
                      <div className="profile-input-group profile-grid-col-1">
                        <div className="profile-input-label-row">
                          <label htmlFor="profile-fullname" className="profile-input-label">
                            Họ và tên <span className="profile-input-label-req">*</span>
                          </label>
                        </div>
                        <div className="profile-input-container">
                          <input
                            id="profile-fullname"
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Chưa có họ và tên"
                            className="profile-input-field"
                          />
                          <div className="profile-input-icon-right">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                            </svg>
                          </div>
                        </div>
                      </div>

                      {/* Field 2: Địa chỉ Email */}
                      <div className="profile-input-group profile-grid-col-2">
                        <div className="profile-input-label-row">
                          <label htmlFor="profile-email" className="profile-input-label">
                            Địa chỉ Email <span className="profile-input-label-req">*</span>
                          </label>
                          <div className="profile-input-badge-fixed">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                            <span>Cố định bảo mật</span>
                          </div>
                        </div>
                        <div className="profile-input-container">
                          <input
                            id="profile-email"
                            type="email"
                            readOnly
                            disabled
                            value={email}
                            placeholder="Chưa có email"
                            className="profile-input-field disabled"
                          />
                          <div className="profile-input-icon-right">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                          </div>
                        </div>
                        <div className="profile-email-support-hint">
                          <span>Cần thay đổi địa chỉ email?</span>
                          <button
                            type="button"
                            className="profile-email-support-link"
                            onClick={() => {
                              setSupportInitialCategory('EMAIL_CHANGE');
                              handleTabChange('support');
                            }}
                          >
                            Gửi yêu cầu hỗ trợ →
                          </button>
                        </div>
                      </div>

                      {/* Field 3: Số điện thoại */}
                      <div className="profile-input-group profile-grid-col-1">
                        <div className="profile-input-label-row">
                          <label htmlFor="profile-phone" className="profile-input-label">
                            Số điện thoại <span className="profile-input-label-sub">(Tùy chọn)</span>
                          </label>
                        </div>
                        <div className="profile-input-container">
                          <div className="profile-input-prefix-flag">
                            <span role="img" aria-label="Vietnam Flag">🇻🇳</span>
                            <span>+84</span>
                          </div>
                          <input
                            id="profile-phone"
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="Chưa có số điện thoại"
                            className="profile-input-field with-prefix"
                          />
                        </div>
                      </div>

                      {/* Field 4: Ngày sinh */}
                      <div className="profile-input-group profile-grid-col-2">
                        <div className="profile-input-label-row">
                          <label htmlFor="profile-dob" className="profile-input-label">
                            Ngày sinh <span className="profile-input-label-sub">{birthDate ? '(Tùy chọn)' : '(Chưa có)'}</span>
                          </label>
                        </div>
                        <div className="profile-input-container">
                          <input
                            ref={dateInputRef}
                            id="profile-dob"
                            type="date"
                            value={birthDate}
                            max={new Date().toISOString().split('T')[0]}
                            onChange={(e) => setBirthDate(e.target.value)}
                            onClick={() => {
                              try {
                                dateInputRef.current?.showPicker();
                              } catch {
                                // Fallback
                              }
                            }}
                            className="profile-input-field profile-input-date"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (dateInputRef.current) {
                                try {
                                  dateInputRef.current.showPicker();
                                } catch {
                                  dateInputRef.current.focus();
                                }
                              }
                            }}
                            className="profile-input-btn-right"
                            title="Mở lịch chọn ngày sinh"
                            aria-label="Chọn ngày sinh"
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                              <line x1="16" y1="2" x2="16" y2="6" />
                              <line x1="8" y1="2" x2="8" y2="6" />
                              <line x1="3" y1="10" x2="21" y2="10" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      {/* Field 5: Giới tính */}
                      <div className="profile-input-group profile-grid-col-1">
                        <div className="profile-input-label-row">
                          <label className="profile-input-label">
                            Giới tính <span className="profile-input-label-sub">{gender ? '(Tùy chọn)' : '(Chưa có)'}</span>
                          </label>
                        </div>
                        <div className="profile-gender-pills-row">
                          <button
                            type="button"
                            onClick={() => setGender('MALE')}
                            className={`profile-gender-pill-btn ${gender === 'MALE' ? 'active' : ''}`}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="10" cy="14" r="5" />
                              <line x1="19" y1="5" x2="13.5" y2="10.5" />
                              <polyline points="14 5 19 5 19 10" />
                            </svg>
                            <span>Nam</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setGender('FEMALE')}
                            className={`profile-gender-pill-btn ${gender === 'FEMALE' ? 'active' : ''}`}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="12" cy="9" r="5" />
                              <line x1="12" y1="14" x2="12" y2="21" />
                              <line x1="9" y1="18" x2="15" y2="18" />
                            </svg>
                            <span>Nữ</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setGender('OTHER')}
                            className={`profile-gender-pill-btn ${gender === 'OTHER' ? 'active' : ''}`}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="12" cy="12" r="6" />
                              <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                            </svg>
                            <span>Khác</span>
                          </button>
                        </div>
                      </div>

                      {/* Field 6: Địa chỉ nhận tác phẩm thủ công */}
                      <div className="profile-input-group profile-grid-col-full">
                        <div className="profile-input-label-row">
                          <label className="profile-input-label">
                            Địa chỉ nhận tác phẩm thủ công <span className="profile-input-label-sub">(Tùy chọn)</span>
                          </label>
                          <span className="profile-input-label-sub">
                            Chọn tự động 34 tỉnh/thành &amp; phường/xã
                          </span>
                        </div>
                        <VnAddressFields
                          idPrefix="profile-addr"
                          province={addrProvince}
                          ward={addrWard}
                          detail={addrDetail}
                          onProvinceChange={(nextProv) => {
                            setAddrProvince(nextProv);
                            const nextWard = nextProv !== addrProvince ? '' : addrWard;
                            setAddress(
                              formatVnFullAddress({
                                detail: addrDetail,
                                ward: nextWard,
                                province: nextProv,
                              })
                            );
                          }}
                          onWardChange={(nextWard) => {
                            setAddrWard(nextWard);
                            setAddress(
                              formatVnFullAddress({
                                detail: addrDetail,
                                ward: nextWard,
                                province: addrProvince,
                              })
                            );
                          }}
                          onDetailChange={(nextDetail) => {
                            setAddrDetail(nextDetail);
                            setAddress(
                              formatVnFullAddress({
                                detail: nextDetail,
                                ward: addrWard,
                                province: addrProvince,
                              })
                            );
                          }}
                          detailLabel="Số nhà, tên đường, thôn/xóm"
                          detailPlaceholder="VD: Số 24 phố Nhà Thờ"
                        />
                        {address && (
                          <div style={{ marginTop: 6, fontSize: 12.5, color: '#4f5956' }}>
                            Địa chỉ đầy đủ: <strong style={{ color: '#002720' }}>{address}</strong>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="profile-form-actions-row">
                      <button
                        type="button"
                        onClick={handleCancel}
                        className="profile-btn-cancel"
                      >
                        Hủy
                      </button>

                      <button
                        type="submit"
                        disabled={isSaving || isUploadingAvatar}
                        className="profile-btn-save"
                      >
                        {isSaving ? (
                          <span>Đang lưu...</span>
                        ) : (
                          <>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                            <span>Lưu thay đổi</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Security Card */}
                <div className="profile-security-card">
                  <div className="profile-security-left">
                    <div className="profile-security-emblem">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </div>

                    <div className="profile-security-info">
                      <div className="profile-security-title-row">
                        <span className="profile-security-title">Bảo mật tài khoản</span>
                        <span className="profile-security-badge">
                          {emailVerifiedAt ? 'Email đã xác thực' : 'Chưa xác thực email'}
                        </span>
                      </div>
                      <p className="profile-security-desc">
                        Cập nhật mật khẩu định kỳ và quản lý các phiên đăng nhập để bảo vệ thông tin hành trình và chứng nhận di sản của bạn.
                      </p>
                      <div className="profile-security-last-changed">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span>
                          Đăng nhập gần nhất: <strong>{formatDateTime(lastLogin)}</strong>
                        </span>
                      </div>
                      <div className="profile-security-last-changed">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        <span>
                          Mật khẩu được đổi lần cuối vào:{' '}
                          <strong>{formatDateTime(passwordChangedAt)}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPassword('');
                      setNewPassword('');
                      setConfirmNewPassword('');
                      setChangePwOpen(true);
                    }}
                    className="profile-btn-change-pw"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                    </svg>
                    <span>Đổi mật khẩu</span>
                  </button>
                </div>
              </>
            )}

            {/* ================= TAB 2: WORKSHOPS ================= */}
            {activeTab === 'workshops' && (
              <WorkshopBookingHistoryTab
                bookings={bookingsList}
                isLoading={isLoadingTab || isLoadingInitial}
                cancellingBookingId={cancellingBookingId}
                onCancelBooking={handleCancelBooking}
                onBookingUpdated={(updated) => {
                  setBookingsList((prev) =>
                    prev.map((b) => (b.booking_id === updated.booking_id ? updated : b))
                  );
                }}
                onSelectBooking={onSelectBooking}
                onExploreWorkshops={onExploreWorkshops}
                onBookingReviewed={(bookingId, hasReview = true) => {
                  setBookingsList((prev) =>
                    prev.map((b) =>
                      b.booking_id === bookingId ? { ...b, has_review: hasReview } : b
                    )
                  );
                }}
                onShowToast={showToast}
              />
            )}

            {/* ================= TAB 3: ORDERS ================= */}
            {activeTab === 'orders' && (
              <OrderHistoryTab
                orders={ordersList}
                isLoading={isLoadingTab || isLoadingInitial}
                cancellingOrderId={cancellingOrderId}
                onCancelOrder={handleCancelOrder}
                onConfirmReceived={handleConfirmReceived}
                onOrderUpdated={(updated) => {
                  setOrdersList((prev) =>
                    prev.map((o) => (o.order_id === updated.order_id ? updated : o))
                  );
                }}
                onSelectOrder={onSelectOrder}
                onExploreProducts={() => onNavigateToExplore?.('products')}
                onShowToast={showToast}
              />
            )}

            {/* ================= TAB 4: FAVORITES ================= */}
            {activeTab === 'favorites' && (
              <FavoritesTab
                favorites={favoritesList}
                isLoading={isLoadingTab || isLoadingInitial}
                removingFavoriteId={removingFavoriteId}
                onRemoveFavorite={handleRemoveFavorite}
                onSelectProduct={onSelectProduct}
                onSelectWorkshop={onSelectWorkshop}
                onSelectVillage={onSelectVillage}
                onSelectStory={onSelectStory}
                onNavigateToExplore={(tab) => onNavigateToExplore?.((tab as FooterSectionKey) || 'explore')}
              />
            )}

            {/* ================= TAB 5: PREFERENCES ================= */}
            {activeTab === 'preferences' && (
              <PreferencesTab
                preferences={preferences}
                isLoading={isLoadingTab || isLoadingInitial}
                onPreferencesSaved={(updated) => setPreferences(updated)}
                onShowToast={showToast}
              />
            )}

            {/* ================= TAB 6: SUPPORT REQUESTS ================= */}
            {activeTab === 'support' && (
              <SupportRequestsTab
                currentEmail={displayEmail}
                requests={supportRequests}
                isLoading={isLoadingTab || isLoadingInitial}
                initialCategory={supportInitialCategory}
                onRequestCreated={(created) => {
                  setSupportRequests((prev) => [created, ...prev]);
                }}
                onRefreshRequests={async () => {
                  try {
                    const [supRes, meRes] = await Promise.all([
                      supportApi.getMyRequests(),
                      authApi.getMe(),
                    ]);
                    if (supRes.success && Array.isArray(supRes.data)) {
                      setSupportRequests(supRes.data);
                    }
                    if (meRes.success && meRes.data) {
                      applyUserToState(meRes.data);
                      onProfileUpdated?.({
                        email: meRes.data.email,
                        fullName: meRes.data.full_name,
                        avatarUrl: meRes.data.avatar_url || undefined,
                        roles: meRes.data.roles || [],
                      });
                    }
                  } catch {
                    showToast('Không thể làm mới danh sách yêu cầu hỗ trợ.');
                  }
                }}
                onShowToast={showToast}
              />
            )}
          </section>
        </div>
      </main>

      {/* Change Password Modal */}
      <Modal
        isOpen={changePwOpen}
        onClose={() => !isChangingPw && setChangePwOpen(false)}
        title="Đổi mật khẩu tài khoản"
        maxWidth="460px"
      >
        <form onSubmit={handleChangePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="profile-input-group">
            <label htmlFor="profile-cur-pw" className="profile-input-label">
              Mật khẩu hiện tại *
            </label>
            <input
              id="profile-cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu hiện tại..."
              className="profile-input-field"
            />
          </div>
          <div className="profile-input-group">
            <label htmlFor="profile-new-pw" className="profile-input-label">
              Mật khẩu mới (tối thiểu 8 ký tự) *
            </label>
            <input
              id="profile-new-pw"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nhập mật khẩu mới..."
              className="profile-input-field"
            />
          </div>
          <div className="profile-input-group">
            <label htmlFor="profile-confirm-pw" className="profile-input-label">
              Xác nhận mật khẩu mới *
            </label>
            <input
              id="profile-confirm-pw"
              type="password"
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới..."
              className="profile-input-field"
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
            <button
              type="button"
              className="profile-btn-cancel"
              disabled={isChangingPw}
              onClick={() => setChangePwOpen(false)}
            >
              Hủy
            </button>
            <button type="submit" className="profile-btn-save" disabled={isChangingPw}>
              {isChangingPw ? 'Đang cập nhật...' : 'Xác nhận đổi mật khẩu'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Admin Refund Review Modal */}
      <Modal
        isOpen={Boolean(reviewingRefund)}
        onClose={() => !isReviewingRefund && setReviewingRefund(null)}
        title={
          refundReviewStatus === 'COMPLETED'
            ? 'Xác nhận đã chuyển khoản hoàn tiền'
            : refundReviewStatus === 'REJECTED'
            ? 'Từ chối yêu cầu hoàn tiền'
            : 'Cập nhật trạng thái đang xử lý hoàn tiền'
        }
        maxWidth="500px"
      >
        {reviewingRefund && (
          <form onSubmit={handleSubmitRefundReview} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: '#f6f3ed', padding: 12, borderRadius: 10, fontSize: 13, color: '#2b3330' }}>
              <div><strong>Mã hoàn tiền:</strong> {reviewingRefund.refund_code}</div>
              <div><strong>Số tiền hoàn:</strong> <strong style={{ color: '#984628' }}>{formatCurrency(reviewingRefund.amount_requested)}</strong></div>
              <div>
                <strong>Tài khoản nhận:</strong>{' '}
                {reviewingRefund.bank_account_number
                  ? `${reviewingRefund.bank_name} · ${reviewingRefund.bank_account_number} · ${reviewingRefund.bank_account_holder}`
                  : 'Chưa cung cấp'}
              </div>
              <div><strong>Lý do khách gửi:</strong> {reviewingRefund.reason}</div>
            </div>

            <div className="profile-input-group">
              <label htmlFor="admin-refund-note" className="profile-input-label">
                Ghi chú phản hồi cho khách hàng {refundReviewStatus === 'REJECTED' ? '*' : '(tùy chọn)'}
              </label>
              <textarea
                id="admin-refund-note"
                rows={3}
                required={refundReviewStatus === 'REJECTED'}
                value={refundAdminNote}
                onChange={(e) => setRefundAdminNote(e.target.value)}
                placeholder={
                  refundReviewStatus === 'COMPLETED'
                    ? 'VD: Đã chuyển khoản thành công qua Vietcombank (mã GD ...)'
                    : refundReviewStatus === 'REJECTED'
                    ? 'VD: Thông tin số tài khoản không khớp tên chủ tài khoản...'
                    : 'VD: Đã tiếp nhận và đang chuyển lệnh chi đến bộ phận kế toán...'
                }
                className="profile-textarea-field"
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="profile-btn-cancel"
                disabled={isReviewingRefund}
                onClick={() => setReviewingRefund(null)}
              >
                Đóng
              </button>
              <button
                type="submit"
                className={refundReviewStatus === 'REJECTED' ? 'profile-btn-danger-outline' : 'profile-btn-save'}
                disabled={isReviewingRefund}
              >
                {isReviewingRefund
                  ? 'Đang xử lý...'
                  : refundReviewStatus === 'COMPLETED'
                  ? 'Xác nhận hoàn tất hoàn tiền'
                  : refundReviewStatus === 'REJECTED'
                  ? 'Xác nhận từ chối'
                  : 'Lưu trạng thái'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Footer */}
      <Footer
        onBackToHome={onBackToHome}
        onNavigateSection={(section) => onNavigateToExplore?.(section)}
      />

      <FloatingActionBubbles />
    </div>
  );
};

export default ProfilePage;
