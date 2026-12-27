import type { Meta, StoryObj } from '@storybook/react-vite'
import { GlobalChatPanel } from '@/components/global-chat-panel'
import { useRegisterPageChatContext } from '@/lib/page-chat-context'
import {
  diningMessages,
  diningThread,
  financeAgent,
  managedAgent,
  recentGlobalConversations,
} from './compat-fixtures'
import { baseHandlers, sleep, waitForSelector } from './compat-support'

const STORAGE_KEY = 'securo.global-chat'

function TransactionsContext() {
  useRegisterPageChatContext(
    {
      path: '/transactions',
      label: 'Transactions',
      summary: 'Transactions list with active filters.',
      filters: { month: 'Dec 2026' },
    },
    'transactions:dec-2026',
  )
  return null
}

function PageBackdrop() {
  return (
    <div className="min-h-screen bg-muted/30 p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-7 w-40 rounded-md bg-foreground/10" />
          <div className="h-8 w-28 rounded-md bg-foreground/10" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-28 rounded-xl border border-border bg-card" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-border bg-card" />
      </div>
    </div>
  )
}

function PanelStory() {
  return (
    <>
      <TransactionsContext />
      <PageBackdrop />
      <GlobalChatPanel open onOpenChange={() => undefined} />
    </>
  )
}

function storeThread(agentId: string, conversationId?: string) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      agentId,
      ...(conversationId ? { conversationByAgent: { [agentId]: conversationId } } : {}),
    }),
  )
}

function clearStorage() {
  localStorage.removeItem(STORAGE_KEY)
  localStorage.removeItem(`${STORAGE_KEY}.window`)
}

const meta = {
  title: 'Agents/Global panel',
  component: PanelStory,
  parameters: { layout: 'fullscreen', route: '/transactions' },
  render: () => <PanelStory />,
  beforeEach: () => {
    clearStorage()
  },
  afterEach: () => {
    clearStorage()
  },
} satisfies Meta<typeof PanelStory>

export default meta
type Story = StoryObj<typeof meta>

export const DockedEmpty: Story = {
  parameters: {
    msw: {
      handlers: baseHandlers({ conversations: [] }),
    },
  },
}

export const DockedHistory: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, diningThread.id)
  },
  parameters: {
    msw: {
      handlers: baseHandlers({
        conversations: recentGlobalConversations,
        messages: { [diningThread.id]: diningMessages },
        resolutions: { [diningThread.id]: [] },
      }),
    },
  },
}

export const HistoryList: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id)
  },
  parameters: {
    msw: {
      handlers: baseHandlers({ conversations: recentGlobalConversations }),
    },
  },
  play: async ({ canvasElement }) => {
    const button = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Thread history"]',
    )
    button?.click()
    await waitForSelector(canvasElement, '[data-testid="ask-history"]')
    await sleep(300)
  },
}

export const HistoryEmpty: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id)
  },
  parameters: {
    msw: {
      handlers: baseHandlers({ conversations: [] }),
    },
  },
  play: async ({ canvasElement }) => {
    const button = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Thread history"]',
    )
    button?.click()
    await waitForSelector(canvasElement, '[data-testid="ask-history-empty"]')
    await sleep(200)
  },
}

export const SingleAgent: Story = {
  parameters: {
    msw: {
      handlers: baseHandlers({
        agents: [financeAgent],
        conversations: [],
      }),
    },
  },
}

export const NoAgent: Story = {
  parameters: {
    msw: {
      handlers: baseHandlers({
        agents: [],
        defaultAgent: null,
        conversations: [],
      }),
    },
  },
  play: async ({ canvasElement }) => {
    await waitForSelector(canvasElement, '[data-testid="ask-unavailable"]')
    const active = canvasElement.ownerDocument.activeElement
    if (active instanceof HTMLElement) active.blur()
    await sleep(250)
  },
}

export const ManagedDocked: Story = {
  parameters: {
    msw: {
      handlers: baseHandlers({
        managed: true,
        agents: [],
        defaultAgent: managedAgent,
        conversations: [],
      }),
    },
  },
}

/**
 * The old floating window mode was removed in the redesign. This renders the
 * new docked Ask panel with the same saved dining thread, so the pair shows
 * floating-before against docked-after.
 */
export const FloatingHistory: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, diningThread.id)
  },
  parameters: {
    msw: {
      handlers: baseHandlers({
        conversations: recentGlobalConversations,
        messages: { [diningThread.id]: diningMessages },
        resolutions: { [diningThread.id]: [] },
      }),
    },
  },
}

export const MobileHistory: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, diningThread.id)
  },
  parameters: {
    msw: {
      handlers: baseHandlers({
        conversations: recentGlobalConversations,
        messages: { [diningThread.id]: diningMessages },
        resolutions: { [diningThread.id]: [] },
      }),
    },
  },
}
