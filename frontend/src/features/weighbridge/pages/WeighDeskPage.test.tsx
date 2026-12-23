import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui'

const auth = vi.hoisted(() => ({ permissions: ['weighbridge.weigh', 'weighbridge.manual', 'weighbridge.view'] as string[] }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ hasPermission: (p: string) => auth.permissions.includes(p) }) }))

const server = vi.hoisted(() => ({ get: vi.fn(), page: vi.fn(), post: vi.fn(), live: { stable: false } }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, get: server.get, page: server.page, post: server.post } }
})

import { WeighDeskPage } from './WeighDeskPage'

const device = { id: 4, code: 'WB-1', name: 'Main', is_active: true, capacity_kg: '60000.000', min_weight_kg: '200.000' }
const delivery = {
  id: 31,
  delivery_number: 'DL-2627-000031',
  farmer: { full_name: 'Ramesh Yadav' },
  variety: { code: 'Co 0238' },
  vehicle: { registration_number: 'BR22AB1234' },
  arrived_at: new Date().toISOString(),
}
const page = <T,>(items: T[]) => ({ items, pagination: { page: 1, page_size: 20, total: items.length, total_pages: 1 } })

function renderDesk(path = '/weighbridge/desk') {
  const router = createMemoryRouter([{ path: '/weighbridge/desk', element: <WeighDeskPage /> }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('WeighDeskPage', () => {
  beforeEach(() => {
    localStorage.clear()
    server.live.stable = false
    server.get.mockReset().mockImplementation(async (url: string) => {
      if (url === '/weighbridge/devices/') return [device]
      if (url === '/weighbridge/devices/4/live/')
        return {
          connection: 'ONLINE',
          agent_status: 'CONNECTED',
          agent_message: '',
          last_seen_at: new Date().toISOString(),
          reading: {
            reading_id: 'abc',
            weight_kg: '24560.000',
            is_stable: server.live.stable,
            is_valid: true,
            invalid_reason: '',
            received_at: '',
            device_timestamp: null,
          },
        }
      throw new Error(`unexpected GET ${url}`)
    })
    server.page.mockReset().mockImplementation(async (url: string) => (url === '/deliveries/' ? page([delivery]) : page([])))
    server.post.mockReset().mockResolvedValue({ id: 9, gross_kg: '24560.000' })
  })

  it('captures the gross only once the weight is stable, using the reading shown', async () => {
    const user = userEvent.setup()
    renderDesk()
    await user.click(await screen.findByRole('button', { name: /BR 22 AB 1234/ }))
    const capture = await screen.findByRole('button', { name: /Capture gross/ })
    expect(capture).toBeDisabled()
    expect(await screen.findByText(/Settling/)).toBeInTheDocument()

    server.live.stable = true
    await waitFor(() => expect(screen.getByRole('button', { name: /Capture gross 24,560 kg/ })).toBeEnabled(), { timeout: 10_000 })
    await user.click(screen.getByRole('button', { name: /Capture gross 24,560 kg/ }))
    await waitFor(() => expect(server.post).toHaveBeenCalled())
    expect(server.post.mock.calls[0]).toEqual(['/weighments/', { source: 'DEVICE', device: 4, reading: 'abc', delivery: 31 }])
  })

  it('manual entry needs a valid weight and a reason', async () => {
    const user = userEvent.setup()
    renderDesk('/weighbridge/desk?mode=manual')
    await user.click(await screen.findByRole('button', { name: /BR 22 AB 1234/ }))
    await user.type(screen.getByLabelText(/Gross weight \(kg\)/), '99999')
    await user.click(screen.getByRole('button', { name: 'Save gross weight' }))
    expect(await screen.findByText(/above the weighbridge capacity/)).toBeInTheDocument()

    await user.clear(screen.getByLabelText(/Gross weight \(kg\)/))
    await user.type(screen.getByLabelText(/Gross weight \(kg\)/), '24500')
    await user.click(screen.getByRole('button', { name: 'Save gross weight' }))
    expect(await screen.findByText(/Say why the weight is entered by hand/)).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Reason for manual entry/), 'Indicator display failed')
    await user.click(screen.getByRole('button', { name: 'Save gross weight' }))
    await waitFor(() =>
      expect(server.post).toHaveBeenCalledWith('/weighments/', {
        source: 'MANUAL',
        device: 4,
        weight_kg: '24500',
        notes: 'Indicator display failed',
        delivery: 31,
      }),
    )
  })

  it('hides manual entry from operators without that permission', async () => {
    auth.permissions = ['weighbridge.weigh']
    renderDesk('/weighbridge/desk?mode=manual')
    expect(await screen.findByRole('tab', { name: /Weighbridge/ })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Manual entry/ })).not.toBeInTheDocument()
    auth.permissions = ['weighbridge.weigh', 'weighbridge.manual', 'weighbridge.view']
  })
})
