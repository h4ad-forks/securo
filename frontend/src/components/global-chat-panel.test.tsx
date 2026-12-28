import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Agent, AgentConversation, AgentMessage } from '@/lib/api'
import { useRegisterPageChatContext } from '@/lib/page-chat-context'
import type { AgentStreamEvent } from '@/lib/agents-stream'
import { GlobalChatPanel } from '@/components/global-chat-panel'
import { renderWithProviders, t } from '@/test/utils'

const api = vi.hoisted(() => ({
  list: vi.fn(),
  getDefault: vi.fn(),
  connections: vi.fn(),
  voiceStatus: vi.fn(),
  quotaMine: vi.fn(),
  messages: vi.fn(),
  conversations: vi.fn(),
  getConversation: vi.fn(),
  organizeConversation: vi.fn(),
  generateTitle: vi.fn(),
  markRead: vi.fn(),
  unread: vi.fn(),
  activeRun: vi.fn(),
  cancelRun: vi.fn(),
  followRun: vi.fn(),
  mineRuns: vi.fn(),
  streamChat: vi.fn(),
  streamRegenerate: vi.fn(),
  setFeedback: vi.fn(),
  proposalsList: vi.fn(),
  proposalsPending: vi.fn(),
  proposalsMarkApplied: vi.fn(),
  proposalsDismiss: vi.fn(),
  knowledgeList: vi.fn(),
}))

const flags = vi.hoisted(() => ({ managedInstance: false }))
const workspaceState = vi.hoisted(() => ({ canWrite: true }))

vi.mock('@/hooks/use-feature-flags', () => ({
  useFeatureFlags: () => ({ isLoading: false, agentsEnabled: true, managedInstance: flags.managedInstance }),
}))
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => ({ canWrite: workspaceState.canWrite }) }))
vi.mock('@/hooks/use-display-locale', () => ({ useDateLocale: () => 'en-GB', useDisplayLocale: () => 'en-GB' }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

vi.mock('@/lib/api', () => ({
  agents: {
    list: api.list,
    getDefault: api.getDefault,
    connections: { list: api.connections },
    voiceInput: { status: api.voiceStatus },
    runs: { mine: api.mineRuns, active: api.activeRun, cancel: api.cancelRun },
    conversations: {
      list: api.conversations,
      get: api.getConversation,
      organize: api.organizeConversation,
      messages: api.messages,
      generateTitle: api.generateTitle,
      markRead: api.markRead,
      unread: api.unread,
    },
    messages: { setFeedback: api.setFeedback },
    proposals: {
      list: api.proposalsList,
      pending: api.proposalsPending,
      markApplied: api.proposalsMarkApplied,
      dismiss: api.proposalsDismiss,
    },
    knowledge: { list: api.knowledgeList },
  },
  quotas: { mine: api.quotaMine },
}))

vi.mock('@/lib/agents-stream', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agents-stream')>()),
  streamChat: api.streamChat,
  streamRegenerate: api.streamRegenerate,
  followRun: api.followRun,
}))

const STORAGE_KEY = 'securo.global-chat'

const financeAgent: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: null,
  system_prompt: '',
  icon: 'sparkles',
  color: '#6366F1',
  connection_id: null,
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.3,
  extra: {},
  auto_context: true,
  is_default: true,
  is_archived: false,
  conversation_count: 0,
  knowledge_count: 0,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}
const budgetAgent: Agent = {
  ...financeAgent,
  id: 'agent-budget',
  name: 'Budget watcher',
  is_default: false,
  color: '#0EA5E9',
}
const otherAgent: Agent = { ...financeAgent, id: 'first-agent', name: 'First agent', is_default: false }

function conversation(overrides: Partial<AgentConversation> = {}): AgentConversation {
  const now = new Date().toISOString()
  return {
    id: 'conv-1',
    agent_id: financeAgent.id,
    channel: 'web',
    title: null,
    created_at: now,
    updated_at: now,
    settled_override: null,
    settled_at: null,
    unsettled_at: null,
    snoozed_until: null,
    snoozed_at: null,
    last_snooze_wake_at: null,
    archived_at: null,
    pinned_at: null,
    auto_settle_disabled_at: null,
    latest_pending_proposal_at: null,
    ...overrides,
  }
}

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status } })
}

function stored() {
  return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
}

