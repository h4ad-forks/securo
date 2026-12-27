import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AssistantWorkspace } from '@/components/assistant'
import type { AgentMessage } from '@/lib/api'
import {
  appliedProposalResolution,
  attachmentsMessages,
  attachmentsThread,
  budgetAgent,
  diningMessages,
  diningThread,
  failedProposalMessages,
  financeAgent,
  liveThread,
  liveUserTurn,
  managedAgent,
  memoryMessages,
  memoryThread,
  navigateMessages,
  navigateThread,
  proposalErrorThread,
  proposalMessages,
  proposalThread,
  proposalUpdateThread,
  toolFailureMessages,
  toolFailureThread,
  transactionProposalMessages,
  workspaceConversations,
} from './compat-fixtures'
import {
  baseHandlers,
  dropFilesOnComposer,
  installFakeRecorder,
  installStreamFetch,
  pdfFile,
  pngFile,
  resetStreamFetch,
  sendComposerMessage,
  sleep,
  transcribeHandlers,
  waitForSelector,
  waitForText,
  type StreamScenario,
} from './compat-support'

interface WorkspaceStoryProps {
  threadId: string | null
  agentId: string | null
}

function WorkspaceFrame({ threadId, agentId }: WorkspaceStoryProps) {
  const [currentThread, setCurrentThread] = useState(threadId)
  const [currentAgent, setCurrentAgent] = useState(agentId)
  return (
    <div className="h-dvh">
      <AssistantWorkspace
        threadId={currentThread}
        agentId={currentAgent}
        onSelectThread={(id, nextAgentId) => {
          setCurrentThread(id)
          if (nextAgentId) setCurrentAgent(nextAgentId)
        }}
        onNewThread={(nextAgentId) => {
          setCurrentThread(null)
          if (nextAgentId) setCurrentAgent(nextAgentId)
        }}
        onChangeAgent={(id) => setCurrentAgent(id)}
      />
    </div>
  )
}

let restoreRecorder: (() => void) | null = null

const meta = {
  title: 'Agents/Chat/Panel',
  component: WorkspaceFrame,
  parameters: { layout: 'fullscreen' },
  args: {
    threadId: null,
    agentId: financeAgent.id,
  },
  render: (args, context) => (
    <WorkspaceFrame
      key={context.id}
      threadId={args.threadId}
      agentId={args.agentId}
    />
  ),
  afterEach: () => {
    resetStreamFetch()
    restoreRecorder?.()
    restoreRecorder = null
    localStorage.removeItem('securo.global-chat')
    localStorage.removeItem('securo.global-chat.window')
    localStorage.removeItem('securo:agent-proposal-applied')
  },
} satisfies Meta<WorkspaceStoryProps>

export default meta
type Story = StoryObj<WorkspaceStoryProps>

function diningHandlers() {
  return baseHandlers({
    conversations: workspaceConversations(diningThread),
    messages: { [diningThread.id]: diningMessages },
    resolutions: { [diningThread.id]: [] },
  })
}

export const Empty: Story = {
  args: { threadId: null, agentId: financeAgent.id },
  parameters: {
    route: `/assistant/new?agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(),
      }),
    },
  },
}

export const EmptyBudgetAgent: Story = {
  args: { threadId: null, agentId: budgetAgent.id },
  parameters: {
    route: `/assistant/new?agent=${budgetAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(),
      }),
    },
  },
}

