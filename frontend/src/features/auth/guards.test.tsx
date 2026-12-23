import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from './types'

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('./AuthProvider', () => ({ useAuth: () => auth.value }))

import { GuestOnly, RequireAuth, RequirePermission, RequirePortal } from './guards'

function me(overrides: Partial<Me> = {}): Me {
  return {
    id: 1,
    username: 'clerk',
    full_name: 'Clerk',
    email: null,
    mobile: null,
    role: { code: 'ACCOUNTANT', name: 'Accountant', portal: 'STAFF' },
    permissions: [],
    is_mobile_verified: false,
    must_change_password: false,
    last_login: null,
    password_changed_at: null,
    photo_updated_at: null,
    created_at: '',
    ...overrides,
  }
}

function setAuth(user: Me | null, status = user ? 'authenticated' : 'anonymous') {
  auth.value = { status, user, hasPermission: (p: string) => !!user && (user.role.code === 'SUPER_ADMIN' || user.permissions.includes(p)) }
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <p>staff login</p> },
      { path: '/farmer/login', element: <p>farmer login</p> },
      { path: '/unauthorized', element: <p>unauthorized</p> },
      { path: '/change-password', element: <p>change password</p> },
      { path: '/staff', element: <p>staff home</p> },
      {
        path: '/guest',
        element: (
          <GuestOnly>
            <p>guest page</p>
          </GuestOnly>
        ),
      },
      {
        element: <RequireAuth loginPortal="STAFF" />,
        children: [
          {
            path: '/admin',
            element: (
              <RequirePortal portals={['ADMIN']}>
                <p>admin dashboard</p>
              </RequirePortal>
            ),
          },
          {
            path: '/admin/users',
            element: (
              <RequirePermission permission="users.view">
                <p>users page</p>
              </RequirePermission>
            ),
          },
        ],
      },
      { element: <RequireAuth loginPortal="FARMER" />, children: [{ path: '/farmer', element: <p>farmer home</p> }] },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
  return router
}

describe('route guards', () => {
  beforeEach(() => setAuth(null))

  it('sends anonymous staff routes to the staff login', () => {
    renderAt('/admin/users')
    expect(screen.getByText('staff login')).toBeInTheDocument()
  })

  it('remembers the page to return to when a session ends, but not after signing out', () => {
    auth.value = { ...auth.value, endedReason: 'expired' }
    expect(renderAt('/admin/users').state.location.state).toEqual({ from: '/admin/users' })
  })

  it('starts the next user on their own home page after a deliberate sign-out', () => {
    auth.value = { ...auth.value, endedReason: 'signed_out' }
    const router = renderAt('/admin/users')
    expect(screen.getAllByText('staff login').length).toBeGreaterThan(0)
    expect(router.state.location.state).toBeNull()
  })

  it('sends anonymous farmer routes to the farmer login', () => {
    renderAt('/farmer')
    expect(screen.getByText('farmer login')).toBeInTheDocument()
  })

  it('shows a spinner while the session is being restored', () => {
    setAuth(null, 'loading')
    renderAt('/admin')
    expect(screen.getByRole('status')).toHaveTextContent('Checking your session')
  })

  it('blocks a page without the required permission', () => {
    setAuth(me())
    renderAt('/admin/users')
    expect(screen.getByText('unauthorized')).toBeInTheDocument()
  })

  it('allows a page with the required permission', () => {
    setAuth(me({ permissions: ['users.view'] }))
    renderAt('/admin/users')
    expect(screen.getByText('users page')).toBeInTheDocument()
  })

  it('blocks the admin dashboard for staff-portal roles', () => {
    setAuth(me())
    renderAt('/admin')
    expect(screen.getByText('unauthorized')).toBeInTheDocument()
  })

  it('forces a pending password change first', () => {
    setAuth(me({ must_change_password: true, role: { code: 'SUPER_ADMIN', name: 'Super Admin', portal: 'ADMIN' } }))
    renderAt('/admin')
    expect(screen.getByText('change password')).toBeInTheDocument()
  })

  it('redirects signed-in users away from guest pages', () => {
    setAuth(me())
    renderAt('/guest')
    expect(screen.getByText('staff home')).toBeInTheDocument()
  })
})
