import type { Meta, StoryObj } from '@storybook/react-vite'
import { http, HttpResponse } from 'msw'
import { GlobalChatPanel } from '@/components/global-chat-panel'
import {
  diningConversation,
  financeAgent,
  managedAgent,
  quietAgent,
  recentConversations,
} from './fixtures'
import { conversationMessages, waitForSelector } from './story-support'

const AGENTS = [financeAgent, quietAgent]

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

function GlobalPanelStory() {
  return (
    <div className="relative">
      <PageBackdrop />
      <GlobalChatPanel open onOpenChange={() => undefined} />
    </div>
  )
}

const meta = {
  title: 'Agents/Global panel',
  component: GlobalPanelStory,
  parameters: { layout: 'fullscreen' },
  render: () => <GlobalPanelStory />,
  afterEach: () => {
    localStorage.removeItem('securo.global-chat')
    localStorage.removeItem('securo.global-chat.window')
  },
} satisfies Meta<typeof GlobalPanelStory>

export default meta
type Story = StoryObj<typeof GlobalPanelStory>

const agentHandlers = [
  http.get('/api/agents', () => HttpResponse.json(AGENTS)),
  http.get('/api/agents/default', () => HttpResponse.json(financeAgent)),
]

const chatHandlers = [...conversationMessages('conv-dining', diningConversation)]

export const DockedEmpty: Story = {
  parameters: {
    msw: {
      handlers: [
        ...agentHandlers,
        http.get('/api/agents/conversations', () => HttpResponse.json([])),
      ],
    },
  },
}

export const DockedHistory: Story = {
  beforeEach: () => {
    localStorage.setItem(
      'securo.global-chat',
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-dining' } }),
    )
  },
  parameters: {
    msw: {
      handlers: [
        ...agentHandlers,
        http.get('/api/agents/conversations', () => HttpResponse.json(recentConversations)),
        ...chatHandlers,
      ],
    },
  },
}

export const HistoryList: Story = {
  beforeEach: () => {
    localStorage.setItem('securo.global-chat', JSON.stringify({ agentId: financeAgent.id }))
  },
  parameters: {
    msw: {
      handlers: [
        ...agentHandlers,
        http.get('/api/agents/conversations', () => HttpResponse.json(recentConversations)),
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const button = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Recent conversations"]',
    )
    button?.click()
    await new Promise((resolve) => setTimeout(resolve, 800))
  },
}

export const HistoryEmpty: Story = {
  beforeEach: () => {
    localStorage.setItem('securo.global-chat', JSON.stringify({ agentId: financeAgent.id }))
  },
  parameters: {
    msw: {
      handlers: [
        ...agentHandlers,
        http.get('/api/agents/conversations', () => HttpResponse.json([])),
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const button = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Recent conversations"]',
    )
    button?.click()
    await new Promise((resolve) => setTimeout(resolve, 600))
  },
}

export const SingleAgent: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/agents', () => HttpResponse.json([financeAgent])),
        http.get('/api/agents/default', () => HttpResponse.json(financeAgent)),
        http.get('/api/agents/conversations', () => HttpResponse.json([])),
      ],
    },
  },
}

export const NoAgent: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/agents', () => HttpResponse.json([])),
        http.get('/api/agents/default', () =>
          HttpResponse.json({ detail: 'No agents' }, { status: 404 }),
        ),
      ],
    },
  },
}

export const ManagedDocked: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/info', () =>
          HttpResponse.json({
            features: {
              agents: true,
              performance_benchmarks: true,
              plugins: false,
              document_ai: false,
              voice_input: false,
              category_fallback: false,
              category_fallback_settings: false,
              managed: true,
            },
            account_management_url: null,
          }),
        ),
        http.get('/api/agents/default', () => HttpResponse.json(managedAgent)),
      ],
    },
  },
}

export const FloatingHistory: Story = {
  beforeEach: () => {
    localStorage.setItem(
      'securo.global-chat',
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-dining' } }),
    )
    localStorage.setItem(
      'securo.global-chat.window',
      JSON.stringify({ mode: 'floating', position: { x: 940, y: 150 }, size: { width: 520, height: 720 } }),
    )
  },
  parameters: {
    msw: {
      handlers: [
        ...agentHandlers,
        http.get('/api/agents/conversations', () => HttpResponse.json(recentConversations)),
        ...chatHandlers,
      ],
    },
  },
}

export const MobileHistory: Story = {
  beforeEach: () => {
    localStorage.setItem(
      'securo.global-chat',
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-dining' } }),
    )
  },
  parameters: {
    msw: {
      handlers: [
        ...agentHandlers,
        http.get('/api/agents/conversations', () => HttpResponse.json(recentConversations)),
        ...chatHandlers,
      ],
    },
  },
}
