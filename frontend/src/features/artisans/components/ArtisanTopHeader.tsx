import React, { useState, useRef, useEffect } from 'react';
import { SidebarTabKey } from './ArtisanSidebar';
import { useArtisanNotifications } from '../hooks/useArtisanNotifications';
import ArtisanNotificationDropdown from './ArtisanNotificationDropdown';

export interface ArtisanTopHeaderProps {
  activeTab?: SidebarTabKey;
  onBackToHome?: () => void;
  onViewPublicVillage?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToAccountProfile?: () => void;
  onNavigateToNotifications?: () => void;
  onLogout?: () => void;
  userName?: string;
  userRole?: string;
  userAvatar?: string;
  onToggleMobileSidebar?: () => void;
  villageName?: string;
  onNavigateTab?: (tab: SidebarTabKey, targetId?: number) => void;
}

const TAB_BREADCRUMBS: Record<SidebarTabKey, { group: string; title: string }> = {
  overview: { group: 'Tổng quan', title: 'Dashboard làng nghề' },
  settings: { group: 'Làng nghề', title: 'Hồ sơ làng nghề' },
  artisans: { group: 'Làng nghề', title: 'Hồ sơ nghệ nhân' },
  products: { group: 'Sản phẩm', title: 'Quản lý sản phẩm' },
  variants: { group: 'Sản phẩm', title: 'Biến thể & tồn kho' },
  workshops: { group: 'Workshop', title: 'Quản lý workshop' },
  schedules: { group: 'Workshop', title: 'Lịch tổ chức workshop' },
  bookings: { group: 'Workshop', title: 'Lượt đặt workshop' },
  orders: { group: 'Đơn hàng', title: 'Quản lý đơn hàng' },
  reviews: { group: 'Nội dung', title: 'Đánh giá & phản hồi' },
  stories: { group: 'Nội dung', title: 'Câu chuyện làng nghề' },
  revenue: { group: 'Báo cáo', title: 'Thống kê hoạt động' },
  settlements: { group: 'Báo cáo', title: 'Tất toán doanh thu' },
  notifications: { group: 'Hệ thống', title: 'Thông báo làng nghề' },
  account: { group: 'Hệ thống', title: 'Tài khoản quản lý' },
};

type ActivePopover = 'notifications' | 'profile' | null;

