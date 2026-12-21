import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui'
import type { FarmerDetail } from '../types'

const auth = vi.hoisted(() => ({ permissions: [] as string[] }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ hasPermission: (p: string) => auth.permissions.includes(p) }) }))

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, get: server.get, post: server.post } }
})

import { FarmerDetailPage } from './FarmerDetailPage'

function farmer(overrides: Partial<FarmerDetail> = {}): FarmerDetail {
  return {
    id: 7,
    farmer_code: null,
    application_ref: 'APP-2026-000007',
    full_name: 'Ganesh Patil',
    relation_type: 'FATHER',
    relation_type_label: 'Father',
    relative_name: 'Rao Patil',
    mobile: '9812345678',
    is_mobile_verified: true,
    email: '',
    date_of_birth: null,
    gender: '',
    gender_label: '',
    address_line: 'Main Road',
    pincode: '416005',
    location: {
      village: 1,
      village_name: 'Uchgaon',
      taluka: 1,
      taluka_name: 'Karveer',
      district: 1,
      district_name: 'Kolhapur',
      state: 1,
      state_name: 'Maharashtra',
    },
    status: 'PENDING',
    status_label: 'Pending',
    status_reason: '',
    source: 'SELF',
    source_label: 'Self-registered',
    registered_at: '2026-12-01T10:00:00Z',
    created_by_name: null,
    verified_by_name: null,
    verified_at: null,
    decided_by_name: null,
    decided_at: null,
    bank_account: {
      account_holder_name: 'Ganesh Patil',
      account_number_masked: '••••••••9012',
      account_last4: '9012',
      ifsc: 'SBIN0001234',
      bank_name: 'SBI',
      branch_name: '',
      is_verified: false,
      verified_by_name: null,
      verified_at: null,
      updated_at: '2026-12-01T10:00:00Z',
    },
    documents: [],
    has_portal_account: false,
    has_possible_duplicates: false,
    possible_duplicate_ids: [],
    duplicates_remark: '',
    duplicates_cleared_at: null,
    requirements: [{ code: 'bank_unverified', message: 'Bank details have not been verified.' }],
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

function renderPage(record: FarmerDetail) {
  server.get.mockImplementation(async (url: string) => {
    if (url === '/farmers/7/') return record
    if (url === '/farmers/7/history/') return []
    throw new Error(`unexpected GET ${url}`)
  })
  const router = createMemoryRouter([{ path: '/farmers/:id', element: <FarmerDetailPage /> }], { initialEntries: ['/farmers/7'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('FarmerDetailPage', () => {
  beforeEach(() => {
    server.get.mockReset()
    server.post.mockReset()
  })

  it('an officer cannot verify until the checklist is complete', async () => {
    auth.permissions = ['farmers.view', 'farmers.verify', 'farmers.update']
    renderPage(farmer())
    expect(await screen.findByRole('button', { name: 'Verify registration' })).toBeDisabled()
    expect(screen.getByRole('list', { name: 'Outstanding checks' })).toHaveTextContent('Bank details have not been verified.')
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument()
  })

  it('a manager approves a verified farmer and sees the new Farmer ID', async () => {
    auth.permissions = ['farmers.view', 'farmers.approve', 'farmers.suspend']
    renderPage(farmer({ status: 'VERIFIED', requirements: [] }))
    server.post.mockResolvedValue(farmer({ status: 'APPROVED', farmer_code: 'SCF-000123', requirements: [] }))
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('dialog', { name: 'Approve farmer' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(server.post).toHaveBeenCalledWith('/farmers/7/approve/', { remarks: '' }))
    expect(await screen.findByText('Farmer ID SCF-000123')).toBeInTheDocument()
  })

  it('a rejection needs a reason', async () => {
    auth.permissions = ['farmers.view', 'farmers.approve']
    renderPage(farmer())
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reject registration' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }))
    expect(await within(dialog).findByText('Give a reason of at least 5 characters')).toBeInTheDocument()
    expect(server.post).not.toHaveBeenCalled()
  })

  it('read-only roles see the record without actions or the full account number', async () => {
    auth.permissions = ['farmers.view']
    renderPage(farmer({ status: 'APPROVED', farmer_code: 'SCF-000123', requirements: [] }))
    expect(await screen.findByText('SCF-000123')).toBeInTheDocument()
    expect(screen.getByText('••••••••9012')).toBeInTheDocument()
    for (const name of ['Edit', 'Suspend', 'Show', 'Mark verified', 'Verify registration', 'Change']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    }
  })

  it('staff with bank permission can reveal the account number', async () => {
    auth.permissions = ['farmers.view', 'farmers.view_bank']
    renderPage(farmer())
    server.post.mockResolvedValue({ account_number: '123456789012' })
    await userEvent.click(await screen.findByRole('button', { name: 'Show' }))
    expect(await screen.findByText('123456789012')).toBeInTheDocument()
    expect(server.post).toHaveBeenCalledWith('/farmers/7/bank-account/reveal/')
  })
})
