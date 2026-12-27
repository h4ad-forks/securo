/**
 * FX vs price attribution: types and display helpers.
 *
 * The backend walks the portfolio day by day and splits its change into a
 * price leg (the holding's own move in its exposure currency), an FX leg (the
 * currency move) and flows (buys and sells). Every row satisfies
 * `change == fx_change + price_change + flows` to the cent, and the percentage
 * fields are *contributions* to the row's own start value, so
 * `fx_pct + price_pct + flows_pct == change_pct` exactly. Nothing here
 * recomputes them: a percentage shown is the one the backend sent.
 */
import { addDaysIso, addMonthsIso } from '@/lib/report-period'
import { formatCurrency } from '@/lib/format'
import type { TFunction } from 'i18next'

export interface AttributionRate {
  rate: number
  /** Day the stored rate was published, which can be earlier than the point. */
  rate_date: string
  source?: string | null
}

export interface AttributionPoint {
  date: string
  /** The portfolio as it was, in the primary currency. */
  value: number
  /** Prices move, the rate frozen at the start of the window. */
  value_const_fx: number
  /** The rate moves, prices frozen at the start of the window. */
  value_const_price: number
  /** Keyed by exposure currency; absent for an exposure equal to the primary. */
  rates: Record<string, AttributionRate>
}

export interface AttributionRow {
  asset_id: string
  name: string
  ticker?: string | null
  exposure_currency: string
  start_price: number
  end_price: number
  start_value: number
  end_value: number
  change: number
  change_pct: number
  fx_change: number
  fx_pct: number
  price_change: number
  price_pct: number
  flows: number
  flows_pct: number
}

export interface AttributionTotals {
  start_value: number
  end_value: number
  change: number
  change_pct: number
  fx_change: number
  fx_pct: number
  price_change: number
  price_pct: number
  flows: number
  flows_pct: number
  /** The primary currency's own move over the window; null when it is USD. */
  currency_move_pct?: number | null
}

export interface ExcludedAsset {
  asset_id: string
  name: string
  reason: string
}

export interface AttributionResponse {
  from: string
  to: string
  currency: string
  totals: AttributionTotals
  series: AttributionPoint[]
  assets: AttributionRow[]
  excluded: ExcludedAsset[]
  warnings: string[]
}

/** A number, or zero for anything missing, non-numeric or non-finite. */
function amount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** Money in the response currency, using the app's display locale. */
export function formatMoney(
  value: number | null | undefined,
  currency: string,
  locale: string,
): string {
  return formatCurrency(value, currency, locale)
}

/**
 * Money with an explicit `+` when it is positive. A negative amount keeps the
 * minus Intl already renders, and an amount that rounds to zero carries no
 * sign at all, so a flat leg never reads "+R$ 0,00".
 */
export function formatSignedMoney(value: number, currency: string, locale: string): string {
  const formatted = formatCurrency(value, currency, locale)
  return value > 0 ? `+${formatted}` : formatted
}

/**
 * A ratio as a percentage (0.014956 renders as 1.5%). Contributions are signed
 * so a negative leg is unmistakable next to a positive one; zero stays
 * unsigned. A ratio the backend did not send renders as zero rather than
 * "NaN%".
 */
export function formatPct(ratio: number, locale: string, signed = false): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 2,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(amount(ratio))
}

/** A conversion rate keeps up to four decimals: 5.0723, 1,043.5. */
export function formatRate(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(amount(value))
}

/**
 * An ISO day as a readable date. Parsed with an explicit local midnight so a
 * viewer west of UTC does not read the previous day.
 */
