import React from 'react';
import { AdminSidebarBadges } from '@/services/api';
import pavilionEmblem from '@/assets/Logo/LocalCraft Pavilion Emblem.png';
import { ADMIN_SECTIONS, ADMIN_SECTION_GROUPS, AdminSectionKey } from './types';

interface AdminSidebarProps {
  activeSection: AdminSectionKey;
  onSelectSection: (section: AdminSectionKey) => void;
  badges?: AdminSidebarBadges | null;
  adminName: string;
  adminAvatar?: string | null;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onBackToHome: () => void;
  onLogout: () => void;
}

const renderNavIcon = (key: AdminSectionKey) => {
  switch (key) {
    case 'dashboard':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case 'accounts':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'support':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <line x1="9" y1="9" x2="15" y2="9" />
          <line x1="9" y1="13" x2="13" y2="13" />
        </svg>
      );
    case 'villages':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 21h18" />
          <path d="M5 21V8l7-5 7 5v13" />
          <path d="M9 21v-6h6v6" />
        </svg>
      );
    case 'products':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      );
    case 'workshops':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case 'transactions':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      );
    case 'settlements':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 2v20" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'reports':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case 'settings':
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
};

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeSection,
  onSelectSection,
  badges,
  adminName,
  adminAvatar,
  isOpenMobile,
  onCloseMobile,
  onBackToHome,
  onLogout,
}) => {
  const getBadgeCount = (key: AdminSectionKey): number => {
    if (!badges) return 0;
    if (key === 'villages') return badges.villages || 0;
    if (key === 'products') return badges.products || 0;
    if (key === 'workshops') return badges.workshops || 0;
    if (key === 'transactions') return badges.transactions || 0;
    if (key === 'settlements') return badges.settlements || 0;
    if (key === 'support') return badges.support_requests || 0;
    return 0;
  };

  const initials = (adminName || 'A')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <>
      <div
        className={`adm-sidebar-backdrop ${isOpenMobile ? 'open' : ''}`}
        onClick={onCloseMobile}
      />

      <aside className={`adm-sidebar ${isOpenMobile ? 'open' : ''}`} aria-label="Menu quản trị LocalCraft">
        {/* Brand Header */}
        <div className="adm-sidebar-brand">
          <div
            className="adm-brand-left"
            role="button"
            tabIndex={0}
            onClick={() => {
              onSelectSection('dashboard');
              onCloseMobile();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                onSelectSection('dashboard');
                onCloseMobile();
              }
            }}
          >
            <div className="adm-brand-crest">
              <img
                src={pavilionEmblem}
                alt="LocalCraft"
                className="adm-brand-crest-img"
              />
            </div>
            <div className="adm-brand-text">
              <span className="adm-brand-name">LocalCraft</span>
              <span className="adm-brand-tag">ADMIN PANEL</span>
            </div>
          </div>

          <button
            type="button"
            className="adm-sidebar-close-btn"
            aria-label="Đóng thanh điều hướng"
            onClick={onCloseMobile}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="adm-sidebar-scroll">
          {ADMIN_SECTION_GROUPS.map((group) => {
            const items = ADMIN_SECTIONS.filter((s) => s.group === group.key);
            return (
              <div key={group.key} className="adm-nav-group">
                <div className="adm-nav-group-title">{group.label}</div>
                {items.map((item) => {
                  const isActive = activeSection === item.key;
                  const badge = getBadgeCount(item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`adm-nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        onSelectSection(item.key);
                        onCloseMobile();
                      }}
                    >
                      {renderNavIcon(item.key)}
                      <span className="adm-nav-label">{item.label}</span>
                      {badge > 0 && (
                        <span className="adm-nav-badge">{badge > 99 ? '99+' : badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Bottom Admin Identity + Quick Exit */}
        <div className="adm-sidebar-footer">
          <button
            type="button"
            className={`adm-sidebar-user clickable ${activeSection === 'profile' ? 'active' : ''}`}
            title="Mở hồ sơ quản trị viên"
            onClick={() => {
              onSelectSection('profile');
              onCloseMobile();
            }}
          >
            <div className="adm-avatar">
              {adminAvatar ? <img src={adminAvatar} alt={adminName} /> : initials}
            </div>
            <div className="adm-sidebar-user-meta">
              <div className="adm-sidebar-user-name">{adminName}</div>
              <div className="adm-sidebar-user-role">Hồ sơ Administrator</div>
            </div>
          </button>

          <div className="adm-sidebar-footer-actions">
            <button
              type="button"
              className="adm-sidebar-btn home"
              onClick={onBackToHome}
              title="Quay về trang người dùng LocalCraft"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>Trang chủ</span>
            </button>

            <button
              type="button"
              className="adm-sidebar-btn logout"
              onClick={onLogout}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default AdminSidebar;
