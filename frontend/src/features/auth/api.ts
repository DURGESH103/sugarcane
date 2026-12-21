import { api } from '@/lib/api'
import type { LoginPortal, Me, OtpIssued, Session } from './types'

export const authApi = {
  login: (portal: LoginPortal, identifier: string, password: string) =>
    api.post<Session>('/auth/login/', { portal, identifier, password }, { skipAuth: true, skipRefresh: true }),
  requestOtp: (mobile: string) => api.post<OtpIssued>('/auth/otp/request/', { mobile }, { skipAuth: true, skipRefresh: true }),
  verifyOtp: (mobile: string, code: string) => api.post<Session>('/auth/otp/verify/', { mobile, code }, { skipAuth: true, skipRefresh: true }),
  forgotPassword: (identifier: string) => api.post<OtpIssued>('/auth/password/forgot/', { identifier }, { skipAuth: true, skipRefresh: true }),
  resetPassword: (identifier: string, code: string, new_password: string) =>
    api.post<{ detail: string }>('/auth/password/reset/', { identifier, code, new_password }, { skipAuth: true, skipRefresh: true }),
  changePassword: (current_password: string, new_password: string) => api.post<Session>('/auth/password/change/', { current_password, new_password }),
  me: () => api.get<Me>('/auth/me/'),
  updateProfile: (data: { full_name?: string; email?: string | null }) => api.patch<Me>('/auth/me/', data),
}
