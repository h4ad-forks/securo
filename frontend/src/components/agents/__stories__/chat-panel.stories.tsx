import { useState, type ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { History as HistoryIcon, PictureInPicture2, Plus, Settings, X } from 'lucide-react'
import { delay, http, HttpResponse } from 'msw'
import { ChatPanel } from '@/components/agents/chat-panel'
import type { Agent, AgentMessage } from '@/lib/api'
import {
  attachmentsConversation,
  diningConversation,
  failedProposalConversation,
  financeAgent,
  managedAgent,
  memoryConversation,
  navigateConversation,
  proposalConversation,
  quietAgent,
  toolFailureConversation,
  transactionProposalConversation,
  liveUserTurn,
} from './fixtures'
import {
  conversationMessages,
  dropFilesOnComposer,
  installFakeRecorder,
  installStreamFetch,
  pdfFile,
  pngFile,
  resetStreamFetch,
  waitForSelector,
  type StreamScenario,
} from './story-support'

interface PanelStoryProps {
  agent: Agent
  conversationId: string | null
  messages?: AgentMessage[] | (() => AgentMessage[])
  initialMessage?: string | null
  frameWidth?: number
  frameHeight?: number
}

function ChatFrame({
  agent,
  width = 560,
  height = 860,
  children,
}: {
  agent: Agent
  width?: number
  height?: number
  children: ReactNode
}) {
  return (
    <div className="flex min-h-screen items-start justify-center bg-muted/40 p-6">
      <div
        className="flex flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl"
        style={{ width, height }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div className="flex min-w-0 items-center gap-2 px-1">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: agent.color }} aria-hidden />
            <span className="truncate text-sm font-medium">{agent.name}</span>
            {agent.is_default && !agent.is_managed && (
              <span className="shrink-0 rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                Default
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
            {[HistoryIcon, Plus, Settings, PictureInPicture2, X].map((Icon, index) => (
              <span key={index} className="grid size-8 place-items-center rounded-md">
                <Icon className="size-4" />
              </span>
            ))}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  )
}

function PanelStory({
  agent,
  conversationId,
  initialMessage = null,
  frameWidth,
  frameHeight,
}: PanelStoryProps) {
  const [activeConversation, setActiveConversation] = useState<string | null>(conversationId)
  const [message, setMessage] = useState<string | null>(initialMessage)

  return (
    <ChatFrame agent={agent} width={frameWidth} height={frameHeight}>
      <ChatPanel
        agent={agent}
        conversationId={activeConversation}
        onConversationCreated={setActiveConversation}
        onConversationMissing={() => setActiveConversation(null)}
        initialMessage={message}
        onInitialMessageSent={() => setMessage(null)}
        getPageContext={() => null}
      />
    </ChatFrame>
  )
}

function streamSetup(scenario: StreamScenario) {
  return () => {
    installStreamFetch(scenario)
  }
}

function liveStreamStories(
  scenario: StreamScenario,
  initialMessage: string,
  persisted: () => AgentMessage[] = () => liveUserTurn(initialMessage),
  extraHandlers: ReturnType<typeof http.get>[] = [],
): Story {
  return {
    args: { conversationId: null, initialMessage },
    beforeEach: streamSetup(scenario),
    parameters: {
      msw: {
        handlers: [
          ...extraHandlers,
          ...conversationMessages('conv-live', persisted),
        ],
      },
    },
  }
}

let restoreRecorder: (() => void) | null = null

const meta = {
  title: 'Agents/Chat/Panel',
  component: PanelStory,
  parameters: { layout: 'fullscreen' },
  render: (args) => <PanelStory {...args} />,
  args: {
    agent: financeAgent,
    conversationId: null,
    messages: [],
    initialMessage: null,
  },
  afterEach: () => {
    resetStreamFetch()
    restoreRecorder?.()
    restoreRecorder = null
  },
} satisfies Meta<PanelStoryProps>

export default meta
type Story = StoryObj<PanelStoryProps>

export const Empty: Story = {
  args: { conversationId: null },
}

export const EmptyBudgetAgent: Story = {
  args: { agent: quietAgent, conversationId: null },
}

export const EmptyManaged: Story = {
  args: { agent: managedAgent, conversationId: null },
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
      ],
    },
  },
}

export const History: Story = {
  args: { conversationId: 'conv-dining', messages: diningConversation },
  parameters: { msw: { handlers: conversationMessages('conv-dining', diningConversation) } },
}

export const HistoryToolFailure: Story = {
  args: { conversationId: 'conv-tools', messages: toolFailureConversation },
  parameters: { msw: { handlers: conversationMessages('conv-tools', toolFailureConversation) } },
}

export const HistoryAttachments: Story = {
  args: { conversationId: 'conv-attachments', messages: attachmentsConversation },
  parameters: {
    msw: { handlers: conversationMessages('conv-attachments', attachmentsConversation) },
  },
}

export const ProposalPending: Story = {
  args: { conversationId: 'conv-proposal', messages: proposalConversation },
  parameters: {
    msw: { handlers: conversationMessages('conv-proposal', proposalConversation) },
  },
}

