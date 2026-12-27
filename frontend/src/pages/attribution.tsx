import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, AlertTriangle, Info } from 'lucide-react'

import { assets } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { localDateString } from '@/lib/date-utils'
import {
  DEFAULT_ATTRIBUTION_RANGE,
  attributionEmptyState,
  attributionRanges,
  describeWarnings,
  excludedReasonKey,
  formatDay,
  formatMoney,
  formatPct,
  formatRate,
  formatSignedMoney,
  rateSummary,
  toChartRows,
  type AttributionRangeKey,
} from '@/lib/attribution'
import { useAuth } from '@/contexts/auth-context'
import { useDateLocale, useDisplayLocale } from '@/hooks/use-display-locale'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import { PageHeader } from '@/components/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { AttributionChart } from '@/components/attribution/attribution-chart'
import { AttributionSplit } from '@/components/attribution/attribution-split'
import { AttributionTable } from '@/components/attribution/attribution-table'

function tone(value: number): string {
  if (value > 0) return 'text-emerald-600'
  if (value < 0) return 'text-rose-500'
  return 'text-muted-foreground'
}

/**
 * Why the portfolio moved: prices, the currency, or buys and sells.
 *
 * The window is resolved from the chips against today and sent as explicit
 * dates, because the endpoint takes a window rather than a preset. Everything
 * on the page comes from the percentages the backend sent: they are
 * contributions to each scope's own start value, so the three legs add up to
 * the total exactly and nothing here re-derives them.
 */
