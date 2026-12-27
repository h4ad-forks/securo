import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'

import {
  ATTRIBUTION_RANGE_KEYS,
  attributionEmptyState,
  attributionRange,
  attributionRanges,
  describeWarnings,
  excludedReasonKey,
  formatDay,
  formatPct,
  formatRate,
  formatSignedMoney,
  parseWarning,
  rateSummary,
  splitBarScale,
  splitBars,
  toChartRows,
  type AttributionPoint,
  type AttributionRow,
} from '@/lib/attribution'

const point = (overrides: Partial<AttributionPoint> = {}): AttributionPoint => ({
  date: '2026-08-03',
  value: 220433.24,
  value_const_fx: 220433.24,
  value_const_price: 220433.24,
  rates: {},
  ...overrides,
})

const row = (overrides: Partial<AttributionRow> = {}): AttributionRow => ({
  asset_id: 'a1',
  name: 'ASML34',
  ticker: 'ASML34.SA',
  exposure_currency: 'USD',
  start_price: 151.59,
  end_price: 156.94,
  start_value: 17139.6,
  end_value: 17781.6,
  change: 642,
  change_pct: 0.0375,
  fx_change: 1511.4,
  fx_pct: 0.0882,
  price_change: -869.4,
  price_pct: -0.0507,
  flows: 0,
  flows_pct: 0,
  ...overrides,
})

describe('formatPct', () => {
  it('renders a ratio as a percentage', () => {
    expect(formatPct(0.014956, 'en-US')).toBe('1.5%')
    expect(formatPct(0.0808, 'en-US')).toBe('8.08%')
  })

  it('follows the display locale separators', () => {
    expect(formatPct(0.014956, 'pt-BR')).toBe('1,5%')
  })

  it('signs a contribution only when asked, and never signs zero', () => {
    expect(formatPct(0.0808, 'en-US', true)).toBe('+8.08%')
    expect(formatPct(-0.0658, 'en-US', true)).toBe('-6.58%')
    expect(formatPct(0, 'en-US', true)).toBe('0%')
  })

  it('falls back to zero instead of rendering NaN', () => {
    expect(formatPct(Number.NaN, 'en-US', true)).toBe('0%')
  })
})

describe('formatSignedMoney', () => {
  it('prefixes a positive amount', () => {
    expect(formatSignedMoney(642, 'USD', 'en-US')).toBe('+$642.00')
  })

  it('leaves the minus Intl renders on a negative amount', () => {
    expect(formatSignedMoney(-869.4, 'USD', 'en-US')).toBe('-$869.40')
  })

  it('leaves a flat amount unsigned', () => {
    expect(formatSignedMoney(0, 'USD', 'en-US')).toBe('$0.00')
  })
})

describe('formatRate', () => {
  it('keeps up to four decimals', () => {
    expect(formatRate(5.0723, 'en-US')).toBe('5.0723')
    expect(formatRate(1043.5, 'en-US')).toBe('1,043.5')
  })
})

describe('formatDay', () => {
  it('renders an ISO day in the date locale', () => {
    expect(formatDay('2026-11-03', 'en-US')).toBe('Nov 3, 2026')
  })

  it('hands back the input when it is not a date', () => {
    expect(formatDay('not-a-date', 'en-US')).toBe('not-a-date')
  })
})

describe('toChartRows', () => {
  it('maps the three series onto recharts row keys', () => {
    const [first] = toChartRows([
      point({ value: 100, value_const_fx: 110, value_const_price: 95 }),
    ])

    expect(first).toEqual({
      date: '2026-08-03',
      value: 100,
      valueConstFx: 110,
      valueConstPrice: 95,
    })
  })

  it('sorts by date so the line never zigzags', () => {
    const rows = toChartRows([
      point({ date: '2026-09-01' }),
      point({ date: '2026-08-03' }),
      point({ date: '2026-09-02' }),
    ])

    expect(rows.map((r) => r.date)).toEqual(['2026-08-03', '2026-09-01', '2026-09-02'])
  })

  it('treats a missing value as zero', () => {
    const [first] = toChartRows([
      point({ value: Number.NaN, value_const_fx: undefined as unknown as number }),
    ])

    expect(first.value).toBe(0)
    expect(first.valueConstFx).toBe(0)
  })
})

describe('splitBarScale', () => {
  it('uses the largest absolute contribution across legs and rows', () => {
    expect(splitBarScale([row(), row({ asset_id: 'a2', price_pct: -0.12 })])).toBe(0.12)
  })

  it('is zero for an empty set', () => {
    expect(splitBarScale([])).toBe(0)
  })
})

describe('splitBars', () => {
  it('gives every segment half the track per sign, at the shared scale', () => {
    const segments = splitBars(row({ fx_pct: 0.05, price_pct: -0.1, flows_pct: 0 }), 0.1)

    expect(segments.map((s) => s.leg)).toEqual(['fx', 'price', 'flows'])
    expect(segments[0]).toMatchObject({ ratio: 0.05, widthPct: 25, direction: 'up' })
    expect(segments[1]).toMatchObject({ ratio: -0.1, widthPct: 50, direction: 'down' })
    expect(segments[2]).toMatchObject({ ratio: 0, widthPct: 0, direction: 'flat' })
  })

  it('collapses to zero width when there is nothing to scale against', () => {
    const segments = splitBars(row({ fx_pct: 0.0882, price_pct: -0.0507 }), 0)

    expect(segments.every((s) => s.widthPct === 0)).toBe(true)
  })

  it('never exceeds half the track', () => {
    const segments = splitBars(row({ fx_pct: 0.2, price_pct: 0.05 }), 0.1)

    expect(segments[0].widthPct).toBe(50)
  })
})

