import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'

import AttributionPage from '@/pages/attribution'
import { attributionRange } from '@/lib/attribution'
import { localDateString } from '@/lib/date-utils'
import { renderWithProviders, t } from '@/test/utils'

const api = vi.hoisted(() => ({
  assets: { attribution: vi.fn() },
}))

vi.mock('@/lib/api', () => ({ assets: api.assets }))

vi.mock('@/hooks/use-display-locale', () => ({
  useDisplayLocale: () => 'en-US',
  useDateLocale: () => 'en-US',
}))

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { preferences: { currency_display: 'USD' } } }),
}))

vi.mock('@/hooks/use-privacy-mode', () => ({
  usePrivacyMode: () => ({ mask: (value: string) => value }),
}))

const today = localDateString()

const response = {
  from: '2026-08-03',
  to: '2026-11-03',
  currency: 'USD',
  totals: {
    start_value: 1000,
    end_value: 1100,
    change: 100,
    change_pct: 0.1,
    fx_change: 80,
    fx_pct: 0.08,
    price_change: 20,
    price_pct: 0.02,
    flows: 0,
    flows_pct: 0,
    currency_move_pct: 0.0808,
  },
  series: [
    {
      date: '2026-08-03',
      value: 1000,
      value_const_fx: 1000,
      value_const_price: 1000,
      rates: { EUR: { rate: 5.0723, rate_date: '2026-08-03', source: 'bcb-ptax' } },
    },
    {
      date: '2026-11-03',
      value: 1100,
      value_const_fx: 1080,
      value_const_price: 1020,
      rates: { EUR: { rate: 5.25, rate_date: '2026-10-30', source: 'bcb-ptax' } },
    },
  ],
  assets: [
    {
      asset_id: 'a1',
      name: 'ASML34',
      ticker: 'ASML34.SA',
      exposure_currency: 'EUR',
      start_price: 100,
      end_price: 110,
      start_value: 1000,
      end_value: 1100,
      change: 100,
      change_pct: 0.1,
      fx_change: 80,
      fx_pct: 0.08,
      price_change: 20,
      price_pct: 0.02,
      flows: 0,
      flows_pct: 0,
    },
  ],
  excluded: [{ asset_id: 'b1', name: 'CDB - Nu', reason: 'manual_valuation' }],
  warnings: ['rate_stale:2026-11-02=>2026-10-30'],
}

describe('AttributionPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.assets.attribution.mockResolvedValue(response)
  })

  it('shows the totals, the per-holding rows and the footnote', async () => {
    renderWithProviders(<AttributionPage />, { route: '/assets/attribution' })

    expect((await screen.findAllByText('+$100.00')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('ASML34').length).toBeGreaterThan(0)
    expect(screen.getAllByText('+10%').length).toBeGreaterThan(0)
    expect(screen.getAllByText('+8%').length).toBeGreaterThan(0)

    expect(
      screen.getByText('No rate was published on Nov 2, 2026; the rate from Oct 30, 2026 was used.'),
    ).toBeVisible()
    expect(
      screen.getByText('EUR rate used: 5.0723 on Aug 3, 2026, 5.25 on Oct 30, 2026.'),
    ).toBeVisible()
    expect(screen.getByText(/Manual valuation, so there is no market price to split\./)).toBeVisible()
    expect(screen.getByText(t('attribution.subtitle'))).toBeVisible()
  })

  it('asks the API for the default window and refetches when a chip is picked', async () => {
    const { user } = renderWithProviders(<AttributionPage />, {
      route: '/assets/attribution',
    })

    const threeMonths = attributionRange('3m', today)
    await waitFor(() =>
      expect(api.assets.attribution).toHaveBeenCalledWith({ ...threeMonths, currency: 'USD' }),
    )

    await user.click(screen.getByRole('button', { name: t('attribution.range1y') }))

    const oneYear = attributionRange('1y', today)
    await waitFor(() =>
      expect(api.assets.attribution).toHaveBeenLastCalledWith({ ...oneYear, currency: 'USD' }),
    )
  })

  it('explains that every holding was left out instead of showing an empty chart', async () => {
    api.assets.attribution.mockResolvedValue({
      ...response,
      assets: [],
      series: [],
      excluded: [
        { asset_id: 'b1', name: 'CDB - Nu', reason: 'manual_valuation' },
        { asset_id: 'b2', name: 'Stock', reason: 'no_fx_rate' },
      ],
    })

    renderWithProviders(<AttributionPage />, { route: '/assets/attribution' })

    expect(await screen.findByText(t('attribution.emptyAllExcludedTitle'))).toBeVisible()
    expect(screen.getByText(t('attribution.emptyAllExcludedBody'))).toBeVisible()
    expect(screen.getByText(/No exchange rate for its currency\./)).toBeVisible()
    expect(screen.getByRole('link', { name: t('attribution.openAssets') })).toHaveAttribute(
      'href',
      '/assets',
    )
  })
})
