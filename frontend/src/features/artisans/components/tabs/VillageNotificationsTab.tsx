import React, { useMemo, useState } from 'react';
import { NotificationDto } from '@/services/api/notifications';
import { useArtisanNotifications } from '../../hooks/useArtisanNotifications';
import { SidebarTabKey } from '../ArtisanSidebar';

interface VillageNotificationsTabProps {
  onNavigateTab: (tab: SidebarTabKey) => void;
  showToast?: (message: string) => void;
}

type CategoryFilter = 'all' | 'unread' | 'orders' | 'workshops' | 'reviews' | 'system';

function resolveVillageNotifTarget(notif: NotificationDto): {
  category: Exclude<CategoryFilter, 'all' | 'unread'>;
  label: string;
  tab: SidebarTabKey;
  cta: string;
  accent: string;
} {
  const type = (notif.notification_type || '').toUpperCase();
  const target = (notif.target_type || '').toUpperCase();

  if (target === 'ORDER' || target === 'VENDOR_ORDER' || type.includes('ORDER')) {
    return {
      category: 'orders',
      label: 'Đơn hàng',
      tab: 'orders',
      cta: 'Mở Quản lý đơn hàng →',
      accent: '#984628',
    };
  }
  if (target === 'BOOKING' || target === 'WORKSHOP_BOOKING' || type.includes('BOOKING')) {
    return {
      category: 'workshops',
      label: 'Đặt chỗ Workshop',
      tab: 'bookings',
      cta: 'Mở Lượt đặt workshop →',
      accent: '#0E7490',
    };
  }
  if (target === 'WORKSHOP' || type.includes('WORKSHOP')) {
    return {
      category: 'workshops',
      label: 'Workshop',
      tab: 'workshops',
      cta: 'Mở Quản lý workshop →',
      accent: '#0E7490',
    };
  }
  if (target === 'REVIEW' || type.includes('REVIEW')) {
    return {
      category: 'reviews',
      label: 'Đánh giá',
      tab: 'reviews',
      cta: 'Mở Đánh giá & phản hồi →',
      accent: '#B45309',
    };
  }
  if (target === 'PRODUCT' || type.includes('PRODUCT')) {
    return {
      category: 'system',
      label: 'Sản phẩm',
      tab: 'products',
      cta: 'Mở Quản lý sản phẩm →',
      accent: '#002720',
    };
  }
  if (target === 'STORY' || type.includes('STORY')) {
    return {
      category: 'system',
      label: 'Câu chuyện',
      tab: 'stories',
      cta: 'Mở Câu chuyện làng nghề →',
      accent: '#002720',
    };
  }
  if (target === 'ARTISAN' || type.includes('ARTISAN')) {
    return {
      category: 'system',
      label: 'Nghệ nhân',
      tab: 'artisans',
      cta: 'Mở Hồ sơ nghệ nhân →',
      accent: '#002720',
    };
  }
  if (target === 'VILLAGE' || type.includes('VILLAGE')) {
    return {
      category: 'system',
      label: 'Làng nghề',
      tab: 'settings',
      cta: 'Mở Hồ sơ làng nghề →',
      accent: '#002720',
    };
  }
  return {
    category: 'system',
    label: 'Hệ thống',
    tab: 'overview',
    cta: 'Về Dashboard làng nghề →',
    accent: '#4B5563',
  };
}

