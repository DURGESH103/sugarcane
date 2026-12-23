import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui'

const auth = vi.hoisted(() => ({ permissions: ['deliveries.create', 'vehicles.manage'] as string[] }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ hasPermission: (p: string) => auth.permissions.includes(p) }) }))

const server = vi.hoisted(() => ({ get: vi.fn(), page: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, get: server.get, page: server.page, post: server.post } }
})

import { ApiError } from '@/lib/api'
import { NewDeliveryPage } from './NewDeliveryPage'

const season = { id: 3, name: '2026-27', code: '2627', status: 'ACTIVE', status_label: 'Active' }
const farmerRow = (id: number, name: string, status: string) => ({
  id,
  farmer_code: status === 'APPROVED' ? `SCF-00000${id}` : null,
  application_ref: `APP-2026-00000${id}`,
  full_name: name,
  relation_type: 'FATHER',
  relative_name: 'X',
  mobile: '9812345678',
  village: 1,
  village_name: 'Bagaha',
  taluka_name: 'Bagaha',
  district_name: 'West Champaran',
  status,
  status_label: status,
  source: 'STAFF',
  source_label: '',
  registered_at: '',
  pending_documents: 0,
  bank_verified: true,
  has_possible_duplicates: false,
})
const vehicle = {
  id: 9,
  registration_number: 'BR22AB1234',
  vehicle_type: 'TRUCK',
  vehicle_type_label: 'Truck',
  transporter: null,
  owner_name: '',
  remarks: '',
  is_active: true,
  open_delivery_number: null,
  created_at: '',
  updated_at: '',
}
const page = <T,>(items: T[]) => ({ items, pagination: { page: 1, page_size: 20, total: items.length, total_pages: 1 } })

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/deliveries/new', element: <NewDeliveryPage /> },
      { path: '/deliveries/:id', element: <p>Delivery page</p> },
    ],
    { initialEntries: ['/deliveries/new'] },
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  )
  return router
}

describe('NewDeliveryPage', () => {
  beforeEach(() => {
    server.get.mockReset()
    server.page.mockReset()
    server.post.mockReset()
    server.get.mockImplementation(async (url: string) => {
      if (url === '/seasons/') return [season]
      if (url === '/cane-varieties/') return [{ id: 5, code: 'Co 0238', name: 'Co 0238', description: '', is_active: true, created_at: '', updated_at: '' }]
      throw new Error(`unexpected GET ${url}`)
    })
    server.page.mockImplementation(async (url: string) => {
      if (url === '/farmers/') return page([farmerRow(1, 'Ramesh Yadav', 'APPROVED'), farmerRow(2, 'Suresh Rai', 'SUSPENDED')])
      if (url === '/crops/') return page([])
      if (url === '/vehicles/') return page([vehicle])
      throw new Error(`unexpected page ${url}`)
    })
  })

  it('walks through the steps and sends one request id even when saving is retried', async () => {
    const user = userEvent.setup()
    const router = renderPage()

    await user.type(await screen.findByRole('searchbox', { name: 'Search farmer' }), 'ra')
    // A suspended farmer is listed but cannot be chosen.
    expect(await screen.findByText(/Suspended: cane cannot be accepted/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Suresh Rai/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /Ramesh Yadav/ }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    // No registered crop: the variety must be chosen instead.
    await user.click(await screen.findByRole('radio', { name: /Crop not registered/ }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Choose the cane variety.')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText(/Cane variety/), '5')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    await user.type(await screen.findByRole('searchbox', { name: 'Search vehicle number' }), 'br 22')
    await user.click(await screen.findByRole('button', { name: /BR 22 AB 1234/ }))
    await user.type(screen.getByLabelText('Slip / permit number'), 's-9')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('Check and save')).toBeInTheDocument()
    server.post.mockRejectedValueOnce(new ApiError({ status: 0, code: 'network_error', message: 'Unable to reach the server.' }))
    await user.click(screen.getByRole('button', { name: 'Save delivery' }))
    expect(await screen.findByText('Unable to reach the server.')).toBeInTheDocument()

    server.post.mockResolvedValueOnce({ id: 41 })
    await user.click(screen.getByRole('button', { name: 'Save delivery' }))
    await screen.findByText('Delivery page')
    expect(router.state.location.pathname).toBe('/deliveries/41')

    const [first, second] = server.post.mock.calls.map((call) => call[1] as Record<string, unknown>)
    expect(first).toMatchObject({ farmer: 1, crop: null, variety: 5, vehicle: 9, record_arrival: true, slip_number: 'S-9' })
    expect(second!.client_request_id).toBe(first!.client_request_id)
  })

  it('explains that deliveries need an active season', async () => {
    server.get.mockImplementation(async () => [])
    renderPage()
    expect(await screen.findByText('No season is active')).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })
})
