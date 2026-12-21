import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'

const auth = vi.hoisted(() => ({ login: vi.fn(), loginWithOtp: vi.fn() }))
vi.mock('../AuthProvider', () => ({ useAuth: () => ({ ...auth, endedReason: null }) }))

import { LoginPage } from './LoginPage'

function renderLogin(portal: 'staff' | 'farmer' = 'staff') {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage portal={portal} /> },
      { path: '/admin', element: <p>admin home</p> },
      { path: '/change-password', element: <p>change password</p> },
    ],
    { initialEntries: ['/login'] },
  )
  render(<RouterProvider router={router} />)
}

const admin = { role: { code: 'SUPER_ADMIN', name: 'Super Admin', portal: 'ADMIN' }, must_change_password: false }

describe('LoginPage', () => {
  beforeEach(() => {
    auth.login.mockReset()
  })

  it('validates required fields before calling the API', async () => {
    renderLogin()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Enter your username or email')).toBeInTheDocument()
    expect(screen.getByText('Enter your password')).toBeInTheDocument()
    expect(auth.login).not.toHaveBeenCalled()
  })

  it('signs in and goes to the portal home', async () => {
    auth.login.mockResolvedValue(admin)
    renderLogin()
    await userEvent.type(screen.getByLabelText(/Username or email/), 'admin')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Secret#123')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.getByText('admin home')).toBeInTheDocument())
    expect(auth.login).toHaveBeenCalledWith('staff', 'admin', 'Secret#123')
  })

  it('sends users with a temporary password to change it', async () => {
    auth.login.mockResolvedValue({ ...admin, must_change_password: true })
    renderLogin()
    await userEvent.type(screen.getByLabelText(/Username or email/), 'admin')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Secret#123')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.getByText('change password')).toBeInTheDocument())
  })

  it('shows the server error message', async () => {
    auth.login.mockRejectedValue(new ApiError({ status: 423, code: 'account_locked', message: 'Account locked for 15 minutes.' }))
    renderLogin()
    await userEvent.type(screen.getByLabelText(/Username or email/), 'admin')
    await userEvent.type(screen.getByLabelText(/^Password/), 'wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Account locked for 15 minutes.')
  })

  it('farmer page offers password and SMS code methods', async () => {
    renderLogin('farmer')
    expect(screen.getByRole('radio', { name: 'Password' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('radio', { name: 'SMS code' }))
    expect(screen.getByRole('button', { name: 'Send code' })).toBeInTheDocument()
  })
})
