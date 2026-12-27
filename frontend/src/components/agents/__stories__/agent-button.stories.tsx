import type { Meta, StoryObj } from '@storybook/react-vite'
import { AgentButton } from '@/components/agents/agent-button'
import type { AgentRunNow, AgentUnreadAnswer } from '@/lib/api'

const nowSeconds = Math.floor(Date.now() / 1000)

const runs: AgentRunNow[] = [
  {
    run_id: 'run-1',
    conversation_id: 'conv-dining',
    agent_id: 'agent-finance',
    label: 'Dining out in November',
    activity: 'tool:list_transactions',
    started_at: nowSeconds - 46,
  },
  {
    run_id: 'run-2',
    conversation_id: 'conv-budget',
    agent_id: 'agent-finance',
    label: 'December budget check',
    activity: 'thinking',
    started_at: nowSeconds - 12,
  },
]

const unread: AgentUnreadAnswer[] = [
  {
    conversation_id: 'conv-recurring',
    agent_id: 'agent-finance',
    title: 'Subscriptions I forgot about',
    answered_at: new Date(Date.now() - 12 * 60_000).toISOString(),
  },
  {
    conversation_id: 'conv-goal',
    agent_id: 'agent-finance',
    title: 'Emergency fund progress',
    answered_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
  },
]

interface StoryProps {
  runs: AgentRunNow[]
  unread: AgentUnreadAnswer[]
  variant: 'pill' | 'icon'
  openPopover?: boolean
}

function ButtonSurface({ runs: runItems, unread: unreadItems, variant, openPopover = false }: StoryProps) {
  return (
    <div className="flex min-h-[360px] items-start justify-center bg-background p-10">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
        <span className="text-sm font-medium">Personal</span>
        <AgentButton
          runs={runItems}
          unread={unreadItems}
          onOpen={() => undefined}
          onOpenRun={() => undefined}
          onOpenUnread={() => undefined}
          variant={variant}
          title="Finance assistant"
          className={openPopover ? 'outline-none' : undefined}
        />
      </div>
    </div>
  )
}

const meta = {
  title: 'Agents/Agent button',
  component: ButtonSurface,
  parameters: { layout: 'fullscreen' },
  args: {
    runs: [],
    unread: [],
    variant: 'pill',
    openPopover: false,
  },
  render: (args) => <ButtonSurface {...args} />,
} satisfies Meta<StoryProps>

export default meta
type Story = StoryObj<StoryProps>

export const IdlePill: Story = {}

export const IdleIcon: Story = {
  args: { variant: 'icon' },
}

export const WorkingPill: Story = {
  args: { runs },
}

export const WorkingIcon: Story = {
  args: { runs, variant: 'icon' },
}

export const UnreadPill: Story = {
  args: { unread },
}

export const UnreadIcon: Story = {
  args: { unread, variant: 'icon' },
}

export const UnreadIconNinePlus: Story = {
  args: {
    unread: Array.from({ length: 12 }, (_, index) => ({
      conversation_id: `conv-${index}`,
      agent_id: 'agent-finance',
      title: `Answer ${index + 1}`,
      answered_at: new Date(Date.now() - index * 60_000).toISOString(),
    })),
    variant: 'icon',
  },
}

export const WorkingAndUnreadPopover: Story = {
  args: { runs, unread, openPopover: true },
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector<HTMLButtonElement>('button[data-working]')
    button?.focus()
    await new Promise((resolve) => setTimeout(resolve, 300))
  },
}
