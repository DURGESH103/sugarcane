import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ReportData } from '../types'
import { ReportTable, SummaryList } from './ReportTable'

const data: ReportData = {
  report: {
    key: 'farmer-supply',
    title: 'Farmer-wise cane supply',
    group: 'Cane procurement',
    description: '',
    date_basis: '',
    filters: [],
    can_export: true,
  },
  columns: [
    { key: 'farmer', label: 'Farmer', kind: 'text', total: false },
    { key: 'deliveries', label: 'Deliveries', kind: 'int', total: true },
    { key: 'accepted_qtl', label: 'Cane received (qtl)', kind: 'qtl', total: true },
    { key: 'last_received', label: 'Last received', kind: 'date', total: false },
  ],
  rows: [
    { farmer: 'Ganesh Rao Patil', deliveries: 2, accepted_qtl: '155.50', last_received: '2026-12-22' },
    { farmer: 'Sita Devi', deliveries: 1, accepted_qtl: '80.00', last_received: null },
  ],
  totals: { deliveries: 3, accepted_qtl: '235.50' },
  summary: [
    { label: 'Farmers', value: 2, kind: 'int' },
    { label: 'Cane received (qtl)', value: '235.50', kind: 'qtl' },
  ],
  applied: [],
  generated_at: '2026-12-23T10:00:00Z',
}

describe('ReportTable', () => {
  it('shows rows, right-aligned numbers and the totals for all pages', () => {
    render(<ReportTable data={data} caption="Supply" />)
    const table = screen.getByRole('table', { name: 'Supply' })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(4) // header, two rows, totals
    expect(within(rows[1]).getByText('155.50')).toHaveClass('text-right')
    expect(within(rows[2]).getByText('—')).toBeInTheDocument() // no date
    expect(within(rows[3]).getByText('Total (all pages)')).toBeInTheDocument()
    expect(within(rows[3]).getByText('235.50')).toBeInTheDocument()
  })

  it('says when nothing matches and hides the totals', () => {
    render(<ReportTable data={{ ...data, rows: [] }} caption="Supply" />)
    expect(screen.getByText('No records match these filters.')).toBeInTheDocument()
    expect(screen.queryByText('Total (all pages)')).not.toBeInTheDocument()
  })

  it('lists the summary figures', () => {
    render(<SummaryList data={data} />)
    expect(screen.getByText('Farmers').nextSibling).toHaveTextContent('2')
    expect(screen.getAllByText('235.50')).toHaveLength(1)
  })
})
