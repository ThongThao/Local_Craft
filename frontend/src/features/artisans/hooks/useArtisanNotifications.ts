import { useState, useEffect, useCallback, useRef } from 'react';
import { notificationsApi, NotificationDto } from '@/services/api/notifications';

export type NotificationFilterType = 'all' | 'unread';

export function useArtisanNotifications(isDropdownOpen: boolean = false) {
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [filter, setFilter] = useState<NotificationFilterType>('all');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

  // Keep a reference to prevent duplicate calls
  const isFetchingRef = useRef<boolean>(false);

  // 1. Fetch unread count (lightweight endpoint)
  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await notificationsApi.getUnreadCount();
      if (res.success && res.data) {
        setUnreadCount(res.data.unread_count ?? 0);
      }
    } catch {
      // Quiet fail to not disrupt user experience
    }
  }, []);

  // 2. Fetch notifications list
  const fetchNotifications = useCallback(async (selectedFilter: NotificationFilterType = filter) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setIsLoading(true);

    try {
      const params = selectedFilter === 'unread' ? { is_read: false, limit: 30 } : { limit: 30 };
      const res = await notificationsApi.getAll(params);
      if (res.success && res.data) {
        setNotifications(res.data.notifications || []);
        setTotalCount(res.data.total_count ?? 0);
        setUnreadCount(res.data.unread_count ?? 0);
      }
    } catch {
      // Quiet fail
    } finally {
      setIsLoading(false);
      isFetchingRef.current = false;
    }
  }, [filter]);

  // Initial fetch unread count on mount
  useEffect(() => {
    fetchUnreadCount();
  }, [fetchUnreadCount]);

  // When dropdown opens or filter changes, load the notification list
  useEffect(() => {
    if (isDropdownOpen) {
      fetchNotifications(filter);
    }
  }, [isDropdownOpen, filter, fetchNotifications]);

  // 3. Realtime Server-Sent Events (SSE) stream (single connection per mount, never torn down on dropdown toggle)
  useEffect(() => {
    const streamUrl = notificationsApi.getStreamUrl();
    let es: EventSource | null = null;
    if (streamUrl && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(streamUrl);
        es.addEventListener('notification', (ev) => {
          try {
            const incoming = JSON.parse((ev as MessageEvent).data) as NotificationDto;
            setNotifications((prev) => {
              if (prev.some((n) => n.notification_id === incoming.notification_id)) return prev;
              return [incoming, ...prev];
            });
            setTotalCount((c) => c + 1);
            if (!incoming.is_read) {
              setUnreadCount((c) => c + 1);
            }
          } catch {
            // ignore malformed event
          }
        });
      } catch {
        es = null;
      }
    }
    return () => {
      es?.close();
    };
  }, []);

  // 3b. Cross-component sync & fallback 60s polling
  useEffect(() => {
    const onSync = () => {
      if (isDropdownOpen) {
        fetchNotifications(filter);
      } else {
        fetchUnreadCount();
      }
    };
    window.addEventListener('lc:artisan-notifications-sync', onSync);

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        onSync();
      }
    }, 60000);

    return () => {
      window.removeEventListener('lc:artisan-notifications-sync', onSync);
      clearInterval(interval);
    };
  }, [isDropdownOpen, filter, fetchNotifications, fetchUnreadCount]);

  // 4. Focus / Visibility change listener (visibilitychange belongs on document)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (isDropdownOpen) {
          fetchNotifications(filter);
        } else {
          fetchUnreadCount();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [isDropdownOpen, filter, fetchNotifications, fetchUnreadCount]);

  // 5. Actions: Mark single as read (Optimistic)
  const markAsRead = useCallback(async (id: number): Promise<boolean> => {
    const wasUnread = notifications.some((n) => n.notification_id === id && !n.is_read);
    setNotifications((prev) =>
      prev.map((n) => (n.notification_id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n))
    );
    if (wasUnread) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }

    try {
      const res = await notificationsApi.markAsRead(id);
      if (res && res.success === false) {
        fetchNotifications(filter);
        return false;
      }
      window.dispatchEvent(new CustomEvent('lc:artisan-notifications-sync'));
      return true;
    } catch {
      fetchNotifications(filter);
      return false;
    }
  }, [notifications, filter, fetchNotifications]);

  // 6. Action: Mark all as read (Optimistic)
  const markAllAsRead = useCallback(async (): Promise<boolean> => {
    if (unreadCount === 0 || isUpdating) return false;
    setIsUpdating(true);

    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, read_at: nowIso })));
    setUnreadCount(0);

    try {
      const res = await notificationsApi.markAllAsRead();
      if (res && res.success === false) {
        fetchNotifications(filter);
        return false;
      }
      window.dispatchEvent(new CustomEvent('lc:artisan-notifications-sync'));
      return true;
    } catch {
      fetchNotifications(filter);
      return false;
    } finally {
      setIsUpdating(false);
    }
  }, [unreadCount, isUpdating, filter, fetchNotifications]);

  // 7. Action: Delete single notification
  const deleteNotification = useCallback(async (id: number): Promise<boolean> => {
    const target = notifications.find((n) => n.notification_id === id);
    setNotifications((prev) => prev.filter((n) => n.notification_id !== id));
    setTotalCount((prev) => Math.max(0, prev - 1));
    if (target && !target.is_read) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }

    try {
      const res = await notificationsApi.delete(id);
      if (res && res.success === false) {
        fetchNotifications(filter);
        return false;
      }
      window.dispatchEvent(new CustomEvent('lc:artisan-notifications-sync'));
      return true;
    } catch {
      fetchNotifications(filter);
      return false;
    }
  }, [notifications, filter, fetchNotifications]);

  return {
    notifications,
    unreadCount,
    totalCount,
    filter,
    setFilter,
    isLoading,
    isUpdating,
    fetchNotifications,
    fetchUnreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  };
}

