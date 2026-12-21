import { api, http } from '@/lib/api'
import type { OtpIssued } from '@/features/auth/types'
import type { ApplicationSummary, RegistrationVerified } from './types'

// Public endpoints: never send (or refresh) a staff/farmer session with them.
const PUBLIC = { skipAuth: true, skipRefresh: true } as const
const withToken = (token: string) => ({ ...PUBLIC, headers: { 'X-Registration-Token': token } })

export const registrationApi = {
  requestCode: (mobile: string) => api.post<OtpIssued>('/registration/otp/request/', { mobile }, PUBLIC),
  verifyCode: (mobile: string, code: string) => api.post<RegistrationVerified>('/registration/otp/verify/', { mobile, code }, PUBLIC),
  submit: (token: string, body: FormData) => api.post<ApplicationSummary>('/registration/', body, { ...withToken(token), timeout: 120_000 }),
  status: async (token: string) => {
    const response = await http.get<{ data: ApplicationSummary }>('/registration/status/', withToken(token))
    return response.data.data
  },
}

/** Codes that mean the mobile number must be verified again. */
export const TOKEN_ERRORS = ['registration_expired', 'registration_token_invalid']