export const ProposalApplied: Story = {
  args: { conversationId: 'conv-proposal', messages: proposalConversation },
  beforeEach: () => {
    localStorage.setItem(
      'securo:agent-proposal-applied',
      JSON.stringify({ 'call-budget-proposal': { ts: Date.now() } }),
    )
  },
  parameters: {
    msw: { handlers: conversationMessages('conv-proposal', proposalConversation) },
  },
}

export const ProposalError: Story = {
  args: { conversationId: 'conv-proposal-error', messages: failedProposalConversation },
  parameters: {
    msw: { handlers: conversationMessages('conv-proposal-error', failedProposalConversation) },
  },
}

export const ProposalUpdateTransaction: Story = {
  args: {
    conversationId: 'conv-proposal-update',
    messages: transactionProposalConversation,
  },
  parameters: {
    msw: {
      handlers: conversationMessages('conv-proposal-update', transactionProposalConversation),
    },
  },
}

export const NavigateCard: Story = {
  args: { conversationId: 'conv-navigate', messages: navigateConversation },
  parameters: {
    msw: { handlers: conversationMessages('conv-navigate', navigateConversation) },
  },
}

export const MemoryReceipt: Story = {
  args: { conversationId: 'conv-memory', messages: memoryConversation },
  parameters: {
    msw: { handlers: conversationMessages('conv-memory', memoryConversation) },
  },
}

export const StreamingText: Story = liveStreamStories(
  'text',
  'How much did I spend on dining out in November?',
)

export const Thinking: Story = liveStreamStories('thinking', 'Summarize my spending this month.')

export const ToolRunning: Story = liveStreamStories(
  'tool',
  'How much did I spend on dining out in November?',
)

export const ToolThenAnswer: Story = liveStreamStories(
  'tool-result',
  'How much did I spend on dining out in November?',
)

export const ErrorToolLimit: Story = liveStreamStories(
  'error',
  'Check every account, budget, goal and recurring payment.',
)

export const Stopped: Story = liveStreamStories(
  'stopped',
  'Compare all my accounts for the last five years.',
)

export const QuotaExceeded: Story = liveStreamStories(
  'quota',
  'How much did I spend on dining out in November?',
)

export const ConnectionLost: Story = liveStreamStories(
  'connection-lost',
  'How much did I spend on dining out in November?',
  () =>
    liveUserTurn(
      'How much did I spend on dining out in November?',
      'Your dining spend in November was ',
    ),
  [http.get('/api/agents/runs/:runId/events', () => HttpResponse.error())],
)

export const ComposerWithAttachments: Story = {
  args: { conversationId: null },
  play: async ({ canvasElement }) => {
    await dropFilesOnComposer(canvasElement, [pdfFile(), pngFile()])
  },
}

export const ComposerWithError: Story = {
  args: { conversationId: null },
  play: async ({ canvasElement }) => {
    await dropFilesOnComposer(canvasElement, [
      new File(['notes'], 'notes.txt', { type: 'text/plain' }),
    ])
  },
}

export const VoiceRecording: Story = {
  args: { conversationId: null },
  beforeEach: () => {
    restoreRecorder = installFakeRecorder()
  },
  parameters: {
    msw: { handlers: voiceStatusHandlers() },
  },
  play: async ({ canvasElement }) => {
    const mic = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Speak your message"]',
    )
    mic?.click()
    await new Promise((resolve) => setTimeout(resolve, 1300))
  },
}

export const VoiceTranscribing: Story = {
  args: { conversationId: null },
  beforeEach: () => {
    restoreRecorder = installFakeRecorder()
  },
  parameters: {
    msw: { handlers: [...voiceStatusHandlers(), ...transcribeHandlers()] },
  },
  play: async ({ canvasElement }) => {
    const mic = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Speak your message"]',
    )
    mic?.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
    const stop = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Stop and transcribe"]',
    )
    stop?.click()
    await new Promise((resolve) => setTimeout(resolve, 300))
  },
}

export const RtlHistory: Story = {
  args: { conversationId: 'conv-dining', messages: diningConversation },
  parameters: {
    locale: 'he',
    direction: 'rtl',
    msw: { handlers: conversationMessages('conv-dining', diningConversation) },
  },
}

export const MobileHistory: Story = {
  args: {
    conversationId: 'conv-dining',
    messages: diningConversation,
    frameWidth: 390,
    frameHeight: 844,
  },
  parameters: {
    msw: { handlers: conversationMessages('conv-dining', diningConversation) },
  },
}

export const MobileEmpty: Story = {
  args: { conversationId: null, frameWidth: 390, frameHeight: 844 },
}

export const MobileProposal: Story = {
  args: {
    conversationId: 'conv-proposal',
    messages: proposalConversation,
    frameWidth: 390,
    frameHeight: 844,
  },
  parameters: {
    msw: { handlers: conversationMessages('conv-proposal', proposalConversation) },
  },
}

function voiceStatusHandlers() {
  return [
    http.get('/api/agents/voice-input/status', () =>
      HttpResponse.json({ enabled: true, connection_name: 'OpenAI', model: 'whisper-1' }),
    ),
  ]
}

function transcribeHandlers() {
  return [
    http.post('/api/agents/transcriptions', async () => {
      await delay(60_000)
      return HttpResponse.json({ text: 'How much did I spend on dining out in November?' })
    }),
  ]
}