export const EmptyManaged: Story = {
  args: { threadId: null, agentId: managedAgent.id },
  parameters: {
    route: `/assistant/new?agent=${managedAgent.id}`,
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

export const History: Story = {
  args: { threadId: diningThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${diningThread.id}&agent=${financeAgent.id}`,
    msw: { handlers: diningHandlers() },
  },
}

export const HistoryToolFailure: Story = {
  args: { threadId: toolFailureThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${toolFailureThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(toolFailureThread),
        messages: { [toolFailureThread.id]: toolFailureMessages },
        resolutions: { [toolFailureThread.id]: [] },
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const toggle = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label^="Worked"]',
    )
    toggle?.click()
    await waitForSelector(canvasElement, '[data-testid="work-steps"]')
    await sleep(120)
  },
}

export const HistoryAttachments: Story = {
  args: { threadId: attachmentsThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${attachmentsThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(attachmentsThread),
        messages: { [attachmentsThread.id]: attachmentsMessages },
        resolutions: { [attachmentsThread.id]: [] },
      }),
    },
  },
}

export const ProposalPending: Story = {
  args: { threadId: proposalThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${proposalThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(proposalThread),
        messages: { [proposalThread.id]: proposalMessages },
        resolutions: { [proposalThread.id]: [] },
        pending: [
          {
            conversation_id: proposalThread.id,
            tool_call_id: 'call-budget-proposal',
            agent_id: financeAgent.id,
          },
        ],
      }),
    },
  },
}

export const ProposalApplied: Story = {
  args: { threadId: proposalThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${proposalThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(proposalThread),
        messages: { [proposalThread.id]: proposalMessages },
        resolutions: { [proposalThread.id]: [appliedProposalResolution] },
      }),
    },
  },
}

export const ProposalError: Story = {
  args: { threadId: proposalErrorThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${proposalErrorThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(proposalErrorThread),
        messages: { [proposalErrorThread.id]: failedProposalMessages },
        resolutions: { [proposalErrorThread.id]: [] },
      }),
    },
  },
}

export const ProposalUpdateTransaction: Story = {
  args: { threadId: proposalUpdateThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${proposalUpdateThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(proposalUpdateThread),
        messages: { [proposalUpdateThread.id]: transactionProposalMessages },
        resolutions: { [proposalUpdateThread.id]: [] },
        pending: [
          {
            conversation_id: proposalUpdateThread.id,
            tool_call_id: 'call-tx-update',
            agent_id: financeAgent.id,
          },
        ],
      }),
    },
  },
}

export const NavigateCard: Story = {
  args: { threadId: navigateThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${navigateThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(navigateThread),
        messages: { [navigateThread.id]: navigateMessages },
        resolutions: { [navigateThread.id]: [] },
      }),
    },
  },
}

export const MemoryReceipt: Story = {
  args: { threadId: memoryThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${memoryThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(memoryThread),
        messages: { [memoryThread.id]: memoryMessages },
        resolutions: { [memoryThread.id]: [] },
      }),
    },
  },
}

const DINING_QUESTION = 'How much did I spend on dining out in November?'

function liveHandlers(
  persisted: () => AgentMessage[],
  options: { quotaExceeded?: boolean } = {},
) {
  return baseHandlers({
    conversations: workspaceConversations(),
    details: [liveThread],
    messages: { [liveThread.id]: persisted },
    resolutions: { [liveThread.id]: [] },
    quotaExceeded: options.quotaExceeded ?? false,
  })
}

function liveStory(
  scenario: StreamScenario,
  message: string,
  wait: (canvasElement: HTMLElement) => Promise<unknown>,
  persisted: () => AgentMessage[] = () => liveUserTurn(message),
  options: { quotaExceeded?: boolean } = {},
): Story {
  return {
    args: { threadId: null, agentId: financeAgent.id },
    beforeEach: () => {
      installStreamFetch(scenario)
    },
    parameters: {
      route: `/assistant/new?agent=${financeAgent.id}`,
      msw: { handlers: liveHandlers(persisted, options) },
    },
    play: async ({ canvasElement }) => {
      await sendComposerMessage(canvasElement, message)
      await wait(canvasElement)
      await sleep(120)
    },
  }
}

export const StreamingText: Story = liveStory(
  'text',
  DINING_QUESTION,
  async (canvasElement) => {
    await waitForText(canvasElement, 'Let me look at your November spending')
  },
)

export const Thinking: Story = liveStory(
  'thinking',
  'Summarize my spending this month.',
  async (canvasElement) => {
    await waitForSelector(canvasElement, '[data-testid="work-pending-answer"]')
  },
)

export const ToolRunning: Story = liveStory(
  'tool',
  DINING_QUESTION,
  async (canvasElement) => {
    await waitForText(canvasElement, "I'll check that for you.")
    await waitForSelector(canvasElement, '[data-testid="work-live-steps"]')
  },
)

export const ToolThenAnswer: Story = liveStory(
  'tool-result',
  DINING_QUESTION,
  async (canvasElement) => {
    await waitForText(canvasElement, 'across 14 transactions')
  },
)

export const ErrorToolLimit: Story = liveStory(
  'error',
  'Check every account, budget, goal and recurring payment.',
  async (canvasElement) => {
    await waitForText(canvasElement, 'too many steps')
    await waitForSelector(canvasElement, '[role="alert"]')
  },
)

export const Stopped: Story = liveStory(
  'stopped',
  'Compare all my accounts for the last five years.',
  async (canvasElement) => {
    await waitForSelector(canvasElement, '[data-testid="stopped-turn"]')
  },
)

export const QuotaExceeded: Story = liveStory(
  'quota',
  DINING_QUESTION,
  async (canvasElement) => {
    await waitForText(canvasElement, 'assistant messages has been reached')
    await waitForSelector(canvasElement, '[role="alert"]')
  },
  () => [],
  { quotaExceeded: true },
)

export const ConnectionLost: Story = liveStory(
  'connection-lost',
  DINING_QUESTION,
  async (canvasElement) => {
    await waitForText(canvasElement, 'Lost the connection to the answer')
    await waitForSelector(canvasElement, '[role="alert"]')
  },
  () => liveUserTurn(DINING_QUESTION, 'Your dining spend in November was '),
)

export const ComposerWithAttachments: Story = {
  args: { threadId: null, agentId: financeAgent.id },
  parameters: {
    route: `/assistant/new?agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(),
      }),
    },
  },
  play: async ({ canvasElement }) => {
    await dropFilesOnComposer(canvasElement, [
      pdfFile('coffee-lumen-receipt.pdf'),
      pngFile('receipt-photo.png'),
    ])
    await waitForSelector(canvasElement, '[aria-label="Attached files"]')
    await waitForText(canvasElement, 'coffee-lumen-receipt.pdf')
    await sleep(120)
  },
}

