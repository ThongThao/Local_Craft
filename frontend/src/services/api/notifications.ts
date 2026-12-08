import { apiClient, ApiResponse, getAccessToken } from './client';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

export interface NotificationDto {
  notification_id: number;
  notification_type: string;
  title: string;
  message: string;
  target_type?: string | null;
  target_id?: number | null;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export const notificationsApi = {
  getNotifications: async (limit = 100): Promise<ApiResponse<NotificationDto[]>> => {
    return apiClient(`/notifications/?limit=${limit}`, {
      method: 'GET',
      requiresAuth: true,
    });
  },

  getNotificationDetail: async (notificationId: number): Promise<ApiResponse<NotificationDto>> => {
    return apiClient(`/notifications/${notificationId}/`, {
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

  markAllAsRead: async (): Promise<ApiResponse<{ updated_count: number }>> => {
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