export default function AttributionPage() {
  const { t } = useTranslation()
  const locale = useDisplayLocale()
  const dateLocale = useDateLocale()
  const { mask } = usePrivacyMode()
  const { user } = useAuth()
  // Unknown until auth resolves: leave the parameter out then, so the endpoint
  // answers in the workspace's own primary currency instead of a guess.
  const preferredCurrency = user?.preferences?.currency_display

  const [rangeKey, setRangeKey] = useState<AttributionRangeKey>(DEFAULT_ATTRIBUTION_RANGE)
  const today = localDateString()
  const ranges = useMemo(() => attributionRanges(today), [today])
  const activeRange = ranges.find((range) => range.key === rangeKey) ?? ranges[0]

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['assets-attribution', activeRange.from, activeRange.to, preferredCurrency ?? null],
    queryFn: () =>
      assets.attribution({
        from: activeRange.from,
        to: activeRange.to,
        ...(preferredCurrency ? { currency: preferredCurrency } : {}),
      }),
  })

  // The response names the currency it actually used, which is the only safe
  // one to label these amounts with.
  const currency = data?.currency ?? preferredCurrency ?? 'USD'
  const chartRows = useMemo(() => toChartRows(data?.series ?? []), [data])
  const rates = useMemo(() => rateSummary(data?.series ?? []), [data])
  const warnings = useMemo(
    () => (data ? describeWarnings(data.warnings, t, (iso) => formatDay(iso, dateLocale)) : []),
    [data, t, dateLocale],
  )
  // A look-ahead is worth reading differently from a merely stale rate, so a
  // window that borrowed a future rate tints the whole footnote amber.
  const looksAhead = (data?.warnings ?? []).some((warning) => warning.startsWith('rate_after:'))
  const emptyState = data ? attributionEmptyState(data) : null

  const money = (value: number) => mask(formatMoney(value, currency, locale))
  const signed = (value: number) => mask(formatSignedMoney(value, currency, locale))

  const legs = data
    ? [
        { key: 'fx', label: t('attribution.legFx'), amount: data.totals.fx_change, pct: data.totals.fx_pct },
        { key: 'price', label: t('attribution.legPrice'), amount: data.totals.price_change, pct: data.totals.price_pct },
        { key: 'flows', label: t('attribution.legFlows'), amount: data.totals.flows, pct: data.totals.flows_pct },
      ]
    : []

  return (
    <div>
      <PageHeader section={t('nav.assets')} title={t('attribution.title')} />
      <p className="-mt-4 mb-5 text-sm text-muted-foreground">{t('attribution.subtitle')}</p>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label={t('attribution.rangeLabel')}
          className="inline-flex w-fit items-center overflow-hidden rounded-lg border border-border bg-card"
        >
          {ranges.map((range) => (
            <button
              key={range.key}
              type="button"
              aria-pressed={range.key === activeRange.key}
              onClick={() => setRangeKey(range.key)}
              className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                range.key === activeRange.key
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
              }`}
            >
              {t(range.labelKey)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t('attribution.windowSummary', {
            from: formatDay(activeRange.from, dateLocale),
            to: formatDay(activeRange.to, dateLocale),
          })}
        </p>
      </div>

      {isError && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 dark:border-rose-500/30 dark:bg-rose-500/10">
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle size={16} className="shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="truncate text-sm text-rose-900 dark:text-rose-200">
              {extractApiError(error, t('attribution.loadError'))}
            </span>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="shrink-0 text-sm font-semibold text-rose-600 hover:underline dark:text-rose-400"
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {isLoading && (
        <div className="space-y-5">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      )}

      {data && emptyState === 'noHoldings' && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold text-foreground">{t('attribution.emptyNoHoldingsTitle')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('attribution.emptyNoHoldingsBody')}</p>
          <Link to="/assets" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
            {t('attribution.openAssets')}
          </Link>
        </div>
      )}

      {data && emptyState === 'allExcluded' && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold text-foreground">{t('attribution.emptyAllExcludedTitle')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('attribution.emptyAllExcludedBody')}</p>
          <ul className="mt-3 space-y-1.5">
            {data.excluded.map((row) => (
              <li key={row.asset_id} className="text-sm">
                <span className="font-medium text-foreground">{row.name}</span>
                <span className="text-muted-foreground"> · {t(excludedReasonKey(row.reason))}</span>
              </li>
            ))}
          </ul>
          <Link to="/assets" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
            {t('attribution.openAssets')}
          </Link>
        </div>
      )}

      {data && emptyState !== 'noHoldings' && emptyState !== 'allExcluded' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {t('attribution.totalChange')}
                </p>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-3">
                  <p className={`text-3xl font-bold tabular-nums ${tone(data.totals.change)}`}>
                    {signed(data.totals.change)}
                  </p>
                  <span className={`text-sm font-semibold tabular-nums ${tone(data.totals.change_pct)}`}>
                    {formatPct(data.totals.change_pct, locale, true)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t('attribution.valuePair', {
                    start: money(data.totals.start_value),
                    end: money(data.totals.end_value),
                  })}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {legs.map((leg) => (
                  <div key={leg.key} className="min-w-0">
                    <p className="mb-0.5 text-xs font-medium text-muted-foreground">{leg.label}</p>
                    <p className={`text-lg font-bold tabular-nums ${tone(leg.amount)}`}>{signed(leg.amount)}</p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {formatPct(leg.pct, locale, true)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {data.totals.currency_move_pct != null && (
              <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
                {t('attribution.currencyMove', {
                  pct: formatPct(data.totals.currency_move_pct, locale, true),
                })}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <h2 className="text-sm font-semibold text-foreground">{t('attribution.chartTitle')}</h2>
              <p className="text-xs text-muted-foreground">{t('attribution.chartHint')}</p>
            </div>
            {emptyState === 'noSeries' ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
                <p className="text-sm font-medium text-foreground">{t('attribution.chartEmptyTitle')}</p>
                <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                  {t('attribution.chartEmptyBody')}
                </p>
              </div>
            ) : (
              <AttributionChart
                rows={chartRows}
                currency={currency}
                locale={locale}
                dateLocale={dateLocale}
                mask={mask}
              />
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <h2 className="text-sm font-semibold text-foreground">{t('attribution.holdingsTitle')}</h2>
              <p className="text-xs text-muted-foreground">{t('attribution.holdingsHint')}</p>
            </div>
            <AttributionSplit rows={data.assets} currency={currency} locale={locale} mask={mask} />
          </section>

          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-foreground">{t('attribution.tableTitle')}</h2>
            <AttributionTable rows={data.assets} currency={currency} locale={locale} mask={mask} />
          </section>

          {(rates.length > 0 || warnings.length > 0) && (
            <section className="space-y-1.5 px-1 text-xs text-muted-foreground">
              {rates.map((entry) =>
                entry.start.rate_date === entry.end.rate_date ? (
                  <p key={entry.currency} className="flex items-center gap-1.5">
                    <Info size={12} className="shrink-0" />
                    {t('attribution.rateSingle', {
                      currency: entry.currency,
                      rate: formatRate(entry.start.rate, locale),
                      date: formatDay(entry.start.rate_date, dateLocale),
                    })}
                  </p>
                ) : (
                  <p key={entry.currency} className="flex items-center gap-1.5">
                    <Info size={12} className="shrink-0" />
                    {t('attribution.rateRange', {
                      currency: entry.currency,
                      startRate: formatRate(entry.start.rate, locale),
                      startDate: formatDay(entry.start.rate_date, dateLocale),
                      endRate: formatRate(entry.end.rate, locale),
                      endDate: formatDay(entry.end.rate_date, dateLocale),
                    })}
                  </p>
                ),
              )}
              {warnings.map((warning, index) => (
                <p key={`${warning}-${index}`} className="flex items-start gap-1.5">
                  {looksAhead ? (
                    <AlertTriangle size={12} className="mt-0.5 shrink-0 text-amber-500" />
                  ) : (
                    <Info size={12} className="mt-0.5 shrink-0" />
                  )}
                  <span className={looksAhead ? 'text-amber-700 dark:text-amber-400' : undefined}>{warning}</span>
                </p>
              ))}
            </section>
          )}

          {data.excluded.length > 0 && (
            <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground">{t('attribution.excludedTitle')}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{t('attribution.excludedHint')}</p>
              <ul className="mt-3 space-y-1.5">
                {data.excluded.map((row) => (
                  <li key={row.asset_id} className="text-sm">
                    <span className="font-medium text-foreground">{row.name}</span>
                    <span className="text-muted-foreground"> · {t(excludedReasonKey(row.reason))}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
