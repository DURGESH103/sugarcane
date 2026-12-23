import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '@/components/ui'
import type { ComplaintDetail } from '../types'

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, get: server.get, post: server.post } }
})

import { MyComplaintPage } from './MyComplaintPage'

function complaint(overrides: Partial<ComplaintDetail> = {}): ComplaintDetail {
  return {
    id: 3,
    number: 'CMP-2026-000003',
    category: 'WEIGHMENT',
    category_label: 'Weighment',
    subject: 'Net weight looks low',
    status: 'OPEN',
    status_label: 'Open',
    delivery: 11,
    delivery_number: 'DL-K-000011',
    payment: null,
    payment_number: '',
    unread_by_farmer: false,
    reopen_count: 0,
    created_at: '2026-12-20T10:00:00Z',
    last_activity_at: '2026-12-21T10:00:00Z',
    resolved_at: null,
    closed_at: null,
    description: 'The slip shows 80 quintals but my trolley held more.',
    can_reopen: false,
    attachments: [],
    messages: [
      {
        id: 1,
        author_label: 'Ganesh Patil',
        from_farmer: true,
        internal: false,
        body: 'The slip shows 80 quintals but my trolley held more.',
        status_change: '',
        status_change_label: '',
        created_at: '2026-12-20T10:00:00Z',
      },
      {
        id: 2,
        author_label: 'Factory office',
        from_farmer: false,
        internal: false,
        body: 'We re-checked the tare weight; it was correct.',
        status_change: '',
        status_change_label: '',
        created_at: '2026-12-21T10:00:00Z',
      },
    ],
    ...overrides,
  }
}

function renderPage(record: ComplaintDetail) {
  server.get.mockImplementation(async (url: string) => {
    if (url === '/farmer/me/complaints/3/') return record
    if (url === '/farmer/me/help/') return { contact: {}, faqs: [], categories: [], reopen_days: 15 }
    throw new Error(`unexpected GET ${url}`)
  })
  const router = createMemoryRouter([{ path: '/farmer/help/complaints/:id', element: <MyComplaintPage /> }], { initialEntries: ['/farmer/help/complaints/3'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('MyComplaintPage', () => {
  beforeEach(() => {
    server.get.mockReset()
    server.post.mockReset()
  })

  it('shows the conversation and lets the farmer reply while it is open', async () => {
    renderPage(complaint())
    const thread = await screen.findByRole('list', { name: 'Conversation' })
    expect(within(thread).getByText('We re-checked the tare weight; it was correct.')).toBeInTheDocument()
    expect(within(thread).getByText('You')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'DL-K-000011' })).toHaveAttribute('href', '/farmer/cane/deliveries/11')

    server.post.mockResolvedValue(complaint())
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Write a message or attach a file.')).toBeInTheDocument()
    expect(server.post).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText('Add a message'), 'Please weigh the empty trolley again.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(server.post).toHaveBeenCalledTimes(1))
    const [url, body] = server.post.mock.calls[0] as [string, FormData]
    expect(url).toBe('/farmer/me/complaints/3/reply/')
    expect(body.get('body')).toBe('Please weigh the empty trolley again.')
  })

  it('a resolved complaint can be reopened with a reason within the window', async () => {
    renderPage(complaint({ status: 'RESOLVED', status_label: 'Resolved', resolved_at: '2026-12-21T10:00:00Z', can_reopen: true }))
    expect(await screen.findByRole('button', { name: 'Yes, close it' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Add a message')).not.toBeInTheDocument()
    expect(await screen.findByText('You can reopen it up to 15 days after it was resolved.')).toBeInTheDocument()

    server.post.mockResolvedValue(complaint({ status: 'OPEN', reopen_count: 1 }))
    await userEvent.click(screen.getByRole('button', { name: 'No, still not right' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reopen the complaint' })
    await userEvent.type(within(dialog).getByLabelText(/What is still wrong/), 'Weight is still short by 5 quintals')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reopen' }))
    await waitFor(() => expect(server.post).toHaveBeenCalledWith('/farmer/me/complaints/3/reopen/', { reason: 'Weight is still short by 5 quintals' }))
  })

  it('after the reopen window only closing or a new complaint is offered', async () => {
    renderPage(complaint({ status: 'RESOLVED', status_label: 'Resolved', resolved_at: '2026-11-01T10:00:00Z', can_reopen: false }))
    expect(await screen.findByText(/can no longer be reopened/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No, still not right' })).not.toBeInTheDocument()
  })

  it('a closed complaint cannot be replied to', async () => {
    renderPage(complaint({ status: 'CLOSED', status_label: 'Closed', closed_at: '2026-12-22T10:00:00Z' }))
    expect(await screen.findByText(/This complaint is closed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
  })
})
