export interface ApiResponse<T = any> {
  success: boolean;
  message: string;
  data: T;
  errors?: Record<string, any>;
}

const BASE_URL =
  import.meta.env.VITE_API_BASE_URL !== undefined
    ? import.meta.env.VITE_API_BASE_URL
    : 'http://localhost:8000';
const API_PREFIX = '/api/v1';

const ACCESS_TOKEN_KEY = 'lc_access_token';
const REFRESH_TOKEN_KEY = 'lc_refresh_token';

export const getAccessToken = (): string | null => {
  return localStorage.getItem(ACCESS_TOKEN_KEY) || sessionStorage.getItem(ACCESS_TOKEN_KEY);
};

export const getRefreshToken = (): string | null => {
  return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY);
};

export const setTokens = (access: string, refresh?: string, persistent?: boolean): void => {
  const usePersistent =
    persistent !== undefined
      ? persistent
      : !sessionStorage.getItem(ACCESS_TOKEN_KEY) || Boolean(localStorage.getItem(ACCESS_TOKEN_KEY));
  const primary = usePersistent ? localStorage : sessionStorage;
  const secondary = usePersistent ? sessionStorage : localStorage;

  primary.setItem(ACCESS_TOKEN_KEY, access);
  secondary.removeItem(ACCESS_TOKEN_KEY);
  if (refresh) {
    primary.setItem(REFRESH_TOKEN_KEY, refresh);
    secondary.removeItem(REFRESH_TOKEN_KEY);
  }
};

export const clearTokens = (): void => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
};

export class ApiError extends Error {
  status: number;
  errors?: Record<string, any>;

  constructor(message: string, status: number, errors?: Record<string, any>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

interface RequestOptions extends RequestInit {
  requiresAuth?: boolean;
  optionalAuth?: boolean;
}

// Single-flight refresh lock so parallel 401 requests only call /auth/token/refresh/ once
let activeRefreshPromise: Promise<string | null> | null = null;

async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    clearTokens();
    window.dispatchEvent(new CustomEvent('lc:auth-expired'));
    return null;
  }

  activeRefreshPromise = (async () => {
    try {
      const refreshRes = await fetch(`${BASE_URL}${API_PREFIX}/auth/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
      });
      const text = await refreshRes.text();
      const refreshData = text ? JSON.parse(text) : null;
      if (refreshRes.ok && refreshData?.data?.access) {
        setTokens(refreshData.data.access, refreshData.data.refresh);
        return refreshData.data.access as string;
      }
    } catch {
      // fall through to clearTokens
    }
    clearTokens();
    window.dispatchEvent(new CustomEvent('lc:auth-expired'));
    return null;
  })().finally(() => {
    activeRefreshPromise = null;
  });

  return activeRefreshPromise;
}

export async function apiClient<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<ApiResponse<T>> {
  const { requiresAuth = true, optionalAuth = false, headers = {}, ...restOptions } = options;

  const url = `${BASE_URL}${API_PREFIX}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const isFormData = restOptions.body instanceof FormData;

  const requestHeaders: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(headers as Record<string, string>),
  };

  if (requiresAuth) {
    const token = getAccessToken();
    const refreshToken = getRefreshToken();
    if (token) {
      requestHeaders['Authorization'] = `Bearer ${token}`;
    } else if (!refreshToken) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('auth:unauthorized'));
      }
      throw new ApiError('Chưa đăng nhập. Vui lòng đăng nhập để tiếp tục.', 401);
    }
  } else if (optionalAuth) {
    const token = getAccessToken();
    if (token) {
      requestHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  try {
    let response = await fetch(url, {
      ...restOptions,
      headers: requestHeaders,
    });

    // Handle token expiration with single-flight refresh
    if (response.status === 401 && requiresAuth && getRefreshToken()) {
      const newAccess = await refreshAccessTokenSingleFlight();
      if (newAccess) {
        requestHeaders['Authorization'] = `Bearer ${newAccess}`;
        response = await fetch(url, {
          ...restOptions,
          headers: requestHeaders,
        });
      }
    }

    const rawText = await response.text();
    let data: ApiResponse<T> | null = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new ApiError(
          `Máy chủ phản hồi lỗi (HTTP ${response.status}). Vui lòng thử lại sau.`,
          response.status
        );
      }
    }

    if (!response.ok) {
      let errorMsg = data?.message || `Có lỗi xảy ra khi xử lý yêu cầu (HTTP ${response.status}).`;
      if (data?.errors && typeof data.errors === 'object') {
        if (typeof data.errors.detail === 'string' && data.errors.detail) {
          errorMsg = data.errors.detail;
        } else {
          const skipMeta = new Set(['is_unverified', 'email']);
          const fieldDetails = Object.entries(data.errors)
            .filter(([k]) => !skipMeta.has(k))
            .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
          if (fieldDetails.length > 0) {
            errorMsg = fieldDetails.join(' • ');
          }
        }
      }
      throw new ApiError(errorMsg, response.status, data?.errors);
    }

    return (
      data || {
        success: true,
        message: 'Thành công',
        data: null as unknown as T,
      }
    );
  } catch (err: any) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(
      err.message || 'Không thể kết nối đến máy chủ LocalCraft. Vui lòng kiểm tra mạng.',
      0
    );
  }
}