describe('parseWarning', () => {
  it('reads a borrowed older rate', () => {
    expect(parseWarning('rate_stale:2026-11-02=>2026-10-30')).toEqual({
      kind: 'stale',
      date: '2026-11-02',
      rateDate: '2026-10-30',
    })
  })

  it('reads a borrowed future rate', () => {
    expect(parseWarning('rate_after:2026-08-03=>2026-08-05')).toEqual({
      kind: 'after',
      date: '2026-08-03',
      rateDate: '2026-08-05',
    })
  })

  it('reads the collapsed tail', () => {
    expect(parseWarning('rate_stale:+3 more')).toEqual({ kind: 'more', count: 3 })
  })

  it('returns null for anything else', () => {
    expect(parseWarning('something_new')).toBeNull()
  })
})

describe('describeWarnings', () => {
  const t = ((key: string, options?: Record<string, unknown>) =>
    options ? `${key}(${Object.values(options).join(',')})` : key) as unknown as TFunction

  it('turns every known warning into a sentence', () => {
    expect(
      describeWarnings(
        ['rate_stale:2026-11-02=>2026-10-30', 'rate_after:2026-08-03=>2026-08-05', 'rate_stale:+2 more'],
        t,
      ),
    ).toEqual([
      'attribution.warningStale(2026-11-02,2026-10-30)',
      'attribution.warningAfter(2026-08-03,2026-08-05)',
      'attribution.warningMore(2)',
    ])
  })

  it('formats the dates it interpolates', () => {
    expect(describeWarnings(['rate_stale:2026-11-02=>2026-10-30'], t, (iso) => `[${iso}]`)).toEqual([
      'attribution.warningStale([2026-11-02],[2026-10-30])',
    ])
  })

  it('passes an unknown warning through instead of dropping it', () => {
    expect(describeWarnings(['rate_stale:+1 more?'], t)).toEqual([
      'attribution.warningUnknown(rate_stale:+1 more?)',
    ])
  })
})

describe('attributionRange', () => {
  const today = '2026-11-04'

  it.each([
    ['10d', '2026-10-26'],
    ['1m', '2026-10-04'],
    ['3m', '2026-08-04'],
    ['6m', '2026-05-04'],
    ['ytd', '2026-01-01'],
    ['1y', '2025-11-04'],
  ] as const)('starts %s on %s and ends today', (key, from) => {
    expect(attributionRange(key, today)).toEqual({ from, to: today })
  })

  it('clamps a month step to the target month length', () => {
    expect(attributionRange('1m', '2026-03-31').from).toBe('2026-02-28')
  })

  it('offers every chip with its own label key', () => {
    const ranges = attributionRanges(today)

    expect(ranges.map((r) => r.key)).toEqual([...ATTRIBUTION_RANGE_KEYS])
    expect(ranges.map((r) => r.labelKey)).toEqual([
      'attribution.range10d',
      'attribution.range1m',
      'attribution.range3m',
      'attribution.range6m',
      'attribution.rangeYtd',
      'attribution.range1y',
    ])
  })
})

describe('rateSummary', () => {
  it('reports the rate at each end of the window, per currency', () => {
    const summary = rateSummary([
      point({
        date: '2026-08-03',
        rates: { USD: { rate: 5.0723, rate_date: '2026-08-03', source: 'bcb-ptax' } },
      }),
      point({
        date: '2026-11-03',
        rates: { USD: { rate: 5.265, rate_date: '2026-10-30', source: 'bcb-ptax' } },
      }),
    ])

    expect(summary).toHaveLength(1)
    expect(summary[0]).toMatchObject({
      currency: 'USD',
      start: { rate: 5.0723, rate_date: '2026-08-03' },
      end: { rate: 5.265, rate_date: '2026-10-30' },
    })
  })

  it('keeps currencies apart and ignores points without a rate', () => {
    const summary = rateSummary([
      point({ rates: {} }),
      point({
        rates: {
          USD: { rate: 5.1, rate_date: '2026-08-03' },
          EUR: { rate: 5.9, rate_date: '2026-08-04' },
        },
      }),
    ])

    expect(summary.map((entry) => entry.currency).sort()).toEqual(['EUR', 'USD'])
  })

  it('is empty when every exposure is the primary currency', () => {
    expect(rateSummary([point(), point({ date: '2026-11-03' })])).toEqual([])
  })
})

describe('excludedReasonKey', () => {
  it.each([
    ['manual_valuation', 'attribution.excludedManualValuation'],
    ['no_quantity', 'attribution.excludedNoQuantity'],
    ['no_history', 'attribution.excludedNoHistory'],
    ['no_fx_rate', 'attribution.excludedNoFxRate'],
  ])('maps %s', (reason, key) => {
    expect(excludedReasonKey(reason)).toBe(key)
  })

  it('falls back for a reason it does not know', () => {
    expect(excludedReasonKey('brand_new')).toBe('attribution.excludedOther')
  })
})

describe('attributionEmptyState', () => {
  it('is null when there is something to draw', () => {
    expect(attributionEmptyState({ assets: [row()], excluded: [], series: [point(), point()] })).toBeNull()
  })

  it('reports every holding excluded when none survived', () => {
    expect(
      attributionEmptyState({
        assets: [],
        excluded: [{ asset_id: 'a1', name: 'CDB - Nu', reason: 'manual_valuation' }],
        series: [],
      }),
    ).toBe('allExcluded')
  })

  it('reports no holdings when there is nothing at all', () => {
    expect(attributionEmptyState({ assets: [], excluded: [], series: [] })).toBe('noHoldings')
  })

  it('reports a short series separately from missing rows', () => {
    expect(attributionEmptyState({ assets: [row()], excluded: [], series: [point()] })).toBe('noSeries')
  })
})
