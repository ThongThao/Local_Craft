import { apiClient, ApiResponse, getAccessToken } from './client';

const BASE_URL =
  import.meta.env.VITE_API_BASE_URL !== undefined
    ? import.meta.env.VITE_API_BASE_URL
    : 'http://localhost:8000';

export interface NotificationDto {
  notification_id: number;
  user?: number;
  notification_type: string;
  title: string;
  message: string;
  target_type?: string | null;
  target_id?: number | null;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  notifications: NotificationDto[];
  total_count: number;
  unread_count: number;
  limit: number;
  offset: number;
}

export interface NotificationFilterParams {
  is_read?: boolean;
  limit?: number;
  offset?: number;
}

export interface UnreadCountResponse {
  unread_count: number;
}

export interface ReadAllResponse {
  updated_count: number;
}

export const notificationsApi = {
  /**
   * Lấy danh sách thông báo phân trang và lọc theo trạng thái
   * GET /api/v1/notifications/?is_read=false&limit=20&offset=0
   */
  getAll: async (params?: NotificationFilterParams): Promise<ApiResponse<NotificationListResponse>> => {
    const searchParams = new URLSearchParams();
    if (params?.is_read !== undefined) {
      searchParams.set('is_read', String(params.is_read));
    }
    if (params?.limit !== undefined) {
      searchParams.set('limit', String(params.limit));
    }
    if (params?.offset !== undefined) {
      searchParams.set('offset', String(params.offset));
    }
    const queryString = searchParams.toString();
    const endpoint = queryString ? `/notifications/?${queryString}` : '/notifications/';
    return apiClient(endpoint, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  /**
   * Trả trực tiếp mảng thông báo (tương thích NotificationsPage, Navbar, AdminHeader)
   */
  getNotifications: async (limit = 100): Promise<ApiResponse<NotificationDto[]>> => {
    const res = await apiClient<NotificationListResponse | NotificationDto[]>(
      `/notifications/?limit=${limit}`,
      {
        method: 'GET',
        requiresAuth: true,
      }
    );
    const items = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.notifications)
      ? res.data.notifications
      : [];
    return {
      ...res,
      data: items,
    };
  },

  getNotificationDetail: async (notificationId: number): Promise<ApiResponse<NotificationDto>> => {
    return apiClient(`/notifications/${notificationId}/`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getUnreadCount: async (): Promise<ApiResponse<UnreadCountResponse>> => {
    return apiClient('/notifications/unread-count/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  markAsRead: async (notificationId: number): Promise<ApiResponse<NotificationDto>> => {
    return apiClient(`/notifications/${notificationId}/read/`, {
      method: 'POST',
      requiresAuth: true,
    });
  },

  markAllAsRead: async (): Promise<ApiResponse<ReadAllResponse>> => {
    return apiClient('/notifications/read-all/', {
      method: 'POST',
      requiresAuth: true,
    });
  },

  deleteNotification: async (
    notificationId: number
  ): Promise<ApiResponse<{ notification_id: number }>> => {
    return apiClient(`/notifications/${notificationId}/`, {
      method: 'DELETE',
      requiresAuth: true,
    });
  },

  delete: async (notificationId: number): Promise<ApiResponse<null>> => {
    return apiClient(`/notifications/${notificationId}/`, {
      method: 'DELETE',
      requiresAuth: true,
    });
  },

  getStreamUrl: (lastId?: number): string | null => {
    const token = getAccessToken();
    if (!token) return null;
    const params = new URLSearchParams({ token });
    if (lastId && lastId > 0) {
      params.set('last_id', String(lastId));
    }
    return `${BASE_URL}/api/v1/notifications/stream/?${params.toString()}`;
  },
};