let seq = 0
function message(over: Partial<AgentMessage> & { role: AgentMessage['role'] }): AgentMessage {
  seq += 1
  return {
    id: `m-${seq}`,
    ordinal: seq,
    content: null,
    tool_calls: null,
    tool_result: null,
    citations: null,
    attachments: null,
    input_tokens: null,
    output_tokens: null,
    created_at: new Date().toISOString(),
    ...over,
  }
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function NavCapture({ onReady }: { onReady: (navigate: ReturnType<typeof useNavigate>) => void }) {
  const navigate = useNavigate()
  onReady(navigate)
  return null
}

function TransactionsContext({ month = 'Dec 2026' }: { month?: string }) {
  useRegisterPageChatContext(
    {
      path: '/transactions',
      label: 'Transactions',
      summary: 'Transactions list with active filters.',
      filters: { month },
    },
    `transactions:${month}`,
  )
  return null
}

function BudgetsContext() {
  useRegisterPageChatContext(
    { path: '/budgets', label: 'Budgets', summary: 'Budgets overview.' },
    'budgets',
  )
  return null
}

function RouteContext() {
  const location = useLocation()
  return location.pathname.startsWith('/budgets') ? <BudgetsContext /> : <TransactionsContext />
}

const closeLabel = t('agents.askPanel.close', { defaultValue: 'Close assistant' })
const historyLabel = t('agents.askPanel.history', { defaultValue: 'Thread history' })
const newThreadLabel = t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })
const expandLabel = t('agents.askPanel.expand', { defaultValue: 'Expand to workspace' })
const stopLabel = t('agents.workspace.composer.stop', { defaultValue: 'Stop the answer' })
const sendLabel = t('agents.workspace.composer.send', { defaultValue: 'Send message' })
const messageLabel = t('agents.workspace.composer.messageLabel', {
  name: 'Finance assistant',
  defaultValue: 'Message {{name}}',
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  flags.managedInstance = false
  workspaceState.canWrite = true
  seq = 0
  api.list.mockResolvedValue([financeAgent])
  api.getDefault.mockResolvedValue(financeAgent)
  api.connections.mockResolvedValue([])
  api.voiceStatus.mockResolvedValue({ enabled: false, connection_name: null, model: null })
  api.quotaMine.mockResolvedValue({ enforced: false, info_url: null, counters: [] })
  api.messages.mockResolvedValue([])
  api.conversations.mockResolvedValue([])
  api.getConversation.mockImplementation((id: string) => Promise.resolve(conversation({ id })))
  api.generateTitle.mockResolvedValue({})
  api.markRead.mockResolvedValue(undefined)
  api.unread.mockResolvedValue({ count: 0, items: [] })
  api.activeRun.mockResolvedValue({ run_id: null, status: null })
  api.cancelRun.mockResolvedValue(undefined)
  api.followRun.mockResolvedValue(undefined)
  api.mineRuns.mockResolvedValue([])
  api.streamChat.mockResolvedValue(undefined)
  api.streamRegenerate.mockResolvedValue(undefined)
  api.setFeedback.mockImplementation(
    (_conversationId: string, messageId: string, rating: 'up' | 'down' | null) =>
      Promise.resolve({ id: messageId, feedback: rating }),
  )
  api.proposalsList.mockResolvedValue([])
  api.proposalsPending.mockResolvedValue([])
  api.proposalsMarkApplied.mockResolvedValue({})
  api.proposalsDismiss.mockResolvedValue({})
  api.knowledgeList.mockResolvedValue({ items: [], total: 0 })
})

afterEach(() => {
  flags.managedInstance = false
  workspaceState.canWrite = true
})

