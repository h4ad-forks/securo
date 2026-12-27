import { useTranslation } from 'react-i18next'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { formatCompactCurrency, formatCurrency } from '@/lib/format'
import { formatDay, type AttributionChartRow } from '@/lib/attribution'

/**
 * Colour carries the leg, not the series identity. Sky is what actually
 * happened; the two frozen lines are counterfactuals, so they read as quieter
 * dashed neighbours of the real one.
 */
const SERIES = [
  { key: 'value', labelKey: 'attribution.chartActual', color: '#0EA5E9', dashed: false },
  { key: 'valueConstFx', labelKey: 'attribution.chartConstFx', color: '#8B5CF6', dashed: true },
  { key: 'valueConstPrice', labelKey: 'attribution.chartConstPrice', color: '#F59E0B', dashed: true },
] as const

/**
 * The portfolio value plus the two counterfactual walks. The gap between the
 * actual line and "FX frozen" is the price leg; the gap to "prices frozen" is
 * the FX leg.
 */
export function AttributionChart({
  rows,
  currency,
  locale,
  dateLocale,
  mask,
}: {
  rows: AttributionChartRow[]
  currency: string
  locale: string
  dateLocale: string
  mask: (value: string) => string
}) {
  const { t } = useTranslation()

  return (
    <div>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value: string) =>
                new Date(`${value}T00:00:00`).toLocaleDateString(dateLocale, {
                  day: 'numeric',
                  month: 'short',
                })
              }
            />
            <YAxis
              tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              width={64}
              tickFormatter={(value: number) => mask(formatCompactCurrency(value, currency, locale))}
            />
            <RechartsTooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null
                const row = rows.find((r) => r.date === label)
                if (!row) return null
                return (
                  <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground shadow-md">
                    <p className="mb-1.5 font-semibold">{formatDay(row.date, dateLocale)}</p>
                    {SERIES.map((series) => (
                      <div key={series.key} className="mb-0.5 flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5">
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ backgroundColor: series.color }}
                          />
                          {t(series.labelKey)}
                        </span>
                        <span className="tabular-nums font-medium">
                          {mask(formatCurrency(row[series.key], currency, locale))}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              }}
            />
            {SERIES.map((series) => (
              <Line
                key={series.key}
                type="monotone"
                dataKey={series.key}
                stroke={series.color}
                strokeWidth={series.dashed ? 1.5 : 2}
                strokeDasharray={series.dashed ? '4 3' : undefined}
                dot={false}
                activeDot={{ r: 3, strokeWidth: 1.5, fill: 'var(--card)' }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1">
        {SERIES.map((series) => (
          <div key={series.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: series.color }} />
            <span className="text-[11px] text-muted-foreground">{t(series.labelKey)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