function formatTimeVN(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const VillageNotificationsTab: React.FC<VillageNotificationsTabProps> = ({
  onNavigateTab,
  showToast,
}) => {
  const {
    notifications,
    unreadCount,
    isLoading,
    isUpdating,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  } = useArtisanNotifications(true);

  const [category, setCategory] = useState<CategoryFilter>('all');

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (category === 'all') return true;
      if (category === 'unread') return !n.is_read;
      return resolveVillageNotifTarget(n).category === category;
    });
  }, [notifications, category]);

  const tabs: { id: CategoryFilter; label: string }[] = [
    { id: 'all', label: `Tất cả (${notifications.length})` },
    { id: 'unread', label: `Chưa đọc (${unreadCount})` },
    { id: 'orders', label: 'Đơn hàng' },
    { id: 'workshops', label: 'Workshop & Đặt chỗ' },
    { id: 'reviews', label: 'Đánh giá' },
    { id: 'system', label: 'Kiểm duyệt & Hệ thống' },
  ];

  const handleOpen = async (notif: NotificationDto) => {
    if (!notif.is_read) {
      await markAsRead(notif.notification_id);
    }
    const meta = resolveVillageNotifTarget(notif);
    onNavigateTab(meta.tab);
  };

  return (
    <div className="artisan-tab-pane village-profile-pane">
      {/* Header Toolbar Card */}
      <div className="village-profile-header-card">
        <div className="header-info-left">
          <div className="header-badge-row">
            <span className="village-heritage-pill">THÔNG BÁO LÀNG NGHỀ</span>
            <span
              className={unreadCount > 0 ? 'unsaved-badge-pill' : 'saved-status-pill'}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  backgroundColor: unreadCount > 0 ? '#984628' : '#10B981',
                }}
              />
              <span>{unreadCount > 0 ? `${unreadCount} CHƯA ĐỌC` : 'ĐÃ ĐỌC TẤT CẢ'}</span>
            </span>
          </div>
          <h2 className="village-header-title">Trung tâm thông báo Làng nghề</h2>
          <p className="village-header-subtitle">
            Cập nhật realtime đơn hàng mới, lượt đặt workshop, đánh giá khách hàng và kết quả kiểm duyệt
          </p>
        </div>

        <div className="header-actions-right">
          <button
            type="button"
            className="btn-save-luxury"
            disabled={unreadCount === 0 || isUpdating}
            onClick={async () => {
              const ok = await markAllAsRead();
              showToast?.(ok ? 'Đã đánh dấu tất cả thông báo là đã đọc.' : 'Không thể cập nhật trạng thái thông báo.');
            }}
          >
            <span>Đánh dấu tất cả đã đọc ({unreadCount})</span>
          </button>
        </div>
      </div>

      {/* Filter pills & List inside Luxury Section Card */}
      <div className="village-section-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          {tabs.map((t) => {
            const active = category === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setCategory(t.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 999,
                  border: active ? '1px solid #002720' : '1px solid #DED7CA',
                  background: active ? '#002720' : '#FAF8F4',
                  color: active ? '#FCF9F3' : '#37413D',
                  fontSize: 13,
                  fontWeight: active ? 700 : 600,
                  cursor: 'pointer',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            borderRadius: 14,
            border: '1px solid #EAE4D9',
            overflow: 'hidden',
          }}
        >
        {isLoading && notifications.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#64706C', fontSize: 14 }}>
            Đang tải thông báo...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#64706C', fontSize: 14 }}>
            Không có thông báo nào trong mục này.
          </div>
        ) : (
          filtered.map((notif, idx) => {
            const meta = resolveVillageNotifTarget(notif);
            return (
              <div
                key={notif.notification_id}
                style={{
                  padding: '16px 20px',
                  borderTop: idx === 0 ? 'none' : '1px solid #F1ECE3',
                  background: notif.is_read ? '#FFFFFF' : '#FCF9F3',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    {!notif.is_read && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: '#984628',
                          display: 'inline-block',
                        }}
                      />
                    )}
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: `${meta.accent}18`,
                        color: meta.accent,
                      }}
                    >
                      {meta.label}
                    </span>
                    <span style={{ fontSize: 12, color: '#8A928F' }}>
                      {formatTimeVN(notif.created_at)}
                    </span>
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: '#002720' }}>
                    {notif.title}
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#525B58', lineHeight: 1.5 }}>
                    {notif.message}
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => handleOpen(notif)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 9,
                      background: '#F4F1EA',
                      color: '#002720',
                      border: '1px solid #E2DACB',
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {meta.cta}
                  </button>
                  <button
                    type="button"
                    title="Xóa thông báo"
                    onClick={async () => {
                      const ok = await deleteNotification(notif.notification_id);
                      showToast?.(ok ? 'Đã xóa thông báo.' : 'Không thể xóa thông báo.');
                    }}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      background: 'transparent',
                      color: '#991B1B',
                      border: '1px solid #FECACA',
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    Xóa
                  </button>
                </div>
              </div>
            );
          })
        )}
        </div>
      </div>
    </div>
  );
};

export default VillageNotificationsTab;
