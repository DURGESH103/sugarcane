import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export interface BarDatum {
  key: string | number
  label: string
  value: number
}

const BAR = 'var(--color-brand-600)'
const AXIS = '#64748b' // slate-500: recessive axis text
const GRID = '#e2e8f0' // slate-200

/**
 * One series, one hue: magnitude only, so no legend. Values are shown in the tooltip, and every
 * chart that uses this sits next to a table of the same numbers for screen readers and print.
 */
export function SimpleBarChart({
  data,
  layout = 'vertical-bars',
  valueLabel,
  format = (v) => String(v),
  height = 240,
  ariaLabel,
}: {
  data: BarDatum[]
  layout?: 'vertical-bars' | 'horizontal-bars'
  valueLabel: string
  format?: (value: number) => string
  height?: number
  ariaLabel: string
}) {
  const horizontal = layout === 'horizontal-bars'
  return (
    <div role="img" aria-label={ariaLabel} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout={horizontal ? 'vertical' : 'horizontal'}
          margin={{ top: 4, right: 12, bottom: 0, left: horizontal ? 8 : -12 }}
          barCategoryGap={horizontal ? 6 : 4}
        >
          <CartesianGrid stroke={GRID} vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" tick={{ fill: AXIS, fontSize: 12 }} tickFormatter={format} axisLine={false} tickLine={false} allowDecimals />
              <YAxis type="category" dataKey="label" tick={{ fill: AXIS, fontSize: 12 }} width={96} axisLine={false} tickLine={false} />
            </>
          ) : (
            <>
              <XAxis
                dataKey="label"
                tick={{ fill: AXIS, fontSize: 11 }}
                axisLine={{ stroke: GRID }}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={8}
              />
              <YAxis tick={{ fill: AXIS, fontSize: 12 }} tickFormatter={format} axisLine={false} tickLine={false} allowDecimals={false} />
            </>
          )}
          <Tooltip
            cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
            formatter={(value) => [format(Number(value)), valueLabel]}
            contentStyle={{ borderRadius: 8, borderColor: GRID, fontSize: 13 }}
            labelStyle={{ color: '#0f172a', fontWeight: 600 }}
          />
          <Bar
            dataKey="value"
            name={valueLabel}
            fill={BAR}
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            maxBarSize={horizontal ? 22 : 28}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
