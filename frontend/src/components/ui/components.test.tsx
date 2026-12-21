import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { DataTable } from './DataTable'
import { ConfirmDialog } from './Dialog'
import { PasswordInput } from './Input'
import { Pagination } from './Pagination'

describe('Button', () => {
  it('is disabled and busy while loading', () => {
    render(<Button loading>Save</Button>)
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
  })
})

describe('PasswordInput', () => {
  it('toggles visibility with an accessible button', async () => {
    render(<PasswordInput aria-label="Password" defaultValue="secret" />)
    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('DataTable', () => {
  const columns = [{ key: 'name', header: 'Name', cell: (r: { id: number; name: string }) => r.name }]

  it('renders rows for desktop and mobile layouts', () => {
    render(<DataTable caption="People" columns={columns} rows={[{ id: 1, name: 'Asha' }]} rowKey={(r) => r.id} />)
    expect(screen.getByRole('table', { name: 'People' })).toBeInTheDocument()
    expect(screen.getAllByText('Asha')).toHaveLength(2)
  })

  it('shows the empty state', () => {
    render(<DataTable caption="People" columns={columns} rows={[]} rowKey={(r) => r.id} empty={{ title: 'No people' }} />)
    expect(screen.getByText('No people')).toBeInTheDocument()
  })

  it('shows the error state with retry', async () => {
    const retry = vi.fn()
    render(<DataTable caption="People" columns={columns} rows={undefined} rowKey={(r) => r.id} error="Server down" onRetry={retry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Server down')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalled()
  })
})

describe('Pagination', () => {
  it('describes the visible range and disables impossible moves', async () => {
    const onPage = vi.fn()
    render(<Pagination meta={{ page: 1, page_size: 20, total: 45, total_pages: 3 }} onPageChange={onPage} />)
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toHaveTextContent('1–20 of 45')
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPage).toHaveBeenCalledWith(2)
  })
})

describe('ConfirmDialog', () => {
  it('calls confirm and cancel handlers', async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmDialog open title="Deactivate?" message="Sure?" confirmLabel="Deactivate" onConfirm={onConfirm} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
