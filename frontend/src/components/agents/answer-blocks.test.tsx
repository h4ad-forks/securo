import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'

import {
  FollowUpChips,
  InlineBars,
  MAX_BARS,
  MAX_FOLLOW_UP_ITEMS,
  MAX_FOLLOW_UP_LENGTH,
  MAX_SOURCE_LENGTH,
  MAX_STAT_ITEMS,
  SourceLine,
  StatRow,
  normalizeSourceText,
  parseBarsSpec,
  parseFollowUps,
  parseStatsSpec,
} from '@/components/agents/answer-blocks'
import { formatCurrency } from '@/lib/format'
import { renderWithProviders } from '@/test/utils'

const display = vi.hoisted(() => ({ locale: 'en-US' }))

vi.mock('@/hooks/use-display-locale', () => ({
  useDisplayLocale: () => display.locale,
  useDateLocale: () => display.locale,
}))

afterEach(() => {
  display.locale = 'en-US'
})

const spending = [
  { name: 'Padaria Aurora', value: 146 },
  { name: 'Café Lumen', value: 312.4 },
  { name: 'Restaurante Vila', value: 218 },
  { name: 'Mercado Horizonte', value: 92.5 },
  { name: 'Other', value: 73.4 },
]

describe('StatRow', () => {
  it('renders labels, values, notes and tones', () => {
    renderWithProviders(
      <StatRow
        items={[
          { label: 'November total', value: 'R$ 842,30', note: '14 purchases', tone: 'neutral' },
          { label: 'Versus October', value: '+ R$ 128,40', note: '↑ 18% higher', tone: 'up' },
          { label: 'Budget left', value: 'R$ 57,70', note: '−6% lower', tone: 'down' },
        ]}
      />,
    )
    expect(screen.getByText('November total')).toBeInTheDocument()
    expect(screen.getByText('R$ 842,30')).toBeInTheDocument()
    expect(screen.getByText('14 purchases').className).toContain('text-muted-foreground')
    expect(screen.getByText('↑ 18% higher').className).toContain('text-rose-700')
    expect(screen.getByText('−6% lower').className).toContain('text-emerald-700')
    const term = screen.getByText('November total')
    expect(term.tagName).toBe('DT')
    expect(term.closest('dl')).not.toBeNull()
  })

  it('lays out two or three cells in columns on wider screens and stacks on phones', () => {
    const { container, rerender } = renderWithProviders(
      <StatRow items={[{ label: 'One', value: '1' }, { label: 'Two', value: '2' }]} />,
    )
    expect(container.querySelector('dl')!.className).toContain('sm:grid-cols-2')
    expect(container.querySelector('dl')!.className).toContain('grid-cols-1')

    rerender(
      <StatRow
        items={[{ label: 'One', value: '1' }, { label: 'Two', value: '2' }, { label: 'Three', value: '3' }]}
      />,
    )
    expect(container.querySelector('dl')!.className).toContain('sm:grid-cols-3')
    // Logical divider: second cell separates from the first at the inline start.
    expect(screen.getByText('Two').parentElement!.className).toContain('sm:border-s')
  })

  it('caps at four items', () => {
    const items = Array.from({ length: 6 }, (_, index) => ({ label: `Label ${index}`, value: `${index}` }))
    const { container } = renderWithProviders(<StatRow items={items} />)
    expect(container.querySelectorAll('dt')).toHaveLength(MAX_STAT_ITEMS)
    expect(screen.queryByText('Label 4')).not.toBeInTheDocument()
  })
})

