import { apiClient, getRefreshToken, setTokens, clearTokens, ApiResponse } from './client';

export interface UserProfile {
  user_id: number;
  email: string;
  full_name: string;
  phone?: string | null;
  avatar_url?: string | null;
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | null;
  birth_date?: string | null;
  address?: string | null;
  status: string;
  roles: string[];
  role_id?: number;
  managed_village_id?: number | null;
  managed_village_status?: 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'REJECTED' | null;
  email_verified_at?: string | null;
  password_changed_at?: string | null;
  last_login?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface AuthTokens {
  access: string;
  refresh?: string;
}

export interface LoginResponseData {
  tokens: AuthTokens;
  user: UserProfile;
}

export interface RegisterPayload {
  email: string;
  password: string;
  full_name: string;
  phone?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  birth_date?: string;
  role?: 'TOURIST' | 'CRAFT_VILLAGE';
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface VerifyEmailPayload {
  email: string;
  otp: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ResetPasswordPayload {
  email: string;
  otp: string;
  new_password: string;
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
}

export const authApi = {
  register: async (
    payload: RegisterPayload
  ): Promise<
    ApiResponse<{
      email: string;
      requires_verification: boolean;
      requested_role?: string;
    }>
  > => {
    return apiClient('/auth/register/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
  },

  verifyEmail: async (
    payload: VerifyEmailPayload,
    rememberMe: boolean = true
  ): Promise<ApiResponse<LoginResponseData>> => {
    const res = await apiClient<LoginResponseData>('/auth/verify-email/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
    if (res.data?.tokens?.access) {
      setTokens(res.data.tokens.access, res.data.tokens.refresh, rememberMe);
    }
    return res;
  },

  resendVerificationOtp: async (email: string): Promise<ApiResponse<null>> => {
    return apiClient('/auth/resend-verification-otp/', {
      method: 'POST',
      body: JSON.stringify({ email }),
      requiresAuth: false,
    });
  },

  login: async (
    payload: LoginPayload,
    rememberMe: boolean = true
  ): Promise<ApiResponse<LoginResponseData>> => {
    const res = await apiClient<LoginResponseData>('/auth/login/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
    if (res.data?.tokens?.access) {
      setTokens(res.data.tokens.access, res.data.tokens.refresh, rememberMe);
    }
    return res;
  },

  logout: async (): Promise<ApiResponse<null>> => {
    const refresh = getRefreshToken();
    try {
      await apiClient('/auth/logout/', {
        method: 'POST',
        body: JSON.stringify(refresh ? { refresh } : {}),
        requiresAuth: true,
      });
    } finally {
      clearTokens();
    }
    return { success: true, message: 'Đăng xuất thành công', data: null };
  },

  getMe: async (): Promise<ApiResponse<UserProfile>> => {
    return apiClient<UserProfile>('/auth/me/', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  updateMe: async (payload: Partial<UserProfile>): Promise<ApiResponse<UserProfile>> => {
    return apiClient<UserProfile>('/auth/me/', {
      method: 'PUT',
      body: JSON.stringify(payload),
      requiresAuth: true,
    });
  },

  changePassword: async (
    payload: ChangePasswordPayload
  ): Promise<ApiResponse<{ password_changed_at?: string; tokens?: AuthTokens } | null>> => {
    const res = await apiClient<{ password_changed_at?: string; tokens?: AuthTokens } | null>(
      '/auth/change-password/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        requiresAuth: true,
      }
    );
    if (res.data?.tokens?.access) {
      setTokens(res.data.tokens.access, res.data.tokens.refresh);
    }
    return res;
  },

  forgotPassword: async (payload: ForgotPasswordPayload): Promise<ApiResponse<null>> => {
    return apiClient('/auth/forgot-password/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
  },

  verifyResetOtp: async (payload: VerifyEmailPayload): Promise<ApiResponse<null>> => {
    return apiClient('/auth/verify-reset-otp/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
  },

  resetPassword: async (payload: ResetPasswordPayload): Promise<ApiResponse<null>> => {
    return apiClient('/auth/reset-password/', {
      method: 'POST',
      body: JSON.stringify(payload),
      requiresAuth: false,
    });
  },

  resendResetOtp: async (email: string): Promise<ApiResponse<null>> => {
    return apiClient('/auth/resend-reset-otp/', {
      method: 'POST',
      body: JSON.stringify({ email }),
      requiresAuth: false,
    });
  },
};
