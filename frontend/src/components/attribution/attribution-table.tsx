import { useTranslation } from 'react-i18next'

import {
  formatMoney,
  formatPct,
  formatSignedMoney,
  type AttributionRow,
} from '@/lib/attribution'

function tone(value: number): string {
  if (value > 0) return 'text-emerald-600'
  if (value < 0) return 'text-rose-500'
  return 'text-muted-foreground'
}

/**
 * The numbers behind the bars, one row per holding. Prices are per share in
 * the primary currency, so `end / start - 1` for a constant quantity is the
 * row's total move before looking at the money columns.
 */
export function AttributionTable({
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

  const price = (value: number) => mask(formatMoney(value, currency, locale))

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[46rem] text-sm">
        <thead>
          <tr className="border-b border-border text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="py-2 pr-3 text-left font-medium">
              {t('attribution.colHolding')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colStartPrice')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colEndPrice')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colTotalPct')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colFxPct')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colPricePct')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colChange')}
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('attribution.colFxChange')}
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-medium">
              {t('attribution.colPriceChange')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={row.asset_id}>
              <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                <span className="block truncate font-medium text-foreground">{row.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {[row.ticker, row.exposure_currency].filter(Boolean).join(' · ')}
                </span>
              </th>
              <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                {price(row.start_price)}
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                {price(row.end_price)}
              </td>
              <td className={`px-2 py-2.5 text-right font-medium tabular-nums ${tone(row.change_pct)}`}>
                {formatPct(row.change_pct, locale, true)}
              </td>
              <td className={`px-2 py-2.5 text-right tabular-nums ${tone(row.fx_pct)}`}>
                {formatPct(row.fx_pct, locale, true)}
              </td>
              <td className={`px-2 py-2.5 text-right tabular-nums ${tone(row.price_pct)}`}>
                {formatPct(row.price_pct, locale, true)}
              </td>
              <td className={`px-2 py-2.5 text-right tabular-nums ${tone(row.change)}`}>
                {mask(formatSignedMoney(row.change, currency, locale))}
              </td>
              <td className={`px-2 py-2.5 text-right tabular-nums ${tone(row.fx_change)}`}>
                {mask(formatSignedMoney(row.fx_change, currency, locale))}
              </td>
              <td className={`py-2.5 pl-2 text-right tabular-nums ${tone(row.price_change)}`}>
                {mask(formatSignedMoney(row.price_change, currency, locale))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