describe('InlineBars', () => {
  it('ranks positive values descending and fills against the largest', () => {
    renderWithProviders(
      <InlineBars
        title="Where it went"
        ariaLabel="Dining out spending by payee in November"
        currency="BRL"
        data={spending}
      />,
    )
    expect(screen.getByText('Where it went').className).toContain('font-semibold')
    const list = screen.getByRole('list', { name: 'Dining out spending by payee in November' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((row) => row.querySelector('span')!.textContent)).toEqual([
      'Café Lumen',
      'Restaurante Vila',
      'Padaria Aurora',
      'Mercado Horizonte',
      'Other',
    ])
    expect(rows[0].querySelector<HTMLElement>('span[style]')!.style.width).toBe('100%')
    expect(parseFloat(rows[1].querySelector<HTMLElement>('span[style]')!.style.width)).toBeCloseTo((218 / 312.4) * 100)
    expect(rows[0]).toHaveTextContent(formatCurrency(312.4, 'BRL', 'en-US'))
    // The track is decorative; the visible name and amount stay readable.
    expect(rows[0].querySelector('[aria-hidden="true"]')).not.toBeNull()
    expect(rows[0].querySelector('.text-end')).not.toBeNull()
    expect(rows[0].querySelector('.tabular-nums')).not.toBeNull()
  })

  it('formats money in the display locale and plain numbers without a currency', () => {
    display.locale = 'pt-BR'
    const { rerender } = renderWithProviders(
      <InlineBars currency="BRL" data={[{ name: 'Café Lumen', value: 312.4 }]} />,
    )
    const amount = screen.getByText('Café Lumen').closest('li')!.querySelector('.text-end')!
    expect(amount.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toBe(
      formatCurrency(312.4, 'BRL', 'pt-BR').replace(/[\u00a0\u202f]/g, ' '),
    )

    display.locale = 'en-US'
    rerender(<InlineBars data={[{ name: 'Visits', value: 312.4 }]} />)
    expect(screen.getByText('312.4')).toBeInTheDocument()
  })

  it('skips zero and negative values, invalid rows and caps the list', () => {
    const data = [
      { name: 'Refund', value: -20 },
      { name: 'Free', value: 0 },
      { name: 'Broken', value: Number.NaN },
      ...Array.from({ length: 12 }, (_, index) => ({ name: `Payee ${index + 1}`, value: index + 1 })),
    ]
    renderWithProviders(<InlineBars data={data} />)
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(MAX_BARS)
    expect(screen.queryByText('Refund')).not.toBeInTheDocument()
    expect(screen.queryByText('Free')).not.toBeInTheDocument()
    expect(screen.queryByText('Broken')).not.toBeInTheDocument()
    expect(rows[0]).toHaveTextContent('Payee 12')
    expect(rows[0].querySelector<HTMLElement>('span[style]')!.style.width).toBe('100%')
  })

  it('omits the title when none is given and renders nothing without positive data', () => {
    const { container, rerender } = renderWithProviders(
      <InlineBars data={[{ name: 'Café Lumen', value: 10 }]} />,
    )
    expect(screen.queryByText('Where it went')).not.toBeInTheDocument()
    expect(container.querySelector('ul')).not.toBeNull()

    rerender(<InlineBars data={[{ name: 'Free', value: 0 }]} />)
    expect(container.querySelector('ul')).toBeNull()
  })
})

describe('SourceLine', () => {
  it('renders a muted line with the database icon', () => {
    const { container } = renderWithProviders(
      <SourceLine text="From 14 transactions in Dining · 1–30 Nov 2026" />,
    )
    expect(screen.getByText('From 14 transactions in Dining · 1–30 Nov 2026')).toBeInTheDocument()
    expect(container.querySelector('.lucide-database')).not.toBeNull()
    expect(container.firstElementChild!.className).toContain('text-muted-foreground')
  })

  it('collapses whitespace, bounds length and ignores empty text', () => {
    expect(normalizeSourceText('  From  14\n transactions \t in Dining  ')).toBe(
      'From 14 transactions in Dining',
    )
    expect(normalizeSourceText('   \n\t ')).toBeNull()
    const long = 'x'.repeat(MAX_SOURCE_LENGTH + 50)
    const bounded = normalizeSourceText(long)!
    expect(bounded).toHaveLength(MAX_SOURCE_LENGTH)
    expect(bounded.endsWith('…')).toBe(true)

    const { container } = renderWithProviders(<SourceLine text="   " />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('answer block parsing', () => {
  it('validates stats JSON and strings', () => {
    expect(parseStatsSpec('{ not json')).toBeNull()
    expect(parseStatsSpec('[]')).toBeNull()
    expect(parseStatsSpec('{"items":"nope"}')).toBeNull()
    expect(parseStatsSpec('{"items":[null,{"label":"Only label"},{"value":"Only value"}]}')).toBeNull()
    const parsed = parseStatsSpec(
      JSON.stringify({
        items: [
          { label: '  November   total ', value: ' R$ 842,30 ', note: '14 purchases', tone: 'weird' },
          ...Array.from({ length: 6 }, (_, index) => ({ label: `Item ${index}`, value: `${index}` })),
        ],
      }),
    )!
    expect(parsed.items).toHaveLength(MAX_STAT_ITEMS)
    expect(parsed.items[0]).toEqual({
      label: 'November total',
      value: 'R$ 842,30',
      note: '14 purchases',
      tone: 'neutral',
    })
  })

  it('validates bars JSON, currency, values and order', () => {
    expect(parseBarsSpec('{ not json')).toBeNull()
    expect(parseBarsSpec('{"data":{}}')).toBeNull()
    expect(parseBarsSpec('{"data":[{"name":"Zero","value":0}]}')).toBeNull()
    const parsed = parseBarsSpec(
      JSON.stringify({
        title: 'Where it went',
        aria_label: 'Dining out',
        currency: 'BRL',
        data: [
          { name: 'Small', value: 10 },
          { name: 'Bad', value: '12' },
          { name: '', value: 99 },
          { name: 'Big', value: 40 },
        ],
      }),
    )!
    expect(parsed.currency).toBe('BRL')
    expect(parsed.data).toEqual([
      { name: 'Big', value: 40 },
      { name: 'Small', value: 10 },
    ])

    const noCurrency = parseBarsSpec('{"currency":"R$","data":[{"name":"A","value":1}]}')!
    expect(noCurrency.currency).toBeUndefined()
  })

  it('validates follow-up JSON, strings and caps', () => {
    expect(parseFollowUps('{ not json')).toBeNull()
    expect(parseFollowUps('[]')).toBeNull()
    expect(parseFollowUps('{"items":"nope"}')).toBeNull()
    expect(parseFollowUps('{"items":["ok",2]}')).toBeNull()
    expect(parseFollowUps('{"items":["ok","   "]}')).toBeNull()
    expect(parseFollowUps('{"items":[]}')).toEqual({ items: [] })

    const long = 'x'.repeat(MAX_FOLLOW_UP_LENGTH + 40)
    const parsed = parseFollowUps(
      JSON.stringify({
        items: [
          '  Break   it\n down\tby month  ',
          'Compare with my dining budget',
          'Show the 14 transactions',
          long,
          'Never shown',
        ],
      }),
    )!
    expect(parsed.items).toHaveLength(MAX_FOLLOW_UP_ITEMS)
    expect(parsed.items[0]).toBe('Break it down by month')
    expect(parsed.items[1]).toBe('Compare with my dining budget')
    expect(parsed.items[2]).toBe('Show the 14 transactions')
    expect(parsed.items).not.toContain('Never shown')

    const bounded = parseFollowUps(JSON.stringify({ items: [long] }))!.items[0]
    expect(bounded).toHaveLength(MAX_FOLLOW_UP_LENGTH)
    expect(bounded.endsWith('…')).toBe(true)
  })
})

describe('FollowUpChips', () => {
  it('renders quiet outline chips in an accessible group and calls the handler', async () => {
    const onFollowUp = vi.fn()
    const { user } = renderWithProviders(
      <FollowUpChips
        items={['Break it down by month', 'Show the 14 transactions']}
        onFollowUp={onFollowUp}
      />,
    )
    const group = screen.getByRole('group', { name: 'Suggested follow-ups' })
    expect(group.className).toContain('flex-wrap')
    const buttons = within(group).getAllByRole('button')
    expect(buttons).toHaveLength(2)
    const chip = within(group).getByRole('button', { name: 'Break it down by month' })
    expect(chip).toHaveAttribute('type', 'button')
    expect(chip).not.toBeDisabled()
    expect(chip.className).toContain('min-h-11')
    expect(chip.className).toContain('sm:min-h-8')
    expect(chip.className).toContain('border-border')
    expect(chip.className).toContain('focus-visible:ring-2')
    expect(chip.className).toContain('motion-reduce:transition-none')

    await user.click(chip)
    expect(onFollowUp).toHaveBeenCalledWith('Break it down by month')
  })

  it('disables the chips when there is no handler', () => {
    renderWithProviders(<FollowUpChips items={['Show the 14 transactions']} />)
    expect(screen.getByRole('button', { name: 'Show the 14 transactions' })).toBeDisabled()
  })

  it('renders nothing when no usable item remains', () => {
    const { container } = renderWithProviders(<FollowUpChips items={['   ', '']} />)
    expect(container).toBeEmptyDOMElement()
  })
})
