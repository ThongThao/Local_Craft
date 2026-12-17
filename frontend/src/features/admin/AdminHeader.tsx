import React, { useEffect, useRef, useState } from 'react';
import { NotificationDto, notificationsApi } from '@/services/api';
import { AdminSectionKey, getAdminSectionMeta } from './types';

interface AdminHeaderProps {
  activeSection: AdminSectionKey;
  onSelectSection: (section: AdminSectionKey) => void;
  adminName: string;
  adminAvatar?: string | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenMobileSidebar: () => void;
  onOpenProfile: () => void;
  onOpenNotificationsPage: () => void;
  onBackToHome: () => void;
  onLogout: () => void;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  activeSection,
  onSelectSection,
  adminName,
  adminAvatar,
  isRefreshing,
  onRefresh,
  onOpenMobileSidebar,
  onOpenProfile,
  onOpenNotificationsPage,
  onBackToHome,
  onLogout,
}) => {
  const sectionMeta = getAdminSectionMeta(activeSection);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const userRef = useRef<HTMLDivElement | null>(null);

  const loadNotifications = async () => {
    try {
      const res = await notificationsApi.getNotifications(20);
      if (res.success && Array.isArray(res.data)) {
        setNotifications(res.data.slice(0, 8));
        setUnreadCount(res.data.filter((n) => !n.is_read).length);
      }
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const initials = (adminName || 'A')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <header className="adm-header">
      <div className="adm-header-inner">
        {/* Left: Mobile Trigger + Breadcrumb + Screen Title */}
        <div className="adm-header-left">
          <button
            type="button"
            className="adm-mobile-menu-btn"
            aria-label="Mở menu quản trị"
            onClick={onOpenMobileSidebar}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          <div className="adm-header-titles">
            <nav className="adm-breadcrumb" aria-label="Breadcrumb">
              <button
                type="button"
                className="adm-breadcrumb-root"
                onClick={() => onSelectSection('dashboard')}
              >
                LocalCraft Admin
              </button>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polyline points="9 18 15 12 9 6" />
              </svg>
              <span className="adm-breadcrumb-current">{sectionMeta.breadcrumb}</span>
            </nav>

            <h1 className="adm-page-title">{sectionMeta.title}</h1>
            <p className="adm-page-subtitle">{sectionMeta.subtitle}</p>
          </div>
        </div>

        {/* Right: Refresh + Notifications Bell + Admin Profile Dropdown */}
        <div className="adm-header-right">
          <button
            type="button"
            className={`adm-icon-circle-btn ${isRefreshing ? 'spinning' : ''}`}
            title="Làm mới dữ liệu"
            aria-label="Làm mới dữ liệu"
            onClick={() => {
              onRefresh();
              loadNotifications();
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
          </button>

          {/* Notifications Dropdown */}
          <div className="adm-user-chip-wrap" ref={notifRef}>
            <button
              type="button"
              className="adm-icon-circle-btn"
              title="Thông báo quản trị"
              aria-label="Thông báo quản trị"
              onClick={() => {
                const next = !notifOpen;
                setNotifOpen(next);
                setUserMenuOpen(false);
                if (next) loadNotifications();
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {unreadCount > 0 && (
                <span className="adm-bell-dot">{unreadCount > 9 ? '9+' : unreadCount}</span>
              )}
            </button>

            {notifOpen && (
              <div className="adm-dropdown-panel notif">
                <div className="adm-notif-head">
                  <span>Thông báo hệ thống ({unreadCount} mới)</span>
                  <button
                    type="button"
                    className="adm-link-btn"
                    style={{ fontSize: 12, padding: '2px 6px' }}
                    onClick={() => {
                      setNotifOpen(false);
                      onOpenNotificationsPage();
                    }}
                  >
                    Xem tất cả
                  </button>
                </div>

                <div className="adm-notif-list">
                  {notifications.length === 0 ? (
                    <div className="adm-empty-box" style={{ padding: '24px 16px' }}>
                      Chưa có thông báo mới nào.
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.notification_id}
                        type="button"
                        className={`adm-notif-item ${!n.is_read ? 'unread' : ''}`}
                        onClick={async () => {
                          if (!n.is_read) {
                            try {
                              await notificationsApi.markAsRead(n.notification_id);
                              setNotifications((prev) =>
                                prev.map((it) =>
                                  it.notification_id === n.notification_id
                                    ? { ...it, is_read: true }
                                    : it
                                )
                              );
                              setUnreadCount((c) => Math.max(0, c - 1));
                            } catch {
                              // ignore
                            }
                          }
                          setNotifOpen(false);
                          if (n.target_type === 'VILLAGE' || n.target_type === 'VILLAGE_REQUEST') {
                            onSelectSection('villages');
                          } else if (n.target_type === 'PRODUCT') {
                            onSelectSection('products');
                          } else if (n.target_type === 'WORKSHOP') {
                            onSelectSection('workshops');
                          } else if (n.target_type === 'VILLAGE_SETTLEMENT') {
                            onSelectSection('settlements');
                          } else if (n.target_type === 'SUPPORT_REQUEST') {
                            onSelectSection('support');
                          } else if (n.target_type === 'REFUND' || n.target_type === 'ORDER') {
                            onSelectSection('transactions');
                          } else {
                            onOpenNotificationsPage();
                          }
                        }}
                      >
                        <span className="adm-notif-title">{n.title}</span>
                        <span className="adm-notif-msg">{n.message}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Admin Profile Chip */}
          <div className="adm-user-chip-wrap" ref={userRef}>
            <button
              type="button"
              className="adm-user-chip"
              onClick={() => {
                setUserMenuOpen((v) => !v);
                setNotifOpen(false);
              }}
            >
              <div className="adm-avatar sm">
                {adminAvatar ? <img src={adminAvatar} alt={adminName} /> : initials}
              </div>
              <div className="adm-user-chip-text">
                <span className="adm-user-chip-name">{adminName}</span>
                <span className="adm-user-chip-role">Quản trị viên</span>
              </div>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#55615d"
                strokeWidth="2.2"
                style={{
                  transform: userMenuOpen ? 'rotate(180deg)' : 'none',
                  transition: 'transform 0.18s ease',
                }}
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {userMenuOpen && (
              <div className="adm-dropdown-panel">
                <button
                  type="button"
                  className="adm-dropdown-btn"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onOpenProfile();
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  <span>Hồ sơ quản trị viên</span>
                </button>
                <button
                  type="button"
                  className="adm-dropdown-btn"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onBackToHome();
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                  <span>Về giao diện người dùng</span>
                </button>
                <div className="adm-dropdown-sep" />
                <button
                  type="button"
                  className="adm-dropdown-btn danger"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onLogout();
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span>Đăng xuất</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

export default AdminHeader;
