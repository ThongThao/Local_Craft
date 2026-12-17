import React, { useState, useEffect, useRef } from 'react';
import AppIcon from '../ui/AppIcon';
import Button from '../ui/Button';
import brandFullLogo from '@/assets/Logo/LocalCraft Emblem Logo.png';
import {
  authApi,
  notificationsApi,
  NotificationDto,
  UserProfile,
  getAccessToken,
} from '@/services/api';

export type NavbarSectionKey = 'explore' | 'villages' | 'products' | 'workshops';

export interface NavbarProps {
  onOpenSearch?: () => void;
  onOpenLogin?: () => void;
  onOpenExplore?: () => void;
  onNavigateSection?: (section: NavbarSectionKey) => void;
  onOpenProfile?: (subTab?: 'profile' | 'workshops' | 'orders' | 'favorites') => void;
  onLogout?: () => void;
  onBackToHome?: () => void;
  activeNav?: NavbarSectionKey | null;
  isLoggedIn?: boolean;
  currentUser?: {
    email?: string;
    fullName?: string;
    full_name?: string;
    avatarUrl?: string;
    avatar_url?: string;
    roles?: string[];
    managedVillageId?: number | null;
    managedVillageStatus?: string | null;
  } | null;
  isLanding?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenSearch,
  onOpenLogin,
  onOpenExplore,
  onNavigateSection,
  onOpenProfile,
  onLogout,
  onBackToHome,
  activeNav = null,
  isLoggedIn = false,
  currentUser = null,
  isLanding = false,
}) => {
  const [scrolled, setScrolled] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState<boolean>(false);
  const [notificationsOpen, setNotificationsOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [isLoadingNotifs, setIsLoadingNotifs] = useState<boolean>(false);
  const [liveToast, setLiveToast] = useState<NotificationDto | null>(null);
  const [dbUser, setDbUser] = useState<UserProfile | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  // Fetch real user data from database only when logged in and not already supplied via currentUser
  useEffect(() => {
    const token = getAccessToken();
    if (!token || !isLoggedIn) {
      setDbUser(null);
      return;
    }
    if (currentUser?.fullName || currentUser?.full_name) {
      return;
    }
    authApi
      .getMe()
      .then((res) => {
        if (res.success && res.data) {
          setDbUser(res.data);
        }
      })
      .catch(() => {});
  }, [isLoggedIn, currentUser?.fullName, currentUser?.full_name]);

  // Fetch real notifications from backend when authenticated
  const fetchNotifications = React.useCallback(async () => {
    const token = getAccessToken();
    if (!token || !isLoggedIn) {
      setNotifications([]);
      return;
    }
    setIsLoadingNotifs(true);
    try {
      const res = await notificationsApi.getNotifications();
      if (res.success && Array.isArray(res.data)) {
        setNotifications(res.data);
      }
    } catch {
      // keep silent on network hiccup
    } finally {
      setIsLoadingNotifs(false);
    }
  }, [isLoggedIn]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  // Realtime Server-Sent Events (SSE) subscription for instant notification push
  useEffect(() => {
    if (!isLoggedIn || !getAccessToken()) return;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let closed = false;
    let latestSeenId = 0;

    const connect = () => {
      if (closed) return;
      const streamUrl = notificationsApi.getStreamUrl(latestSeenId);
      if (!streamUrl) return;
      try {
        es = new EventSource(streamUrl);
        es.addEventListener('notification', (event: MessageEvent) => {
          try {
            const incoming: NotificationDto = JSON.parse(event.data);
            if (!incoming || !incoming.notification_id) return;
            latestSeenId = Math.max(latestSeenId, incoming.notification_id);
            setNotifications((prev) => {
              if (prev.some((n) => n.notification_id === incoming.notification_id)) {
                return prev;
              }
              return [incoming, ...prev].slice(0, 50);
            });
            window.dispatchEvent(new CustomEvent('lc:notification-received', { detail: incoming }));
            setLiveToast(incoming);
            window.setTimeout(() => {
              setLiveToast((curr) =>
                curr?.notification_id === incoming.notification_id ? null : curr
              );
            }, 5000);
          } catch {
            // ignore malformed frame
          }
        });
        es.onerror = () => {
          es?.close();
          es = null;
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 4000);
          }
        };
      } catch {
        // fallback handled by manual refresh / open
      }
    };

    connect();
    const onManualRefresh = () => fetchNotifications();
    window.addEventListener('lc:notifications-refresh', onManualRefresh);
    return () => {
      closed = true;
      es?.close();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.removeEventListener('lc:notifications-refresh', onManualRefresh);
    };
  }, [isLoggedIn, fetchNotifications]);

  const unreadNotifCount = notifications.filter((n) => !n.is_read).length;

  const isAdminRole = Boolean(
    currentUser?.roles?.includes('ADMIN') || dbUser?.roles?.includes('ADMIN')
  );
  const isCraftVillageRole = Boolean(
    !isAdminRole &&
      (currentUser?.roles?.includes('CRAFT_VILLAGE') || dbUser?.roles?.includes('CRAFT_VILLAGE'))
  );
  const managedVillageStatus =
    currentUser?.managedVillageStatus ?? dbUser?.managed_village_status ?? null;
  const isActiveCraftVillage = isCraftVillageRole && managedVillageStatus === 'ACTIVE';

  const handleOpenNotificationsPage = () => {
    setNotificationsOpen(false);
    setUserDropdownOpen(false);
    setMobileMenuOpen(false);
    if (isCraftVillageRole) {
      if (isActiveCraftVillage) {
        window.dispatchEvent(
          new CustomEvent('lc:navigate-artisan-dashboard', { detail: { tab: 'notifications' } })
        );
      } else {
        window.dispatchEvent(new CustomEvent('lc:navigate-village-onboarding'));
      }
      return;
    }
    window.dispatchEvent(new CustomEvent('lc:navigate-notifications'));
  };

  const handleMarkNotifRead = async (notif: NotificationDto) => {
    if (!notif.is_read) {
      setNotifications((prev) =>
        prev.map((item) =>
          item.notification_id === notif.notification_id ? { ...item, is_read: true } : item
        )
      );
      notificationsApi.markAsRead(notif.notification_id).catch(() => {});
    }
    const targetType = (notif.target_type || '').toUpperCase();
    const notifType = (notif.notification_type || '').toUpperCase();
    const targetId = notif.target_id ? Number(notif.target_id) : null;
    setNotificationsOpen(false);

    // CRAFT_VILLAGE always routes strictly inside the Village Portal (never Tourist screens)
    if (isCraftVillageRole) {
      if (!isActiveCraftVillage) {
        window.dispatchEvent(new CustomEvent('lc:navigate-village-onboarding'));
        return;
      }
      let tab = 'notifications';
      if (targetType === 'ORDER' || targetType === 'VENDOR_ORDER' || notifType.includes('ORDER')) {
        tab = 'orders';
      } else if (targetType === 'BOOKING' || targetType === 'WORKSHOP_BOOKING' || notifType.includes('BOOKING')) {
        tab = 'bookings';
      } else if (targetType === 'WORKSHOP' || notifType.includes('WORKSHOP')) {
        tab = 'workshops';
      } else if (targetType === 'PRODUCT' || notifType.includes('PRODUCT')) {
        tab = 'products';
      } else if (targetType === 'REVIEW' || notifType.includes('REVIEW')) {
        tab = 'reviews';
      } else if (targetType === 'STORY' || notifType.includes('STORY')) {
        tab = 'stories';
      } else if (targetType === 'VILLAGE' || notifType.includes('VILLAGE')) {
        tab = 'settings';
      }
      window.dispatchEvent(new CustomEvent('lc:navigate-artisan-dashboard', { detail: { tab } }));
      return;
    }

    const textHint = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();
    const isWorkshopHint = textHint.includes('workshop') || textHint.includes('đặt chỗ') || textHint.includes('buổi học');

    if (targetType === 'ORDER') {
      if (targetId && targetId > 0) {
        window.dispatchEvent(new CustomEvent('lc:navigate-order', { detail: { orderId: targetId } }));
      } else {
        window.dispatchEvent(new CustomEvent('lc:open-profile-tab', { detail: { tab: 'orders' } }));
      }
    } else if (
      targetType === 'BOOKING' ||
      targetType === 'WORKSHOP_BOOKING' ||
      targetType === 'WORKSHOP_SESSION' ||
      notifType.startsWith('WORKSHOP_SESSION')
    ) {
      if ((targetType === 'BOOKING' || targetType === 'WORKSHOP_BOOKING') && targetId && targetId > 0) {
        window.dispatchEvent(new CustomEvent('lc:navigate-booking', { detail: { bookingId: targetId } }));
      } else {
        window.dispatchEvent(new CustomEvent('lc:open-profile-tab', { detail: { tab: 'workshops' } }));
      }
    } else if (targetType === 'SUPPORT_REQUEST' || notifType.includes('SUPPORT')) {
      window.dispatchEvent(new CustomEvent('lc:open-profile-tab', { detail: { tab: 'support' } }));
    } else if (targetType === 'REFUND' || notifType.includes('REFUND')) {
      window.dispatchEvent(
        new CustomEvent('lc:open-profile-tab', { detail: { tab: isWorkshopHint ? 'workshops' : 'orders' } })
      );
    } else if (targetType === 'REVIEW' || notifType.includes('REVIEW')) {
      window.dispatchEvent(
        new CustomEvent('lc:open-profile-tab', { detail: { tab: isWorkshopHint ? 'workshops' : 'orders' } })
      );
    } else if (targetType === 'VILLAGE' && currentUser?.roles?.includes('CRAFT_VILLAGE')) {
      window.dispatchEvent(new CustomEvent('lc:navigate-village-onboarding'));
    } else if (targetType === 'VILLAGE') {
      onNavigateSection?.('villages');
    } else if (targetType === 'VILLAGE_REQUEST' || targetType === 'PROFILE') {
      window.dispatchEvent(new CustomEvent('lc:open-profile-tab', { detail: { tab: 'profile' } }));
    } else {
      handleOpenNotificationsPage();
    }
  };

  const handleMarkAllNotifsRead = async () => {
    if (unreadNotifCount === 0) return;
    setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
    notificationsApi.markAllAsRead().catch(() => {});
  };

  const formatNotifTime = (iso?: string): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Handle scroll effect
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Handle click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleBrandClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (onBackToHome) {
      onBackToHome();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const navLinks: Array<{ label: string; href: string; section: NavbarSectionKey }> = [
    { label: 'Khám phá', href: '#kham-pha', section: 'explore' },
    { label: 'Làng nghề', href: '#lang-nghe', section: 'villages' },
    { label: 'Sản phẩm', href: '#san-pham', section: 'products' },
    { label: 'Trải nghiệm', href: '#trai-nghiem', section: 'workshops' },
  ];

  const handleNavClick = (e: React.MouseEvent, section: NavbarSectionKey) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    if (onNavigateSection) {
      onNavigateSection(section);
    } else if (onOpenExplore) {
      onOpenExplore();
    }
  };

  // User display info (Dynamic from DB, never hardcoded mock name)
  const userEmail = currentUser?.email || dbUser?.email || '';
  const displayName =
    currentUser?.fullName ||
    currentUser?.full_name ||
    dbUser?.full_name ||
    userEmail ||
    'Tài khoản';

  const avatarUrl = currentUser?.avatarUrl || currentUser?.avatar_url || dbUser?.avatar_url;

  return (
    <header className={`app-navbar ${isLanding ? 'navbar-landing' : ''} ${scrolled ? 'navbar-scrolled' : ''}`}>
      <div className="navbar-container">
        {/* Brand Logo */}
        <a
          href="#"
          onClick={handleBrandClick}
          className="navbar-brand"
          title="Về trang chủ LocalCraft"
        >
          <img
            src={brandFullLogo}
            alt="LocalCraft"
            className="navbar-brand-logo-img"
          />
        </a>

        {/* Desktop Nav Items */}
        <nav className="navbar-desktop-links">
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => handleNavClick(e, item.section)}
              className={`navbar-nav-link ${activeNav === item.section ? 'active' : ''}`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right Action Buttons */}
        <div className="navbar-actions">
          {isLoggedIn ? (
            /* Logged-in Header Controls (Synced from DB) */
            <div
              className="navbar-user-controls"
              style={{
                width: '100%',
                height: '100%',
                justifyContent: 'flex-start',
                alignItems: 'center',
                gap: 8,
                display: 'inline-flex',
              }}
            >
              {/* Prominent 1-click portal button for CRAFT_VILLAGE browsing public pages */}
              {isCraftVillageRole && (
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent(
                        isActiveCraftVillage
                          ? 'lc:navigate-artisan-dashboard'
                          : 'lc:navigate-village-onboarding'
                      )
                    )
                  }
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 999,
                    border: 'none',
                    background: isActiveCraftVillage ? '#002720' : '#984628',
                    color: '#FCF9F3',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {isActiveCraftVillage ? 'Cổng Làng nghề →' : 'Hồ sơ Làng nghề →'}
                </button>
              )}

              {/* 1. Action / Search Trigger Button: 40x40 circle */}
              <div
                onClick={onOpenSearch}
                role="button"
                tabIndex={0}
                title="Tìm kiếm di sản & sản phẩm"
                className="navbar-icon-button"
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 9999,
                  justifyContent: 'center',
                  alignItems: 'center',
                  display: 'flex',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    flexDirection: 'column',
                    justifyContent: 'flex-start',
                    alignItems: 'center',
                    display: 'inline-flex',
                  }}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#414846"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </div>
              </div>

              {/* 2. Notification Button: 40x40 circle with Badge */}
              <div
                ref={notifRef}
                style={{
                  flexDirection: 'column',
                  justifyContent: 'flex-start',
                  alignItems: 'flex-start',
                  display: 'inline-flex',
                  position: 'relative',
                }}
              >
                <div
                  onClick={() => {
                    const next = !notificationsOpen;
                    setNotificationsOpen(next);
                    if (next) fetchNotifications();
                  }}
                  role="button"
                  tabIndex={0}
                  title={`Thông báo di sản (${unreadNotifCount} chưa đọc)`}
                  className="navbar-icon-button"
                  style={{
                    width: 40,
                    height: 40,
                    position: 'relative',
                    borderRadius: 9999,
                    justifyContent: 'center',
                    alignItems: 'center',
                    display: 'inline-flex',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      flexDirection: 'column',
                      justifyContent: 'flex-start',
                      alignItems: 'center',
                      display: 'inline-flex',
                    }}
                  >
                    <svg
                      width="15"
                      height="18"
                      viewBox="0 0 14 17"
                      fill="none"
                      stroke="#414846"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M11.67 6.67A4.67 4.67 0 0 0 2.33 6.67c0 4.66-2 6-2 6h13.34s-2-1.34-2-6" />
                      <path d="M5.53 14.67a1.67 1.67 0 0 0 2.94 0" />
                    </svg>
                  </div>
                  {unreadNotifCount > 0 && (
                    <div
                      style={{
                        minWidth: 16,
                        height: 16,
                        padding: '0 4px',
                        right: 2,
                        top: 2,
                        position: 'absolute',
                        background: '#984628',
                        color: '#FFFFFF',
                        fontSize: 10,
                        fontWeight: 700,
                        borderRadius: 9999,
                        boxShadow: '0px 0px 0px 2px #FCF9F3',
                        justifyContent: 'center',
                        alignItems: 'center',
                        display: 'inline-flex',
                      }}
                    >
                      {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                    </div>
                  )}
                </div>

                {/* Live Realtime Notification Toast */}
                {liveToast && (
                  <div
                    role="status"
                    onClick={() => {
                      const target = liveToast;
                      setLiveToast(null);
                      handleMarkNotifRead(target);
                    }}
                    style={{
                      position: 'fixed',
                      top: 76,
                      right: 20,
                      zIndex: 99998,
                      maxWidth: 360,
                      padding: '12px 16px',
                      borderRadius: 14,
                      background: '#002720',
                      color: '#FCF9F3',
                      border: '1px solid rgba(235, 198, 155, 0.55)',
                      boxShadow: '0 14px 36px rgba(0, 39, 32, 0.3)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <strong style={{ fontSize: 13.5, color: '#F7D8B5' }}>🔔 {liveToast.title}</strong>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setLiveToast(null);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#FCF9F3',
                          cursor: 'pointer',
                          fontSize: 14,
                          padding: 0,
                        }}
                        aria-label="Đóng thông báo"
                      >
                        ×
                      </button>
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: 12.5, lineHeight: 1.45, color: '#EAE5DA' }}>
                      {liveToast.message}
                    </p>
                  </div>
                )}

                {/* Notifications Dropdown Popover */}
                {notificationsOpen && (
                  <div className="navbar-notification-popover">
                    <div className="navbar-notification-header">
                      <span>
                        Thông báo {unreadNotifCount > 0 ? `(${unreadNotifCount})` : ''}
                      </span>
                      {unreadNotifCount > 0 ? (
                        <button
                          type="button"
                          onClick={handleMarkAllNotifsRead}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#984628',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          Đọc tất cả
                        </button>
                      ) : (
                        <span className="navbar-notification-badge">Đã đọc</span>
                      )}
                    </div>
                    <div className="navbar-notification-list" style={{ maxHeight: 320, overflowY: 'auto' }}>
                      {isLoadingNotifs && notifications.length === 0 ? (
                        <div style={{ padding: '18px 14px', textAlign: 'center', fontSize: 13, color: '#717A76' }}>
                          Đang tải thông báo...
                        </div>
                      ) : notifications.length === 0 ? (
                        <div style={{ padding: '20px 14px', textAlign: 'center', fontSize: 13, color: '#717A76' }}>
                          Hiện chưa có thông báo nào.
                        </div>
                      ) : (
                        notifications.slice(0, 12).map((notif) => (
                          <div
                            key={notif.notification_id}
                            className="navbar-notification-item"
                            onClick={() => handleMarkNotifRead(notif)}
                            style={{
                              cursor: 'pointer',
                              opacity: notif.is_read ? 0.72 : 1,
                              background: notif.is_read ? 'transparent' : 'rgba(246, 243, 237, 0.7)',
                            }}
                          >
                            <span
                              className="navbar-notification-item-dot"
                              style={{
                                background: notif.is_read ? '#C0C8C5' : '#984628',
                              }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <strong style={{ display: 'block', fontSize: 13, color: '#002720' }}>
                                {notif.title}
                              </strong>
                              <p style={{ margin: '2px 0 0', color: '#5D6663', fontSize: 12.5, lineHeight: 1.45 }}>
                                {notif.message}
                              </p>
                              {notif.created_at && (
                                <span style={{ display: 'block', marginTop: 4, fontSize: 11, color: '#8A928F' }}>
                                  {formatNotifTime(notif.created_at)}
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="navbar-notification-footer">
                      <button
                        type="button"
                        className="navbar-notification-view-all"
                        onClick={handleOpenNotificationsPage}
                      >
                        <span>Xem tất cả thông báo</span>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Vertical Divider Line: 9x24 */}
              <div
                style={{
                  width: 9,
                  height: 24,
                  paddingLeft: 4,
                  paddingRight: 4,
                  flexDirection: 'column',
                  justifyContent: 'flex-start',
                  alignItems: 'flex-start',
                  display: 'inline-flex',
                }}
              >
                <div style={{ width: 1, height: 24, background: '#E6D8C5' }} />
              </div>

              {/* 4. User Profile Pill Button (with Name from DB) */}
              <div ref={dropdownRef} className="navbar-user-pill-wrapper">
                <div
                  className="navbar-user-pill"
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  role="button"
                  tabIndex={0}
                  title="Tài khoản cá nhân"
                >
                  {/* User Avatar Circle: 32x32 */}
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      background: '#002720',
                      borderRadius: 9999,
                      justifyContent: 'center',
                      alignItems: 'center',
                      display: 'flex',
                      overflow: 'hidden',
                    }}
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={displayName}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <div
                        style={{
                          flexDirection: 'column',
                          justifyContent: 'flex-start',
                          alignItems: 'center',
                          display: 'inline-flex',
                        }}
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="white"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                      </div>
                    )}
                  </div>

                  {/* Dynamic User Name from DB */}
                  <div
                    style={{
                      flexDirection: 'column',
                      justifyContent: 'flex-start',
                      alignItems: 'center',
                      display: 'inline-flex',
                    }}
                  >
                    <div
                      style={{
                        textAlign: 'center',
                        justifyContent: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        color: '#1C1C18',
                        fontSize: 14,
                        fontFamily: 'Manrope',
                        fontWeight: '600',
                        lineHeight: '20px',
                        letterSpacing: 0.14,
                        wordWrap: 'break-word',
                        maxWidth: 160,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {displayName}
                    </div>
                  </div>

                  {/* Dropdown Chevron Icon: 9 x 5.55 */}
                  <div
                    style={{
                      flexDirection: 'column',
                      justifyContent: 'flex-start',
                      alignItems: 'center',
                      display: 'inline-flex',
                      transform: userDropdownOpen ? 'rotate(180deg)' : 'none',
                      transition: 'transform 0.2s ease',
                    }}
                  >
                    <svg
                      width="9"
                      height="5.55"
                      viewBox="0 0 9 6"
                      fill="none"
                      stroke="#414846"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M1 1.25L4.5 4.75L8 1.25" />
                    </svg>
                  </div>
                </div>

                {/* User Dropdown Menu */}
                {userDropdownOpen && (
                  <div className="navbar-user-dropdown-menu">
                    <div className="navbar-dropdown-header">
                      <div className="navbar-dropdown-header-name">{displayName}</div>
                      <div className="navbar-dropdown-header-email">{userEmail || 'Thành viên LocalCraft'}</div>
                    </div>
                    {(currentUser?.roles?.includes('ADMIN') || dbUser?.roles?.includes('ADMIN')) && (
                      <button
                        type="button"
                        className="navbar-dropdown-item"
                        style={{ color: '#002720', fontWeight: 700, background: '#f2f7f4' }}
                        onClick={() => {
                          setUserDropdownOpen(false);
                          window.dispatchEvent(
                            new CustomEvent('lc:navigate-admin', { detail: { section: 'dashboard' } })
                          );
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                          <path d="M12 2L3 7v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-9-5z" />
                          <path d="M9 12l2 2 4-4" />
                        </svg>
                        Trang quản trị (Admin)
                      </button>
                    )}
                    {(currentUser?.roles?.includes('CRAFT_VILLAGE') || dbUser?.roles?.includes('CRAFT_VILLAGE')) &&
                      !(currentUser?.roles?.includes('ADMIN') || dbUser?.roles?.includes('ADMIN')) && (() => {
                        const mvStatus =
                          currentUser?.managedVillageStatus ?? dbUser?.managed_village_status ?? null;
                        const isActiveVillage = mvStatus === 'ACTIVE';
                        return (
                          <button
                            type="button"
                            className="navbar-dropdown-item"
                            style={{ color: '#984628', fontWeight: 700, background: '#fcf4ee' }}
                            onClick={() => {
                              setUserDropdownOpen(false);
                              window.dispatchEvent(
                                new CustomEvent(
                                  isActiveVillage
                                    ? 'lc:navigate-artisan-dashboard'
                                    : 'lc:navigate-village-onboarding'
                                )
                              );
                            }}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                              <polyline points="9 22 9 12 15 12 15 22" />
                            </svg>
                            {isActiveVillage ? 'Cổng Quản lý Làng nghề' : 'Hồ sơ Làng nghề'}
                          </button>
                        );
                      })()}
                    <button
                      type="button"
                      className="navbar-dropdown-item"
                      onClick={() => {
                        setUserDropdownOpen(false);
                        if (isAdminRole) {
                          window.dispatchEvent(
                            new CustomEvent('lc:navigate-admin', { detail: { section: 'profile' } })
                          );
                        } else if (isCraftVillageRole) {
                          if (isActiveCraftVillage) {
                            window.dispatchEvent(
                              new CustomEvent('lc:navigate-artisan-dashboard', { detail: { tab: 'account' } })
                            );
                          } else {
                            window.dispatchEvent(
                              new CustomEvent('lc:navigate-village-onboarding', { detail: { viewMode: 'account' } })
                            );
                          }
                        } else {
                          onOpenProfile?.();
                        }
                      }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                      {isAdminRole
                        ? 'Hồ sơ quản trị viên'
                        : isCraftVillageRole
                        ? 'Tài khoản quản lý'
                        : 'Hồ sơ cá nhân'}
                    </button>
                    <button
                      type="button"
                      className="navbar-dropdown-item"
                      onClick={handleOpenNotificationsPage}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      </svg>
                      <span style={{ flex: 1, textAlign: 'left' }}>Thông báo</span>
                      {unreadNotifCount > 0 && (
                        <span
                          style={{
                            minWidth: 18,
                            height: 18,
                            padding: '0 6px',
                            borderRadius: 999,
                            background: '#984628',
                            color: '#FFFFFF',
                            fontSize: 11,
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="navbar-dropdown-item"
                      onClick={() => {
                        setUserDropdownOpen(false);
                        onOpenExplore?.();
                      }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="10" />
                        <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
                      </svg>
                      Khám phá trải nghiệm
                    </button>
                    <button
                      type="button"
                      className="navbar-dropdown-item logout"
                      onClick={() => {
                        setUserDropdownOpen(false);
                        onLogout?.();
                      }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                        <polyline points="16 17 21 12 16 7" />
                        <line x1="21" y1="12" x2="9" y2="12" />
                      </svg>
                      Đăng xuất
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Logged-out Controls */
            <>
              {/* Search Trigger */}
              <button
                onClick={onOpenSearch}
                aria-label="Tìm kiếm trải nghiệm hoặc sản phẩm"
                className="navbar-btn-icon"
              >
                <AppIcon name="search" size={18} />
              </button>

              {/* Login Button */}
              <button onClick={onOpenLogin} className="navbar-btn-login">
                Đăng nhập
              </button>

              {/* Primary CTA button */}
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenExplore}
                className="navbar-btn-cta"
              >
                Khám phá ngay
              </Button>

              {/* User Profile Avatar Icon */}
              <button
                onClick={onOpenLogin}
                aria-label="Tài khoản cá nhân"
                className="navbar-btn-avatar"
              >
                <AppIcon name="user" size={14} />
              </button>
            </>
          )}

          {/* Mobile Menu Hamburger */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="navbar-mobile-toggle"
            aria-label="Menu"
          >
            <span className="navbar-mobile-toggle-bar" />
            <span className="navbar-mobile-toggle-bar" />
            <span className="navbar-mobile-toggle-bar" />
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="navbar-mobile-drawer">
          {/* User info if logged in */}
          {isLoggedIn && (
            <div className="navbar-mobile-user-card">
              <div className="navbar-mobile-user-avatar">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={displayName} style={{ width: '100%', height: '100%', borderRadius: '50%' }} />
                ) : (
                  displayName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="navbar-mobile-user-info">
                <span className="navbar-mobile-user-name">{displayName}</span>
                <span className="navbar-mobile-user-email">{userEmail}</span>
              </div>
            </div>
          )}

          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => handleNavClick(e, item.section)}
              className={`navbar-mobile-link ${activeNav === item.section ? 'active' : ''}`}
            >
              {item.label}
            </a>
          ))}

          <div className="navbar-mobile-actions">
            {isLoggedIn ? (
              <>
                {(currentUser?.roles?.includes('ADMIN') || dbUser?.roles?.includes('ADMIN')) && (
                  <Button
                    variant="secondary"
                    size="md"
                    fullWidth
                    onClick={() => {
                      setMobileMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('lc:navigate-admin'));
                    }}
                  >
                    Trang quản trị (Admin)
                  </Button>
                )}
                {(currentUser?.roles?.includes('CRAFT_VILLAGE') || dbUser?.roles?.includes('CRAFT_VILLAGE')) &&
                  !(currentUser?.roles?.includes('ADMIN') || dbUser?.roles?.includes('ADMIN')) && (() => {
                    const mvStatus =
                      currentUser?.managedVillageStatus ?? dbUser?.managed_village_status ?? null;
                    const isActiveVillage = mvStatus === 'ACTIVE';
                    return (
                      <Button
                        variant="secondary"
                        size="md"
                        fullWidth
                        onClick={() => {
                          setMobileMenuOpen(false);
                          window.dispatchEvent(
                            new CustomEvent(
                              isActiveVillage
                                ? 'lc:navigate-artisan-dashboard'
                                : 'lc:navigate-village-onboarding'
                            )
                          );
                        }}
                      >
                        {isActiveVillage ? 'Cổng Quản lý Làng nghề' : 'Hồ sơ Làng nghề'}
                      </Button>
                    );
                  })()}
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setMobileMenuOpen(false);
                    if (isAdminRole) {
                      window.dispatchEvent(
                        new CustomEvent('lc:navigate-admin', { detail: { section: 'profile' } })
                      );
                    } else if (isCraftVillageRole) {
                      if (isActiveCraftVillage) {
                        window.dispatchEvent(
                          new CustomEvent('lc:navigate-artisan-dashboard', { detail: { tab: 'account' } })
                        );
                      } else {
                        window.dispatchEvent(
                          new CustomEvent('lc:navigate-village-onboarding', { detail: { viewMode: 'account' } })
                        );
                      }
                    } else {
                      onOpenProfile?.();
                    }
                  }}
                >
                  {isAdminRole
                    ? 'Hồ sơ quản trị viên'
                    : isCraftVillageRole
                    ? 'Tài khoản quản lý'
                    : 'Hồ sơ cá nhân'}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  fullWidth
                  onClick={handleOpenNotificationsPage}
                >
                  Thông báo{unreadNotifCount > 0 ? ` (${unreadNotifCount})` : ''}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout?.();
                  }}
                >
                  Đăng xuất
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenLogin?.();
                  }}
                >
                  Đăng nhập
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenExplore?.();
                  }}
                >
                  Khám phá ngay
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

export default Navbar;
