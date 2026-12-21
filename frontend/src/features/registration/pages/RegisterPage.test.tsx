import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const reg = vi.hoisted(() => ({ requestCode: vi.fn(), verifyCode: vi.fn(), submit: vi.fn(), status: vi.fn() }))
vi.mock('../api', () => ({ registrationApi: reg, TOKEN_ERRORS: ['registration_expired', 'registration_token_invalid'] }))

const places = vi.hoisted(() => ({
  states: [{ id: 1, code: 'MH', name: 'Maharashtra', is_union_territory: false }],
  districts: [{ id: 10, name: 'Kolhapur', state: 1 }],
  talukas: [{ id: 100, name: 'Karveer', district: 10, is_active: true }],
  villages: [
    {
      id: 1000,
      name: 'Uchgaon',
      pincode: '416005',
      is_active: true,
      taluka: 100,
      taluka_name: 'Karveer',
      district: 10,
      district_name: 'Kolhapur',
      state_name: 'Maharashtra',
    },
  ],
}))
vi.mock('@/features/locations/api', () => ({
  useStates: () => ({ data: places.states }),
  useDistricts: (id: number | null) => ({ data: id ? places.districts : undefined }),
  useTalukas: (id: number | null) => ({ data: id ? places.talukas : undefined }),
  useVillages: (id: number | null) => ({ data: id ? places.villages : undefined }),
}))

import { RegisterPage } from './RegisterPage'

function renderWizard() {
  const router = createMemoryRouter([{ path: '/register', element: <RegisterPage /> }], { initialEntries: ['/register'] })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

async function verifyMobile(application: unknown = null) {
  reg.requestCode.mockResolvedValue({ detail: 'sent', expires_in: 300, resend_after: 60 })
  reg.verifyCode.mockResolvedValue({ registration_token: 'tok', expires_in: 3600, application })
  await userEvent.type(screen.getByLabelText(/Mobile number/), '9812345678')
  await userEvent.click(screen.getByRole('button', { name: 'Send code' }))
  await userEvent.type(await screen.findByLabelText(/Verification code/), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Verify' }))
}

describe('RegisterPage', () => {
  beforeEach(() => {
    Object.values(reg).forEach((fn) => fn.mockReset())
  })
  afterEach(() => {
    sessionStorage.clear()
    localStorage.clear()
  })

  it('shows the existing application instead of a new form', async () => {
    renderWizard()
    await verifyMobile({
      application_ref: 'APP-2026-000042',
      farmer_code: null,
      status: 'PENDING',
      status_label: 'Pending',
      registered_at: '2026-12-01T10:00:00Z',
      reason: '',
      documents: [],
    })
    expect(await screen.findByRole('heading', { name: 'You have already applied' })).toBeInTheDocument()
    expect(screen.getByText('APP-2026-000042')).toBeInTheDocument()
  })

  it('checks each step before moving on, and fills the PIN code from the village', async () => {
    renderWizard()
    await verifyMobile()
    expect(await screen.findByRole('heading', { name: 'Your details' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Full name must have at least 2 characters')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText(/^Full name/), 'Ganesh Patil')
    await userEvent.type(screen.getByLabelText(/Father's or husband's name/), 'Rao Patil')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Address' })).toBeInTheDocument()

    // Maharashtra is chosen by default; pick the rest of the address.
    await waitFor(() => expect(screen.getByLabelText(/^State/)).toHaveValue('1'))
    await userEvent.selectOptions(screen.getByLabelText(/^District/), '10')
    await userEvent.selectOptions(screen.getByLabelText(/^Taluka/), '100')
    await userEvent.selectOptions(screen.getByLabelText(/^Village/), '1000')
    expect(screen.getByLabelText(/PIN code/)).toHaveValue('416005')
    await userEvent.type(screen.getByLabelText(/House, street or locality/), 'Near temple')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Bank account' })).toBeInTheDocument()
  })

  it('needs both required documents before the review step', async () => {
    renderWizard()
    await verifyMobile()
    // Jump straight to the documents step by filling earlier steps.
    await userEvent.type(await screen.findByLabelText(/^Full name/), 'Ganesh Patil')
    await userEvent.type(screen.getByLabelText(/Father's or husband's name/), 'Rao Patil')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(screen.getByLabelText(/^State/)).toHaveValue('1'))
    await userEvent.selectOptions(screen.getByLabelText(/^District/), '10')
    await userEvent.selectOptions(screen.getByLabelText(/^Taluka/), '100')
    await userEvent.selectOptions(screen.getByLabelText(/^Village/), '1000')
    await userEvent.type(screen.getByLabelText(/House, street or locality/), 'Near temple')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await userEvent.type(await screen.findByLabelText(/Account holder name/), 'Ganesh Patil')
    await userEvent.type(screen.getByLabelText(/^Account number/), '123456789012')
    await userEvent.type(screen.getByLabelText(/Re-enter account number/), '123456789012')
    await userEvent.type(screen.getByLabelText(/IFSC code/), 'sbin0001234')
    await userEvent.type(screen.getByLabelText(/Bank name/), 'State Bank of India')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Documents' })).toBeInTheDocument()

    // Bank numbers are not kept in the saved draft.
    expect(localStorage.getItem('sc-registration-draft') ?? '').not.toContain('123456789012')

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Add your identity proof.')).toBeInTheDocument()
    expect(screen.getByText('Add your bank passbook or cancelled cheque.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Check and submit' })).not.toBeInTheDocument()
  })
})
