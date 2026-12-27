import { useTranslation } from 'react-i18next'

import {
  formatPct,
  formatSignedMoney,
  splitBarScale,
  splitBars,
  type AttributionRow,
  type SplitLeg,
} from '@/lib/attribution'

/** One colour per leg, shared with the chart's counterfactual lines. */
const LEG_COLOR: Record<SplitLeg, string> = {
  fx: '#8B5CF6',
  price: '#F59E0B',
  flows: '#64748B',
}

const LEG_LABEL_KEY: Record<SplitLeg, string> = {
  fx: 'attribution.legFx',
  price: 'attribution.legPrice',
  flows: 'attribution.legFlows',
}

function tone(value: number): string {
  if (value > 0) return 'text-emerald-600'
  if (value < 0) return 'text-rose-500'
  return 'text-muted-foreground'
}

/**
 * Per holding: the FX and price contributions as bars around a centre line,
 * so a negative leg is as readable as a positive one, and the total that the
 * two add up to.
 *
 * Plain divs rather than a chart: recharts wants a numeric axis per series,
 * and a mixed-sign horizontal bar per row would cost more in axis fighting
 * than the two absolutely-positioned spans below.
 */
export function AttributionSplit({
  rows,
  currency,
  locale,
  mask,
}: {
  rows: AttributionRow[]
  currency: string
  locale: string
  mask: (value: string) => string
}) {
  const { t } = useTranslation()
  const scale = splitBarScale(rows)

  return (
    <div className="divide-y divide-border">
      {rows.map((row) => {
        const segments = splitBars(row, scale).filter(
          (segment) => segment.leg !== 'flows' || segment.ratio !== 0,
        )
        return (
          <div
            key={row.asset_id}
            className="grid gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-center"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{row.name}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {[row.ticker, row.exposure_currency].filter(Boolean).join(' · ')}
              </p>
            </div>

            <div className="space-y-1.5">
              {segments.map((segment) => (
                <div key={segment.leg} className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-[11px] text-muted-foreground">
                    {t(LEG_LABEL_KEY[segment.leg])}
                  </span>
                  <div className="relative h-2 flex-1 rounded-full bg-muted/40">
                    <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-border" />
                    <span
                      className="absolute top-0 h-full rounded-full"
                      style={{
                        left: segment.direction === 'down' ? `${50 - segment.widthPct}%` : '50%',
                        width: `${segment.widthPct}%`,
                        backgroundColor: LEG_COLOR[segment.leg],
                      }}
                    />
                  </div>
                  <span className={`w-16 shrink-0 text-right text-[11px] tabular-nums ${tone(segment.ratio)}`}>
                    {formatPct(segment.ratio, locale, true)}
                  </span>
                </div>
              ))}
            </div>

            <div className="text-right sm:min-w-28">
              <p className={`text-sm font-semibold tabular-nums ${tone(row.change_pct)}`}>
                {formatPct(row.change_pct, locale, true)}
              </p>
              <p className="text-[11px] tabular-nums text-muted-foreground">
                {mask(formatSignedMoney(row.change, currency, locale))}
              </p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
