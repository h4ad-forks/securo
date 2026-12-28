import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'

import { Markdown } from '@/components/agents/markdown'
import { renderWithProviders } from '@/test/utils'

// A chart's shares follow the workspace number format, which the app shell
// provides through the signed-in user.
vi.mock('@/hooks/use-display-locale', () => ({
  useDisplayLocale: () => 'en-US',
  useDateLocale: () => 'en-US',
}))

const fence = (body: string, language = 'securo-chart') => '```' + language + '\n' + body + '\n```'

describe('Markdown securo-chart blocks', () => {
  it('draws a chart in place of the code block, not inside it', () => {
    const spec = { type: 'breakdown', title: 'Where it went', data: [{ name: 'Rent', value: 3 }, { name: 'Food', value: 1 }] }
    renderWithProviders(<Markdown>{`Here it is.\n\n${fence(JSON.stringify(spec))}`}</Markdown>)
    const chart = screen.getByText('Where it went').closest('figure')!
    // In the <pre> it took the code block's frame, monospace font and whitespace.
    expect(chart.closest('pre')).toBeNull()
    expect(document.querySelector('pre')).toBeNull()
    expect(screen.getByText('Rent')).toBeInTheDocument()
  })

  it('keeps a body that is not JSON as a code block, so what the model sent stays readable', () => {
    renderWithProviders(<Markdown>{fence('{ not json')}</Markdown>)
    expect(screen.getByText('{ not json').closest('pre')).not.toBeNull()
  })
})

describe('Markdown securo-stats blocks', () => {
  it('draws typographic figures in place of the code block', () => {
    const spec = {
      items: [
        { label: 'November total', value: 'R$ 842,30', note: '14 purchases', tone: 'neutral' },
        { label: 'Versus October', value: '+ R$ 128,40', note: '↑ 18% higher', tone: 'up' },
      ],
    }
    renderWithProviders(<Markdown>{fence(JSON.stringify(spec), 'securo-stats')}</Markdown>)
    expect(document.querySelector('pre')).toBeNull()
    expect(screen.getByText('November total').closest('dl')).not.toBeNull()
    expect(screen.getByText('R$ 842,30')).toBeInTheDocument()
    expect(screen.getByText('↑ 18% higher').className).toContain('text-rose-700')
  })

  it('falls back to the code block for invalid JSON or shape', () => {
    const { unmount } = renderWithProviders(
      <Markdown>{fence('{ not json', 'securo-stats')}</Markdown>,
    )
    expect(document.querySelector('pre')).not.toBeNull()
    unmount()

    renderWithProviders(<Markdown>{fence('{"items":[]}', 'securo-stats')}</Markdown>)
    expect(document.querySelector('pre')?.textContent).toContain('{"items":[]}')
  })
})

describe('Markdown securo-bars blocks', () => {
  it('draws ranked bars with an optional title and accessible label', () => {
    const spec = {
      title: 'Where it went',
      aria_label: 'Dining out spending by payee in November',
      currency: 'BRL',
      data: [
        { name: 'Café Lumen', value: 312.4 },
        { name: 'Padaria Aurora', value: 146 },
      ],
    }
    renderWithProviders(<Markdown>{fence(JSON.stringify(spec), 'securo-bars')}</Markdown>)
    expect(document.querySelector('pre')).toBeNull()
    expect(screen.getByText('Where it went')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Dining out spending by payee in November' })).toBeInTheDocument()
    expect(screen.getByText('Café Lumen')).toBeInTheDocument()
  })

  it('falls back to the code block when no positive rows remain', () => {
    renderWithProviders(
      <Markdown>{fence('{"data":[{"name":"Refund","value":-1}]}', 'securo-bars')}</Markdown>,
    )
    expect(document.querySelector('pre')?.textContent).toContain('Refund')
  })
})

describe('Markdown securo-source blocks', () => {
  it('draws a muted source line with the database icon', () => {
    const { container } = renderWithProviders(
      <Markdown>{fence('From 14 transactions in Dining · 1–30 Nov 2026', 'securo-source')}</Markdown>,
    )
    expect(document.querySelector('pre')).toBeNull()
    expect(screen.getByText('From 14 transactions in Dining · 1–30 Nov 2026')).toBeInTheDocument()
    expect(container.querySelector('.lucide-database')).not.toBeNull()
  })

  it('renders nothing for an empty source fence', () => {
    renderWithProviders(<Markdown>{fence('   \n  ', 'securo-source')}</Markdown>)
    expect(document.querySelector('pre')).toBeNull()
    expect(document.querySelector('.lucide-database')).toBeNull()
  })
})

describe('Markdown securo-followups blocks', () => {
  it('draws follow-up chips and passes clicks to the handler', async () => {
    const onFollowUp = vi.fn()
    const spec = {
      items: ['Break it down by month', 'Compare with my dining budget', 'Show the 14 transactions'],
    }
    const { user } = renderWithProviders(
      <Markdown onFollowUp={onFollowUp}>{fence(JSON.stringify(spec), 'securo-followups')}</Markdown>,
    )
    expect(document.querySelector('pre')).toBeNull()
    const group = screen.getByRole('group', { name: 'Suggested follow-ups' })
    expect(within(group).getAllByRole('button')).toHaveLength(3)
    await user.click(within(group).getByRole('button', { name: 'Show the 14 transactions' }))
    expect(onFollowUp).toHaveBeenCalledWith('Show the 14 transactions')
  })

  it('disables the chips when Markdown has no follow-up handler', () => {
    renderWithProviders(
      <Markdown>{fence('{"items":["Break it down by month"]}', 'securo-followups')}</Markdown>,
    )
    expect(screen.getByRole('button', { name: 'Break it down by month' })).toBeDisabled()
  })

  it('falls back to the code block for invalid JSON or shape', () => {
    const { unmount } = renderWithProviders(
      <Markdown>{fence('{ not json', 'securo-followups')}</Markdown>,
    )
    expect(document.querySelector('pre')).not.toBeNull()
    unmount()

    renderWithProviders(
      <Markdown>{fence('{"items":["ok",2]}', 'securo-followups')}</Markdown>,
    )
    expect(document.querySelector('pre')?.textContent).toContain('"ok"')
  })

  it('renders nothing for an empty list', () => {
    renderWithProviders(
      <Markdown>{fence('{"items":[]}', 'securo-followups')}</Markdown>,
    )
    expect(document.querySelector('pre')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Suggested follow-ups' })).not.toBeInTheDocument()
  })
})

describe('Markdown images', () => {
  it('never loads a remote image from model output, keeping its alt text as prose', () => {
    renderWithProviders(
      <Markdown>{'![Spending chart](https://tracker.example/pixel.png)'}</Markdown>,
    )
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByText('Spending chart')).toBeInTheDocument()
  })
})

describe('Markdown tables', () => {
  it('renders a full-width compact table with a hairline and right-aligned amounts', () => {
    const source = [
      '| Payee | Amount |',
      '| --- | ---: |',
      '| Café Lumen | R$ 312,40 |',
    ].join('\n')
    renderWithProviders(<Markdown>{source}</Markdown>)
    const table = screen.getByRole('table')
    expect(table.className).toContain('w-full')
    expect(table.closest('div')!.className).toContain('overflow-x-auto')
    expect(screen.getByRole('columnheader', { name: 'Payee' }).className).toContain('text-muted-foreground')
    expect(screen.getByRole('columnheader', { name: 'Amount' }).className).toContain('text-end')
    const cell = screen.getByRole('cell', { name: 'R$ 312,40' })
    expect(cell.className).toContain('last:text-end')
    expect(cell.className).toContain('tabular-nums')
  })
})
