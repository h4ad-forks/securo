import type { Meta, StoryObj } from '@storybook/react-vite'
import { Markdown } from '@/components/agents/markdown'

const fence = (language: string, body: string) => '```' + language + '\n' + body + '\n```'

const stats = {
  items: [
    { label: 'November total', value: 'R$ 842,30', note: '14 purchases', tone: 'neutral' },
    { label: 'Versus October', value: '+ R$ 128,40', note: '↑ 18% higher', tone: 'up' },
    { label: 'Biggest payee', value: 'Café Lumen', note: 'R$ 312,40 · 9 visits', tone: 'neutral' },
  ],
}

const bars = {
  title: 'Where it went',
  aria_label: 'Dining out spending by payee in November',
  currency: 'BRL',
  data: [
    { name: 'Café Lumen', value: 312.4 },
    { name: 'Restaurante Vila', value: 218 },
    { name: 'Padaria Aurora', value: 146 },
    { name: 'Mercado Horizonte', value: 92.5 },
    { name: 'Other', value: 73.4 },
  ],
}

const source = 'From 14 transactions in Dining · 1–30 Nov 2026'

const followUps = {
  items: ['Break it down by month', 'Compare with my dining budget', 'Show the 14 transactions'],
}

const fullAnswer = [
  'You spent **R$ 842,30** on dining out in November across 14 purchases. That is **R$ 128,40 more** than October, an 18% increase driven mostly by the last week of the month.',
  '',
  fence('securo-stats', JSON.stringify(stats, null, 2)),
  '',
  fence('securo-bars', JSON.stringify(bars, null, 2)),
  fence('securo-source', source),
  '',
  fence('securo-followups', JSON.stringify(followUps, null, 2)),
].join('\n')

interface StoryProps {
  markdown: string
  variant?: 'lane' | 'themes'
}

function AnswerSurface({ markdown, variant = 'lane' }: StoryProps) {
  const onFollowUp = () => undefined
  if (variant === 'themes') {
    return (
      <div className="min-h-screen bg-background p-6 text-foreground">
        <div className="mx-auto grid max-w-[1480px] gap-6 lg:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-border bg-background p-6 text-foreground">
            <Markdown onFollowUp={onFollowUp}>{markdown}</Markdown>
          </div>
          <div className="dark min-w-0 rounded-xl border border-border bg-background p-6 text-foreground">
            <Markdown onFollowUp={onFollowUp}>{markdown}</Markdown>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <div className="mx-auto max-w-[720px]">
        <Markdown onFollowUp={onFollowUp}>{markdown}</Markdown>
      </div>
    </div>
  )
}

const meta = {
  title: 'Agents/Answer blocks',
  component: AnswerSurface,
  parameters: { layout: 'fullscreen' },
  args: {
    markdown: fullAnswer,
    variant: 'lane',
  },
  render: (args) => <AnswerSurface {...args} />,
} satisfies Meta<StoryProps>

export default meta
type Story = StoryObj<typeof meta>

export const FullAnswer: Story = {}

export const Stats: Story = {
  args: {
    markdown: [
      'You spent **R$ 842,30** on dining out in November across 14 purchases. That is **R$ 128,40 more** than October.',
      '',
      fence('securo-stats', JSON.stringify(stats, null, 2)),
    ].join('\n'),
  },
}

export const Bars: Story = {
  args: {
    markdown: [
      'You spent **R$ 842,30** on dining out in November.',
      '',
      fence('securo-bars', JSON.stringify(bars, null, 2)),
    ].join('\n'),
  },
}

export const Source: Story = {
  args: {
    markdown: [
      'You spent **R$ 842,30** on dining out in November across 14 purchases.',
      '',
      fence('securo-source', source),
    ].join('\n'),
  },
}

export const FollowUps: Story = {
  args: {
    markdown: [
      'You spent **R$ 842,30** on dining out in November across 14 purchases.',
      '',
      fence('securo-followups', JSON.stringify(followUps, null, 2)),
    ].join('\n'),
  },
}

export const Layout: Story = {
  args: {
    markdown: fullAnswer,
    variant: 'themes',
  },
}