export const ComposerWithError: Story = {
  args: { threadId: null, agentId: financeAgent.id },
  parameters: {
    route: `/assistant/new?agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(),
      }),
    },
  },
  play: async ({ canvasElement }) => {
    await dropFilesOnComposer(canvasElement, [
      new File(['notes'], 'notes.txt', { type: 'text/plain' }),
    ])
    await waitForText(canvasElement, 'Only photos')
    await waitForSelector(canvasElement, '[role="alert"]')
    await sleep(120)
  },
}

export const VoiceRecording: Story = {
  args: { threadId: null, agentId: financeAgent.id },
  beforeEach: () => {
    restoreRecorder = installFakeRecorder()
  },
  parameters: {
    route: `/assistant/new?agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(),
        voiceEnabled: true,
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const mic = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Speak your message"]',
    )
    mic?.click()
    await waitForSelector(canvasElement, 'button[aria-label="Stop and transcribe"]')
    await sleep(1300)
  },
}

export const VoiceTranscribing: Story = {
  args: { threadId: null, agentId: financeAgent.id },
  beforeEach: () => {
    restoreRecorder = installFakeRecorder()
  },
  parameters: {
    route: `/assistant/new?agent=${financeAgent.id}`,
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: workspaceConversations(),
          voiceEnabled: true,
        }),
        ...transcribeHandlers(),
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const mic = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Speak your message"]',
    )
    mic?.click()
    const stop = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Stop and transcribe"]',
    )
    await sleep(250)
    stop?.click()
    await waitForSelector(canvasElement, 'button[aria-label^="Transcribing"]')
    await sleep(300)
  },
}

export const RtlHistory: Story = {
  args: { threadId: diningThread.id, agentId: financeAgent.id },
  parameters: {
    locale: 'he',
    direction: 'rtl',
    route: `/assistant?thread=${diningThread.id}&agent=${financeAgent.id}`,
    msw: { handlers: diningHandlers() },
  },
}

export const MobileHistory: Story = {
  args: { threadId: diningThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${diningThread.id}&agent=${financeAgent.id}`,
    msw: { handlers: diningHandlers() },
  },
}

export const MobileEmpty: Story = {
  args: { threadId: null, agentId: financeAgent.id },
  parameters: {
    route: `/assistant/new?agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(),
      }),
    },
  },
}

export const MobileProposal: Story = {
  args: { threadId: proposalThread.id, agentId: financeAgent.id },
  parameters: {
    route: `/assistant?thread=${proposalThread.id}&agent=${financeAgent.id}`,
    msw: {
      handlers: baseHandlers({
        conversations: workspaceConversations(proposalThread),
        messages: { [proposalThread.id]: proposalMessages },
        resolutions: { [proposalThread.id]: [] },
        pending: [
          {
            conversation_id: proposalThread.id,
            tool_call_id: 'call-budget-proposal',
            agent_id: financeAgent.id,
          },
        ],
      }),
    },
  },
}