export const ArtisanTopHeader: React.FC<ArtisanTopHeaderProps> = ({
  activeTab = 'overview',
  onBackToHome,
  onViewPublicVillage,
  onNavigateToProfile,
  onNavigateToAccountProfile,
  onNavigateToNotifications,
  onLogout,
  userName = 'Quản lý làng nghề',
  userRole = 'Quản lý làng nghề',
  userAvatar,
  onToggleMobileSidebar,
  villageName,
  onNavigateTab,
}) => {
  // Single active popover management
  const [activePopover, setActivePopover] = useState<ActivePopover>(null);

  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const isNotifOpen = activePopover === 'notifications';
  const {
    notifications,
    unreadCount,
    totalCount,
    filter,
    setFilter,
    isLoading,
    isUpdating,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  } = useArtisanNotifications(isNotifOpen);

  const avatarChar = (userName || 'Q').trim()[0]?.toUpperCase() || 'Q';

  // Click outside to close popovers
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        profileRef.current &&
        !profileRef.current.contains(target) &&
        notifRef.current &&
        !notifRef.current.contains(target)
      ) {
        setActivePopover(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePopover(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const togglePopover = (popover: ActivePopover) => {
    setActivePopover((prev) => (prev === popover ? null : popover));
  };

  return (
    <header className="artisan-v2-topbar" role="banner">
      <div className="artisan-v2-topbar-inner">
      {/* Left Area: Hamburger toggle for mobile/tablet & brand pill */}
      <div className="artisan-v2-topbar-left">
        {onToggleMobileSidebar && (
          <button
            type="button"
            className="artisan-v2-mobile-toggle-btn"
            onClick={onToggleMobileSidebar}
            title="Mở menu quản lý làng nghề"
            aria-label="Mở menu điều hướng"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        )}
        <div className="artisan-v2-topbar-mobile-brand">
          <span className="brand-dot" />
          <span className="brand-name">{villageName || 'LocalCraft'}</span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13.5,
            color: '#64706C',
          }}
        >
          <span style={{ fontWeight: 600, color: '#8A928F' }}>
            {TAB_BREADCRUMBS[activeTab]?.group || 'Tổng quan'}
          </span>
          <span style={{ color: '#C4BCB0' }}>/</span>
          <span style={{ fontWeight: 700, color: '#002720' }}>
            {TAB_BREADCRUMBS[activeTab]?.title || 'Dashboard làng nghề'}
          </span>
        </div>
      </div>

      {/* Right Controls: Public Page shortcut, Notifications, Profile */}
      <div className="artisan-v2-topbar-right">
        {onViewPublicVillage && (
          <button
            type="button"
            onClick={onViewPublicVillage}
            title="Xem trang công khai của làng nghề"
            style={{
              padding: '7px 12px',
              borderRadius: 9,
              border: '1px solid #DED7CA',
              background: '#FAF8F4',
              color: '#002720',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Xem trang công khai ↗
          </button>
        )}
        {/* Notifications Icon Button */}
        <div className="artisan-v2-icon-wrap" ref={notifRef}>
          <button
            type="button"
            className={`artisan-v2-circle-btn ${activePopover === 'notifications' ? 'active' : ''}`}
            title={`Thông báo hệ thống (${unreadCount} chưa đọc)`}
            aria-label={`Thông báo hệ thống (${unreadCount} chưa đọc)`}
            aria-expanded={activePopover === 'notifications'}
            onClick={() => togglePopover('notifications')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {unreadCount > 0 ? (
              <span className="artisan-v2-notif-badge">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : null}
          </button>

          {activePopover === 'notifications' && (
            <ArtisanNotificationDropdown
              notifications={notifications}
              unreadCount={unreadCount}
              totalCount={totalCount}
              filter={filter}
              isLoading={isLoading}
              isUpdating={isUpdating}
              onFilterChange={setFilter}
              onMarkAsRead={markAsRead}
              onMarkAllAsRead={markAllAsRead}
              onDelete={deleteNotification}
              onNavigateTab={onNavigateTab}
              onViewAll={onNavigateToNotifications}
              onClose={() => setActivePopover(null)}
            />
          )}
        </div>

        {/* Help Circle Button */}
        {/* <button
          type="button"
          className="artisan-v2-circle-btn"
          title="Trợ giúp & Hướng dẫn"
          aria-label="Trợ giúp và hướng dẫn sử dụng"
          onClick={() => window.open('https://localcraft.vn/help', '_blank')}
        >
          <span style={{ fontSize: 13, fontWeight: 700 }} aria-hidden="true">?</span>
        </button> */}

        {/* User Profile Pill */}
        <div className="artisan-v2-user-wrap" ref={profileRef}>
          <div
            className={`artisan-v2-user-pill ${activePopover === 'profile' ? 'active' : ''}`}
            onClick={() => togglePopover('profile')}
            role="button"
            tabIndex={0}
            aria-expanded={activePopover === 'profile'}
            aria-haspopup="true"
            aria-label="Tài khoản cá nhân"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePopover('profile');
              }
            }}
          >
            <div className="artisan-v2-user-texts">
              <span className="user-name">{userName}</span>
              <span className="user-role">{userRole}</span>
            </div>
            <div className="artisan-v2-user-avatar">
              {userAvatar ? (
                <img
                  src={userAvatar}
                  alt={userName}
                  style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : (
                <span>{avatarChar}</span>
              )}
            </div>
          </div>

          {activePopover === 'profile' && (
            <div className="artisan-v2-user-dropdown" role="menu">
              <button
                type="button"
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => {
                  setActivePopover(null);
                  onNavigateToProfile?.();
                }}
              >
                Hồ sơ làng nghề
              </button>
              {onNavigateToAccountProfile && (
                <button
                  type="button"
                  role="menuitem"
                  className="user-dropdown-item"
                  onClick={() => {
                    setActivePopover(null);
                    onNavigateToAccountProfile();
                  }}
                >
                  Tài khoản quản lý
                </button>
              )}
              {onNavigateToNotifications && (
                <button
                  type="button"
                  role="menuitem"
                  className="user-dropdown-item"
                  onClick={() => {
                    setActivePopover(null);
                    onNavigateToNotifications();
                  }}
                >
                  Thông báo làng nghề
                </button>
              )}
              {onBackToHome && (
                <button
                  type="button"
                  role="menuitem"
                  className="user-dropdown-item"
                  onClick={() => {
                    setActivePopover(null);
                    onBackToHome();
                  }}
                >
                  Về trang chủ LocalCraft
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="user-dropdown-item logout"
                onClick={() => {
                  setActivePopover(null);
                  onLogout?.();
                }}
              >
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </div>
      </div>
    </header>
  );
};

export default ArtisanTopHeader;