export function formatDay(iso: string, dateLocale: string): string {
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(dateLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

// ---------------------------------------------------------------------------
// Chart rows
// ---------------------------------------------------------------------------

export interface AttributionChartRow {
  date: string
  value: number
  /** Prices move, the rate frozen: the line that isolates the price leg. */
  valueConstFx: number
  /** The rate moves, prices frozen: the line that isolates the FX leg. */
  valueConstPrice: number
}

/**
 * Series points as recharts rows. Sorted by date defensively: a line chart
 * draws the array in order, so a response that arrives unsorted would render
 * a zigzag rather than a series.
 */
export function toChartRows(series: readonly AttributionPoint[]): AttributionChartRow[] {
  return [...series]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((point) => ({
      date: point.date,
      value: amount(point.value),
      valueConstFx: amount(point.value_const_fx),
      valueConstPrice: amount(point.value_const_price),
    }))
}

// ---------------------------------------------------------------------------
// Split bars
// ---------------------------------------------------------------------------

export type SplitLeg = 'fx' | 'price' | 'flows'

export const SPLIT_LEGS: readonly SplitLeg[] = ['fx', 'price', 'flows']

export interface SplitBarSegment {
  leg: SplitLeg
  /** The contribution the backend sent, as a ratio. */
  ratio: number
  /** Width as a percentage of the whole track, so 0 to 50. */
  widthPct: number
  direction: 'up' | 'down' | 'flat'
}

/**
 * The largest absolute contribution in the set. Both signs share the same
 * scale, and each gets half the track width, so a row's FX bar and price bar
 * stay visually comparable across holdings.
 */
export function splitBarScale(
  rows: readonly Pick<AttributionRow, 'fx_pct' | 'price_pct' | 'flows_pct'>[],
): number {
  let scale = 0
  for (const row of rows) {
    for (const leg of SPLIT_LEGS) {
      scale = Math.max(scale, Math.abs(amount(row[`${leg}_pct`])))
    }
  }
  return scale
}

/**
 * One holding's three legs as bar segments. Without a scale there is nothing
 * to compare against, so every segment is zero-length instead of NaN-wide.
 */
export function splitBars(
  row: Pick<AttributionRow, 'fx_pct' | 'price_pct' | 'flows_pct'>,
  scale: number,
): SplitBarSegment[] {
  return SPLIT_LEGS.map((leg) => {
    const ratio = amount(row[`${leg}_pct`])
    const magnitude = Math.abs(ratio)
    return {
      leg,
      ratio,
      widthPct: scale > 0 ? Math.min(50, (magnitude / scale) * 50) : 0,
      direction: ratio > 0 ? 'up' : ratio < 0 ? 'down' : 'flat',
    }
  })
}

// ---------------------------------------------------------------------------
// Warnings
// ---------------------------------------------------------------------------

export type AttributionWarning =
  | { kind: 'stale'; date: string; rateDate: string }
  | { kind: 'after'; date: string; rateDate: string }
  | { kind: 'more'; count: number }

const ISO_DAY = String.raw`\d{4}-\d{2}-\d{2}`
const BORROWED = new RegExp(String.raw`^(rate_stale|rate_after):(${ISO_DAY})=>(${ISO_DAY})$`)
const MORE = new RegExp(String.raw`^(rate_stale|rate_after):\+(\d+) more$`)

/**
 * One backend warning string as a structured value. `rate_stale` borrowed an
 * older rate, `rate_after` borrowed a *future* one (a look-ahead, which is
 * worth saying louder), and either can be collapsed into a `+N more` tail.
 */
export function parseWarning(warning: string): AttributionWarning | null {
  const borrowed = BORROWED.exec(warning.trim())
  if (borrowed) {
    return {
      kind: borrowed[1] === 'rate_after' ? 'after' : 'stale',
      date: borrowed[2],
      rateDate: borrowed[3],
    }
  }
  const more = MORE.exec(warning.trim())
  if (more) return { kind: 'more', count: Number(more[2]) }
  return null
}

/**
 * Warnings as sentences for the reader. Unknown strings are shown as they
 * arrived rather than dropped: a warning the frontend does not know yet is
 * still something the backend wanted a person to see.
 */
export function describeWarnings(
  warnings: readonly string[],
  t: TFunction,
  formatDate: (iso: string) => string = (iso) => iso,
): string[] {
  return warnings.flatMap((warning) => {
    const parsed = parseWarning(warning)
    if (!parsed) return [t('attribution.warningUnknown', { warning })]

    switch (parsed.kind) {
      case 'stale':
        return [
          t('attribution.warningStale', {
            date: formatDate(parsed.date),
            rateDate: formatDate(parsed.rateDate),
          }),
        ]
      case 'after':
        return [
          t('attribution.warningAfter', {
            date: formatDate(parsed.date),
            rateDate: formatDate(parsed.rateDate),
          }),
        ]
      case 'more':
        return [t('attribution.warningMore', { count: parsed.count })]
    }
  })
}

// ---------------------------------------------------------------------------
// Range chips
// ---------------------------------------------------------------------------

export type AttributionRangeKey = '10d' | '1m' | '3m' | '6m' | 'ytd' | '1y'

export const ATTRIBUTION_RANGE_KEYS: readonly AttributionRangeKey[] = [
  '10d',
  '1m',
  '3m',
  '6m',
  'ytd',
  '1y',
]

export const DEFAULT_ATTRIBUTION_RANGE: AttributionRangeKey = '3m'

const RANGE_LABEL_KEYS: Record<AttributionRangeKey, string> = {
  '10d': 'attribution.range10d',
  '1m': 'attribution.range1m',
  '3m': 'attribution.range3m',
  '6m': 'attribution.range6m',
  ytd: 'attribution.rangeYtd',
  '1y': 'attribution.range1y',
}

export interface AttributionRange {
  key: AttributionRangeKey
  labelKey: string
  from: string
  to: string
}

/** Both ends are inclusive, so 10D covers today and the nine days before it. */
export function attributionRange(key: AttributionRangeKey, today: string): { from: string; to: string } {
  switch (key) {
    case '10d':
      return { from: addDaysIso(today, -9), to: today }
    case '1m':
      return { from: addMonthsIso(today, -1), to: today }
    case '3m':
      return { from: addMonthsIso(today, -3), to: today }
    case '6m':
      return { from: addMonthsIso(today, -6), to: today }
    case 'ytd':
      return { from: `${today.slice(0, 4)}-01-01`, to: today }
    case '1y':
      return { from: addMonthsIso(today, -12), to: today }
  }
}

/** The chips in display order, anchored to `today` (YYYY-MM-DD). */
export function attributionRanges(today: string): AttributionRange[] {
  return ATTRIBUTION_RANGE_KEYS.map((key) => ({
    key,
    labelKey: RANGE_LABEL_KEYS[key],
    ...attributionRange(key, today),
  }))
}

// ---------------------------------------------------------------------------
// Rates, exclusions, empty states
// ---------------------------------------------------------------------------

export interface RateSummaryEntry {
  currency: string
  start: AttributionRate
  end: AttributionRate
}

/**
 * The rate each exposure currency used, at the two ends of the window, for
 * the footnote under the page. Empty when every exposure is already in the
 * primary currency, which is the case the backend leaves `rates` out for.
 */
export function rateSummary(series: readonly AttributionPoint[]): RateSummaryEntry[] {
  const byCurrency = new Map<string, { start: AttributionRate; end: AttributionRate }>()
  for (const point of series) {
    for (const [currency, rate] of Object.entries(point.rates ?? {})) {
      const entry = byCurrency.get(currency)
      if (!entry) {
        byCurrency.set(currency, { start: rate, end: rate })
        continue
      }
      if (rate.rate_date < entry.start.rate_date) entry.start = rate
      if (rate.rate_date > entry.end.rate_date) entry.end = rate
    }
  }
  return [...byCurrency].map(([currency, entry]) => ({ currency, ...entry }))
}

const EXCLUDED_REASON_KEYS: Record<string, string> = {
  manual_valuation: 'attribution.excludedManualValuation',
  no_quantity: 'attribution.excludedNoQuantity',
  no_history: 'attribution.excludedNoHistory',
  no_fx_rate: 'attribution.excludedNoFxRate',
}

/** i18n key explaining why a holding was left out, with a safe fallback. */
export function excludedReasonKey(reason: string): string {
  return EXCLUDED_REASON_KEYS[reason] ?? 'attribution.excludedOther'
}

export type AttributionEmptyState = 'allExcluded' | 'noHoldings' | 'noSeries' | null

/**
 * Which empty state the page should show, if any. `noSeries` is scoped to the
 * chart: rows and totals can be perfectly good while the window is too short
 * to draw a line.
 */
export function attributionEmptyState(
  data: Pick<AttributionResponse, 'assets' | 'excluded' | 'series'>,
): AttributionEmptyState {
  if (data.assets.length === 0) {
    return data.excluded.length > 0 ? 'allExcluded' : 'noHoldings'
  }
  if (data.series.length < 2) return 'noSeries'
  return null
}