describe('Ask panel (GlobalChatPanel)', () => {
  it('renders nothing while closed and does not load agents', () => {
    renderWithProviders(<GlobalChatPanel open={false} onOpenChange={() => {}} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.list).not.toHaveBeenCalled()
    expect(api.getDefault).not.toHaveBeenCalled()
  })

  it('rates an answer and regenerates the latest turn from the panel', async () => {
    workspaceState.canWrite = false
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    const history = [
      message({ role: 'user', content: 'Weekend spending?' }),
      message({ role: 'assistant', content: 'Mostly food.' }),
    ]
    const fresh = [history[0], { ...history[1], id: 'm-fresh', content: 'Regenerated panel answer.' }]
    let persisted = history
    api.messages.mockImplementation(async () => persisted)
    api.setFeedback.mockImplementation(
      (_conversationId: string, messageId: string, rating: 'up' | 'down' | null) =>
        Promise.resolve({ ...history[1], id: messageId, feedback: rating }),
    )
    let finish: (() => void) | null = null
    api.streamRegenerate.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'conversation', conversation_id: 'conv-1' })
      onEvent({ kind: 'run', run_id: 'run-regen' })
      onEvent({ kind: 'text_delta', text: 'Regenerated draft' })
      return new Promise<void>((resolve) => {
        finish = () => {
          persisted = fresh
          onEvent({ kind: 'done', finish_reason: 'stop' })
          resolve()
        }
      })
    })
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    expect(await screen.findByText('Mostly food.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Helpful' }))
    await waitFor(() =>
      expect(api.setFeedback).toHaveBeenCalledWith('conv-1', history[1].id, 'up'),
    )
    await user.click(screen.getByRole('button', { name: 'Regenerate answer' }))
    await waitFor(() =>
      expect(api.streamRegenerate).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'conv-1' })),
    )
    expect(await screen.findByText(/Regenerated draft/)).toBeInTheDocument()
    expect(screen.getAllByTestId('user-turn')).toHaveLength(1)
    await act(async () => {
      finish?.()
    })
    expect(await screen.findByText('Regenerated panel answer.')).toBeInTheDocument()
    expect(screen.getAllByTestId('user-turn')).toHaveLength(1)
  })

  it('fills and focuses the composer from a follow-up chip without sending', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        agentId: financeAgent.id,
        conversationByAgent: { [financeAgent.id]: 'conv-1' },
      }),
    )
    api.messages.mockResolvedValue([
      message({ role: 'user', content: 'Dining out in November?' }),
      message({
        role: 'assistant',
        content:
          'You spent **R$ 842,30**.\n\n```securo-followups\n{"items":["Break it down by month","Show the 14 transactions"]}\n```',
      }),
    ])
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    const chip = await screen.findByRole('button', { name: 'Show the 14 transactions' })
    const input = screen.getByRole('textbox', { name: messageLabel })
    await user.type(input, 'existing text')
    await user.click(chip)
    expect(input).toHaveValue('Show the 14 transactions')
    await waitFor(() => expect(input).toHaveFocus())
    expect(api.streamChat).not.toHaveBeenCalled()
  })

  it('shows the header, the page context chip and composer, and the quiet empty state', async () => {
    const { user } = renderWithProviders(
      <>
        <TransactionsContext />
        <GlobalChatPanel open onOpenChange={() => {}} />
      </>,
      { route: '/transactions' },
    )

    const dialog = await screen.findByRole('dialog', { name: 'Ask Finance assistant' })
    expect(dialog).toHaveAttribute('data-chat-mode', 'docked')
    const input = await screen.findByRole('textbox', { name: messageLabel })
    expect(input).toHaveAttribute('placeholder', 'Ask about transactions…')
    expect(input).toBeInTheDocument()

    expect(screen.getAllByText('Finance assistant').length).toBeGreaterThan(0)
    expect(screen.getAllByText('gpt-4.1-mini').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Agent: Finance assistant' })).toBeInTheDocument()
    expect(screen.getByTestId('ask-page-context')).toHaveTextContent('Transactions · Dec 2026')
    expect(screen.getByText('Ask about transactions or this page.')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Suggested questions' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Where did my money go this month?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show uncategorized transactions' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compare spending with my budget' })).toBeInTheDocument()

    // Header actions carry names and hints, never a native title.
    for (const label of [historyLabel, newThreadLabel, expandLabel, closeLabel]) {
      const button = screen.getByRole('button', { name: label })
      expect(button).not.toHaveAttribute('title')
    }

    await user.click(screen.getByRole('button', { name: 'Show uncategorized transactions' }))
    expect(input).toHaveValue('Show uncategorized transactions')
    expect(api.streamChat).not.toHaveBeenCalled()
  })

  it('recomputes the page chip and placeholder when the page behind changes', async () => {
    let go: ReturnType<typeof useNavigate> = () => {}
    renderWithProviders(
      <>
        <NavCapture onReady={(navigate) => { go = navigate }} />
        <RouteContext />
        <GlobalChatPanel open onOpenChange={() => {}} />
      </>,
      { route: '/transactions' },
    )

    expect(await screen.findByTestId('ask-page-context')).toHaveTextContent('Transactions · Dec 2026')
    expect(screen.getByRole('textbox', { name: messageLabel })).toHaveAttribute('placeholder', 'Ask about transactions…')

    act(() => go('/budgets'))

    await waitFor(() => expect(screen.getByTestId('ask-page-context')).toHaveTextContent('Budgets'))
    expect(screen.getByTestId('ask-page-context')).not.toHaveTextContent('Dec 2026')
    expect(screen.getByRole('textbox', { name: messageLabel })).toHaveAttribute('placeholder', 'Ask about budgets…')
    expect(await screen.findByText('Ask about budgets or this page.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('sends the page context, streams the answer and marks the thread read', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: financeAgent.id }))
    const persisted: AgentMessage[] = []
    let finish: () => void = () => {}
    api.messages.mockImplementation(async () => persisted)
    api.streamChat.mockImplementation(async ({ onEvent }: { onEvent: (ev: AgentStreamEvent, id?: string) => void }) => {
      onEvent({ kind: 'conversation', conversation_id: 'conv-new' }, '1-0')
      onEvent({ kind: 'run', run_id: 'run-new' }, '2-0')
      onEvent({ kind: 'text_delta', text: 'Dining is R$ 842,30.' }, '3-0')
      await new Promise<void>((resolve) => { finish = resolve })
      onEvent({ kind: 'done', finish_reason: 'stop' }, '4-0')
    })

    const { user } = renderWithProviders(
      <>
        <TransactionsContext />
        <GlobalChatPanel open onOpenChange={() => {}} />
      </>,
      { route: '/transactions' },
    )

    const input = await screen.findByRole('textbox', { name: messageLabel })
    await user.type(input, 'Why is dining higher?{Enter}')

    await waitFor(() => expect(api.streamChat).toHaveBeenCalledTimes(1))
    expect(api.streamChat.mock.calls[0][0]).toMatchObject({
      agentId: financeAgent.id,
      content: 'Why is dining higher?',
      conversationId: null,
    })
    expect(api.streamChat.mock.calls[0][0].pageContext).toMatchObject({
      label: 'Transactions',
      filters: { month: 'Dec 2026' },
    })

    expect(await screen.findByText(/Dining is R\$ 842,30/)).toBeInTheDocument()
    expect(screen.getByTestId('work-live')).toBeInTheDocument()
    expect(stored().conversationByAgent?.[financeAgent.id]).toBe('conv-new')

    persisted.push(
      message({ role: 'user', content: 'Why is dining higher?' }),
      message({ role: 'assistant', content: 'Dining is R$ 842,30.' }),
    )
    await act(async () => { finish() })

    await waitFor(() => expect(api.markRead).toHaveBeenCalledWith('conv-new', persisted[1].id))
    expect(screen.getByText(/Dining is R\$ 842,30/)).toBeInTheDocument()
  })

  it('shows live work while sending and Stop cancels the run', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: financeAgent.id }))
    let emit: (ev: AgentStreamEvent, id?: string) => void = () => {}
    api.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent, id?: string) => void }) => {
      emit = onEvent
      return new Promise<void>(() => {})
    })

    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    const input = await screen.findByRole('textbox', { name: messageLabel })
    await user.type(input, 'How much did I spend?{Enter}')

    const live = await screen.findByTestId('work-live')
    expect(live).toHaveTextContent(/Working for \d:\d\d/)
    expect(screen.getByTestId('work-pending-answer')).toBeInTheDocument()

    // The run id arrives on the stream; only then is Stop allowed.
    const stop = screen.getByRole('button', { name: stopLabel })
    expect(stop).toBeDisabled()
    act(() => emit({ kind: 'run', run_id: 'run-9' }, '1-0'))
    await waitFor(() => expect(screen.getByRole('button', { name: stopLabel })).toBeEnabled())

    await user.click(screen.getByRole('button', { name: stopLabel }))
    expect(api.cancelRun).toHaveBeenCalledWith('run-9')
  })

  it('lists real threads in history grouped by day and loads the picked thread', async () => {
    const now = new Date()
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0).toISOString()
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0).toISOString()
    const conversations: AgentConversation[] = [
      conversation({ id: 'conv-today', title: 'Dining this month', created_at: today, updated_at: today }),
      conversation({ id: 'conv-untitled', agent_id: budgetAgent.id, created_at: yesterday, updated_at: yesterday }),
    ]
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-today' } }),
    )
    api.list.mockResolvedValue([financeAgent, budgetAgent])
    api.conversations.mockResolvedValue(conversations)

    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    await screen.findByRole('textbox', { name: messageLabel })

    await user.click(screen.getByRole('button', { name: historyLabel }))

    const history = await screen.findByTestId('ask-history')
    expect(history).toHaveTextContent('Today')
    expect(history).toHaveTextContent('Yesterday')
    expect(screen.getByTestId('ask-history-row-conv-today')).toHaveTextContent('Dining this month')
    expect(screen.getByTestId('ask-history-row-conv-today')).toHaveTextContent('Finance assistant')
    expect(screen.getByTestId('ask-history-row-conv-today')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTestId('ask-history-row-conv-untitled')).toHaveTextContent('New thread')
    expect(screen.getByTestId('ask-history-row-conv-untitled')).toHaveTextContent('Budget watcher')

    await user.click(screen.getByTestId('ask-history-row-conv-untitled'))

    await waitFor(() => expect(stored().agentId).toBe(budgetAgent.id))
    expect(stored().conversationByAgent?.[budgetAgent.id]).toBe('conv-untitled')
    expect(screen.queryByTestId('ask-history')).not.toBeInTheDocument()
    await waitFor(() => expect(api.messages).toHaveBeenCalledWith('conv-untitled'))
    expect((await screen.findAllByText('Budget watcher')).length).toBeGreaterThan(0)
  })

  it('groups waiting, snoozed, settled and archived threads in history, with archived collapsed', async () => {
    const now = new Date().toISOString()
    api.conversations.mockImplementation((_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
      Promise.resolve(archived === 'only'
        ? [conversation({ id: 'archived', title: 'Closed thread', archived_at: now })]
        : [
            conversation({ id: 'waiting', title: 'Review a transfer', latest_pending_proposal_at: now }),
            conversation({ id: 'snoozed', title: 'Check spending tomorrow', snoozed_at: now, snoozed_until: '9999-12-31T23:59:59Z' }),
            conversation({ id: 'settled', title: 'December review', settled_at: now }),
          ]))
    api.unread.mockResolvedValue({
      count: 1,
      items: [{
        conversation_id: 'waiting',
        agent_id: financeAgent.id,
        title: 'Review a transfer',
        answered_at: now,
      }],
    })

    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    await user.click(await screen.findByRole('button', { name: historyLabel }))

    const history = await screen.findByTestId('ask-history')
    expect(history).toHaveTextContent(t('agents.workspace.lifecycle.needsYou'))
    expect(history).toHaveTextContent(t('agents.workspace.lifecycle.snoozed'))
    expect(history).toHaveTextContent(t('agents.workspace.lifecycle.settled'))
    expect(history).toHaveTextContent('Review a transfer')
    expect(history).toHaveTextContent('Check spending tomorrow')
    expect(history).toHaveTextContent('December review')
    expect(within(screen.getByTestId('ask-history-row-waiting')).getByTestId('ask-history-unread'))
      .toHaveTextContent('Unread')
    expect(api.conversations).toHaveBeenCalledWith(undefined, 50, undefined, 'only')

    const archivedShelf = screen.getByRole('button', { name: 'Archived (1)' })
    expect(archivedShelf).toHaveAttribute('aria-expanded', 'false')
    expect(history).not.toHaveTextContent('Closed thread')
    await user.click(archivedShelf)
    expect(archivedShelf).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('ask-history-row-archived')).toHaveTextContent('Closed thread')
  })

  it('opens an archived thread from history read-only and unarchives it from the row menu', async () => {
    const now = new Date().toISOString()
    let stored = conversation({ id: 'archived', title: 'Closed thread', archived_at: now })
    api.conversations.mockImplementation((_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
      Promise.resolve(archived === 'only'
        ? (stored.archived_at ? [stored] : [])
        : (stored.archived_at ? [] : [stored])))
    api.getConversation.mockImplementation((id: string) => Promise.resolve({ ...stored, id }))
    api.messages.mockResolvedValue([
      message({ role: 'user', content: 'Question' }),
      message({ role: 'assistant', content: 'Saved answer' }),
    ])
    api.organizeConversation.mockImplementation((_id: string, payload: { action: string }) => {
      if (payload.action === 'unarchive') stored = { ...stored, archived_at: null }
      return Promise.resolve(stored)
    })
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    await user.click(await screen.findByRole('button', { name: historyLabel }))
    await user.click(await screen.findByRole('button', { name: 'Archived (1)' }))
    const row = screen.getByTestId('ask-history-row-archived')
    await user.click(row)

    expect(await screen.findByText('Saved answer')).toBeInTheDocument()
    expect(await screen.findByText(t('agents.workspace.lifecycle.archivedNotice'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: sendLabel })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: historyLabel }))
    await screen.findByTestId('ask-history')
    const archivedRow = await screen.findByTestId('ask-history-row-archived')
    const wrapper = archivedRow.parentElement!
    await user.click(within(wrapper).getByRole('button', { name: 'More thread actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Unarchive' }))
    await waitFor(() =>
      expect(api.organizeConversation).toHaveBeenCalledWith('archived', { action: 'unarchive' }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Archived/ })).not.toBeInTheDocument(),
    )
    await user.click(screen.getByTestId('ask-history-row-archived'))
    await waitFor(() => expect(screen.getByRole('textbox', { name: messageLabel })).toBeEnabled())
  })

  it('keeps a remembered archived thread read-only until unarchived', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    let thread = conversation({ archived_at: new Date().toISOString() })
    api.getConversation.mockImplementation(() => Promise.resolve(thread))
    api.organizeConversation.mockImplementation(() => {
      thread = { ...thread, archived_at: null }
      return Promise.resolve(thread)
    })
    api.messages.mockResolvedValue([
      message({ role: 'user', content: 'Question' }),
      message({ role: 'assistant', content: 'Saved answer' }),
    ])

    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    expect(await screen.findByText('Saved answer')).toBeInTheDocument()
    expect(await screen.findByText(t('agents.workspace.lifecycle.archivedNotice'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: sendLabel })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: messageLabel })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: t('agents.workspace.lifecycle.unarchive') }))

    expect(api.organizeConversation).toHaveBeenCalledWith('conv-1', { action: 'unarchive' })
    await waitFor(() => expect(screen.getByRole('textbox', { name: messageLabel })).toBeEnabled())
  })

  it('starts a new thread and forgets the stored one', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    api.messages.mockResolvedValue([
      message({ role: 'user', content: 'Question' }),
      message({ role: 'assistant', content: 'Answer' }),
    ])
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    expect(await screen.findByText('Answer')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: newThreadLabel }))

    await waitFor(() => expect(stored().conversationByAgent?.[financeAgent.id]).toBeUndefined())
    expect(await screen.findByTestId('ask-empty')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: messageLabel })).toBeInTheDocument()
  })

  it('lets go of a followed answer when New thread opens', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    api.messages.mockResolvedValue([message({ role: 'user', content: 'Weekend spending?' })])
    api.activeRun.mockResolvedValue({ run_id: 'run-4', status: 'running' })
    api.followRun.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'text_delta', text: 'Busy elsewhere' })
      return new Promise<void>(() => {})
    })

    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    expect(await screen.findByText(/Busy elsewhere/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: stopLabel })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: newThreadLabel }))

    await waitFor(() => expect(screen.queryByRole('button', { name: stopLabel })).not.toBeInTheDocument())
    expect(screen.queryByText(/Busy elsewhere/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: sendLabel })).toBeInTheDocument()
  })

  it('expands a thread or a new thread into the Assistant workspace and closes the panel', async () => {
    function Host() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <GlobalChatPanel open={open} onOpenChange={setOpen} />
          <Where />
        </>
      )
    }
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    const first = renderWithProviders(<Host />, { route: '/' })
    await screen.findByRole('textbox', { name: messageLabel })
    await first.user.click(screen.getByRole('button', { name: expandLabel }))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent(`/assistant?thread=conv-1&agent=${financeAgent.id}`),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    first.unmount()

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: financeAgent.id }))
    const second = renderWithProviders(<Host />, { route: '/' })
    await screen.findByRole('textbox', { name: messageLabel })
    await second.user.click(screen.getByRole('button', { name: expandLabel }))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent(`/assistant/new?agent=${financeAgent.id}`),
    )
  })

  it('sends an initial message once, only after the default agent is known', async () => {
    let answer: (agent: Agent) => void = () => {}
    const sent = vi.fn()
    api.list.mockResolvedValue([otherAgent, budgetAgent])
    api.getDefault.mockReturnValue(new Promise<Agent>((resolve) => { answer = resolve }))

    const { rerender } = renderWithProviders(
      <GlobalChatPanel open onOpenChange={() => {}} initialMessage="How am I doing?" onInitialMessageSent={sent} />,
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(api.streamChat).not.toHaveBeenCalled()

    answer({ ...budgetAgent, is_default: true })
    await waitFor(() => expect(api.streamChat).toHaveBeenCalledTimes(1))
    expect(api.streamChat.mock.calls[0][0]).toMatchObject({
      agentId: budgetAgent.id,
      content: 'How am I doing?',
    })
    expect(sent).toHaveBeenCalledTimes(1)

    rerender(
      <GlobalChatPanel open onOpenChange={() => {}} initialMessage="How am I doing?" onInitialMessageSent={sent} />,
    )
    expect(api.streamChat).toHaveBeenCalledTimes(1)

    rerender(<GlobalChatPanel open onOpenChange={() => {}} initialMessage={null} onInitialMessageSent={sent} />)
    rerender(<GlobalChatPanel open onOpenChange={() => {}} initialMessage="And next month?" onInitialMessageSent={sent} />)
    await waitFor(() => expect(api.streamChat).toHaveBeenCalledTimes(2))
    expect(api.streamChat.mock.calls[1][0]).toMatchObject({ content: 'And next month?' })
  })

  it('opens on the focused conversation and its agent', async () => {
    api.list.mockResolvedValue([financeAgent, budgetAgent])
    renderWithProviders(
      <GlobalChatPanel
        open
        onOpenChange={() => {}}
        focus={{ agentId: budgetAgent.id, conversationId: 'conv-budget', nonce: 1 }}
      />,
    )

    await waitFor(() => expect(stored().agentId).toBe(budgetAgent.id))
    expect(stored().conversationByAgent?.[budgetAgent.id]).toBe('conv-budget')
    await waitFor(() => expect(api.messages).toHaveBeenCalledWith('conv-budget'))
    expect((await screen.findAllByText('Budget watcher')).length).toBeGreaterThan(0)
  })

  it('resumes a stored conversation and forgets one deleted elsewhere', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    api.messages.mockResolvedValue([
      message({ role: 'user', content: 'Weekend spending?' }),
      message({ role: 'assistant', content: 'Mostly food.' }),
    ])
    const first = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    expect(await screen.findByText('Mostly food.')).toBeInTheDocument()
    expect(api.messages).toHaveBeenCalledWith('conv-1')
    first.unmount()

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-gone' } }),
    )
    api.messages.mockReset()
    api.messages.mockRejectedValue(httpError(404))
    const second = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    await waitFor(() => expect(stored().conversationByAgent?.[financeAgent.id]).toBeUndefined())
    expect(api.messages).toHaveBeenCalledTimes(1)

    const input = await screen.findByRole('textbox', { name: messageLabel })
    await second.user.type(input, 'hello{Enter}')
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled())
    expect(api.streamChat.mock.calls[0][0]).toMatchObject({ agentId: financeAgent.id, conversationId: null })
  })

  it('keeps the conversation when loading it fails for another reason', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-gone' } }),
    )
    api.messages.mockRejectedValue(httpError(500))
    renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    await waitFor(() => expect(api.messages).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(stored().conversationByAgent?.[financeAgent.id]).toBe('conv-gone')
  })

  it('opens a page from a navigate card and keeps the panel docked', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: financeAgent.id, conversationByAgent: { [financeAgent.id]: 'conv-1' } }),
    )
    const page = {
      kind: 'navigate',
      page: 'transactions',
      title: 'Transactions',
      url: '/transactions?uncategorized=1',
      filters: { uncategorized: '1' },
      label: 'Uncategorized',
      open: false,
    }
    api.messages.mockResolvedValue([
      message({ role: 'user', content: 'Show uncategorized' }),
      message({ role: 'assistant', content: null, tool_calls: [{ id: 'c1', name: 'show_page', arguments: {} }] }),
      message({
        role: 'tool',
        content: '{}',
        tool_result: { tool_call_id: 'c1', name: 'show_page', ok: true, data: page },
      }),
    ])

    function Host() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <GlobalChatPanel open={open} onOpenChange={setOpen} />
          <Where />
        </>
      )
    }
    const { user } = renderWithProviders(<Host />, { route: '/budgets' })
    const openButton = await screen.findByRole('button', { name: t('agents.navigate.open') })
    await user.click(openButton)

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/transactions?uncategorized=1'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: messageLabel })).toBeInTheDocument()
  })

  it('follows a page the answer asks to open while keeping the panel docked', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: financeAgent.id }))
    let emit: (ev: AgentStreamEvent, id?: string) => void = () => {}
    api.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent, id?: string) => void }) => {
      emit = onEvent
      return new Promise<void>(() => {})
    })
    const page = {
      kind: 'navigate',
      page: 'transactions',
      title: 'Transactions',
      url: '/transactions?uncategorized=1',
      filters: { uncategorized: '1' },
      label: 'Uncategorized',
      open: true,
    }

    function Host() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <GlobalChatPanel open={open} onOpenChange={setOpen} />
          <Where />
        </>
      )
    }
    const { user } = renderWithProviders(<Host />, { route: '/budgets' })
    const input = await screen.findByRole('textbox', { name: messageLabel })
    await user.type(input, 'Take me to my uncategorized transactions{Enter}')
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled())

    act(() => emit({ kind: 'tool_call', tool_name: 'show_page', tool_args: {} }))
    act(() => emit({ kind: 'tool_result', tool_name: 'show_page', tool_result: { ok: true, data: page } }))

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/transactions?uncategorized=1'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('uses the single managed assistant with no agent picker, model or provider', async () => {
    flags.managedInstance = true
    const assistant: Agent = {
      ...financeAgent,
      id: 'managed-1',
      name: 'Operator helper v2',
      is_managed: true,
      is_default: false,
      provider: 'openai',
      model: 'vendor/some-model',
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: 'other' }))
    api.getDefault.mockResolvedValue(assistant)
    const sent = vi.fn()

    renderWithProviders(
      <GlobalChatPanel open onOpenChange={() => {}} initialMessage="Hi" onInitialMessageSent={sent} />,
    )

    await waitFor(() => expect(api.streamChat).toHaveBeenCalledTimes(1))
    expect(api.streamChat.mock.calls[0][0]).toMatchObject({ agentId: 'managed-1', content: 'Hi' })
    expect(api.list).not.toHaveBeenCalled()
    expect(api.connections).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Ask Assistant' })).toBeInTheDocument()
    expect(screen.getAllByText(t('nav.assistant')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Operator helper v2')).not.toBeInTheDocument()
    expect(screen.queryByText(/some-model/)).not.toBeInTheDocument()
    expect(screen.queryByText(/openai/)).not.toBeInTheDocument()
    expect(screen.queryByText(/via/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('agents.globalChat.selectAgent') })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Agents/ })).not.toBeInTheDocument()
  })

  it('says the managed assistant is unavailable, with no way to the builder', async () => {
    flags.managedInstance = true
    api.getDefault.mockRejectedValue(httpError(404))
    renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    expect(await screen.findByText(t('agents.globalChat.managedUnavailable'))).toBeInTheDocument()
    expect(screen.queryByText(t('agents.globalChat.openAgents'))).not.toBeInTheDocument()
  })

  it('shows a quiet no-agent state and an error state that can retry', async () => {
    api.list.mockResolvedValue([])
    const first = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    expect(
      await screen.findByText(
        t('agents.askPanel.noAgents', {
          defaultValue: 'No agent available. Create one on the Agents page to ask about this page.',
        }),
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('agents.globalChat.openAgents') })).toHaveAttribute('href', '/agents')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    first.unmount()

    api.list.mockRejectedValueOnce(httpError(500)).mockResolvedValue([financeAgent])
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    expect(await screen.findByTestId('ask-agents-error')).toHaveTextContent("Couldn't load your agents.")
    await user.click(
      screen.getByRole('button', { name: t('agents.workspace.retry', { defaultValue: 'Try again' }) }),
    )
    await waitFor(() => expect(screen.getByRole('textbox', { name: messageLabel })).toBeInTheDocument())
  })

  it('exposes dialog semantics, closes with Escape, and uses the full-screen sheet classes on phones', async () => {
    const onOpenChange = vi.fn()
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={onOpenChange} />)
    const dialog = await screen.findByRole('dialog', { name: 'Ask Finance assistant' })
    expect(dialog.className).toContain('inset-0')
    expect(dialog.className).toContain('w-full')
    expect(dialog.className).toContain('h-dvh')
    expect(dialog.className).toContain('md:end-3')
    expect(dialog.className).toContain('md:w-[min(600px,calc(100vw-1.5rem))]')
    expect(dialog.className).toContain('md:rounded-[18px]')
    expect(dialog.className).toContain('motion-reduce:animate-none')
    expect(dialog.className).toContain('motion-reduce:transition-none')

    const input = await screen.findByRole('textbox', { name: messageLabel })
    input.focus()
    await waitFor(() => expect(input).toHaveFocus())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('lets a viewer send and stream in the panel without generating a title', async () => {
    workspaceState.canWrite = false
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: financeAgent.id }))
    api.messages.mockResolvedValue([])
    let finish: (() => void) | null = null
    api.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'conversation', conversation_id: 'conv-viewer' })
      onEvent({ kind: 'run', run_id: 'run-viewer' })
      onEvent({ kind: 'text_delta', text: 'A read-only answer.' })
      return new Promise<void>((resolve) => {
        finish = () => {
          onEvent({ kind: 'done', finish_reason: 'stop' })
          resolve()
        }
      })
    })
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    expect(await screen.findByTestId('ask-read-only')).toHaveTextContent('Read only')
    const input = await screen.findByRole('textbox', { name: messageLabel })
    await user.type(input, 'How much did I spend?{Enter}')
    expect(await screen.findByText(/A read-only answer\./)).toBeInTheDocument()
    expect(stored().conversationByAgent?.[financeAgent.id]).toBe('conv-viewer')

    await act(async () => {
      finish?.()
    })
    await waitFor(() => expect(screen.queryByTestId('work-live')).not.toBeInTheDocument())
    expect(api.generateTitle).not.toHaveBeenCalled()
    expect(api.proposalsMarkApplied).not.toHaveBeenCalled()
    expect(api.proposalsDismiss).not.toHaveBeenCalled()
  })

  it('hides the voice button from a viewer even when voice input is enabled', async () => {
    workspaceState.canWrite = false
    api.voiceStatus.mockResolvedValue({ enabled: true, connection_name: 'OpenAI', model: 'whisper-1' })
    renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    await screen.findByRole('textbox', { name: messageLabel })
    expect(screen.queryByRole('button', { name: t('agents.voice.start') })).not.toBeInTheDocument()
  })

  it('lets a viewer stop a run and keeps history, new and expand available', async () => {
    workspaceState.canWrite = false
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agentId: financeAgent.id }))
    let emit: (ev: AgentStreamEvent) => void = () => {}
    api.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      emit = onEvent
      return new Promise<void>(() => {})
    })
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    const input = await screen.findByRole('textbox', { name: messageLabel })
    await user.type(input, 'Stop this answer{Enter}')

    for (const label of [historyLabel, newThreadLabel, expandLabel]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    const stop = await screen.findByRole('button', { name: stopLabel })
    expect(stop).toBeDisabled()
    act(() => emit({ kind: 'run', run_id: 'run-viewer' }))
    await waitFor(() => expect(stop).toBeEnabled())
    await user.click(stop)
    expect(api.cancelRun).toHaveBeenCalledWith('run-viewer')
  })

  it('keeps a conversation with an archived agent on that agent and sends with it', async () => {
    const archived = {
      ...financeAgent,
      id: 'agent-archived',
      name: 'Old assistant',
      is_archived: true,
      is_default: false,
    }
    api.list.mockImplementation((includeArchived?: boolean) =>
      Promise.resolve(includeArchived ? [financeAgent, archived] : [financeAgent]),
    )
    api.conversations.mockResolvedValue([
      {
        id: 'conv-old',
        agent_id: archived.id,
        channel: 'web',
        title: 'Old thread',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ])
    api.messages.mockResolvedValue([])
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ agentId: archived.id, conversationByAgent: { [archived.id]: 'conv-old' } }),
    )
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    expect(api.list).toHaveBeenCalledWith(true)
    const input = await screen.findByRole('textbox', { name: 'Message Old assistant' })
    await waitFor(() => expect(input).toBeEnabled())
    await user.type(input, 'Follow up{Enter}')
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled())
    expect(api.streamChat).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: archived.id, conversationId: 'conv-old' }),
    )
  })

  it('shows the managed assistant knowledge view from the Ask panel header', async () => {
    flags.managedInstance = true
    const managed = { ...financeAgent, id: 'agent-managed', name: 'Assistant', is_managed: true, is_default: false }
    api.getDefault.mockResolvedValue(managed)
    const { user } = renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)

    await user.click(await screen.findByRole('button', { name: 'Knowledge base' }))
    expect(await screen.findByTestId('ask-knowledge')).toBeInTheDocument()
    expect(api.knowledgeList).toHaveBeenCalledWith(managed.id)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('forces the thread to the bottom when sending after the person scrolled up', async () => {
    let finish: (() => void) | null = null
    api.streamChat.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    renderWithProviders(<GlobalChatPanel open onOpenChange={() => {}} />)
    const input = await screen.findByRole('textbox', { name: messageLabel })
    const scroller = document.querySelector<HTMLElement>('.assistant-scroll')!
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1200 })
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 300 })
    scroller.scrollTop = 0
    fireEvent.scroll(scroller)

    fireEvent.change(input, { target: { value: 'Summarize my month' } })
    const send = screen.getByRole('button', { name: sendLabel })
    fireEvent.click(send)
    fireEvent.click(send)

    await waitFor(() => expect(scroller.scrollTop).toBe(1200))
    expect(api.streamChat).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish?.()
    })
  })

  it('closes from the close button and skips the slide animation when instant', async () => {
    const onOpenChange = vi.fn()
    const normal = renderWithProviders(<GlobalChatPanel open onOpenChange={onOpenChange} />)
    const normalDialog = await screen.findByRole('dialog')
    expect(normalDialog.className).toContain('slide-in-from-right')
    normal.unmount()

    const second = renderWithProviders(<GlobalChatPanel open instant onOpenChange={onOpenChange} />)
    const instantDialog = await screen.findByRole('dialog')
    expect(instantDialog.className).not.toContain('slide-in-from-right')
    expect(instantDialog.className).not.toContain('animate-in')

    await second.user.click(screen.getByRole('button', { name: closeLabel }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
