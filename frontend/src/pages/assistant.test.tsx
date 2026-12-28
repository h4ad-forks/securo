import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentStreamEvent } from '@/lib/agents-stream'
import type { Agent, AgentConversation, AgentMessage } from '@/lib/api'
import { emptyThreadLifecycle } from '@/components/assistant/thread-lifecycle'
import { renderWithProviders } from '@/test/utils'
import AssistantPage from './assistant'
import AssistantKnowledgePage from './assistant-knowledge'

const api = vi.hoisted(() => ({
  agents: {
    list: vi.fn(),
    getDefault: vi.fn(),
    get: vi.fn(),
    connections: { list: vi.fn() },
    conversations: {
      list: vi.fn(),
      get: vi.fn(),
      messages: vi.fn(),
      markRead: vi.fn(),
      rename: vi.fn(),
      organize: vi.fn(),
      remove: vi.fn(),
      generateTitle: vi.fn(),
      unread: vi.fn(),
    },
    proposals: { list: vi.fn(), pending: vi.fn(), dismiss: vi.fn(), markApplied: vi.fn() },
    runs: { active: vi.fn(), cancel: vi.fn(), mine: vi.fn() },
    messages: { setFeedback: vi.fn() },
    voiceInput: { status: vi.fn() },
    transcribe: vi.fn(),
    knowledge: { list: vi.fn() },
    memory: { list: vi.fn(), add: vi.fn(), edit: vi.fn(), remove: vi.fn() },
    tools: vi.fn(),
    routines: { list: vi.fn() },
  },
  quotas: { mine: vi.fn() },
}))
const stream = vi.hoisted(() => ({ streamChat: vi.fn(), streamRegenerate: vi.fn(), followRun: vi.fn() }))
const flags = vi.hoisted(() => ({
  current: { isLoading: false, agentsEnabled: true, managedInstance: false },
}))
const workspaceState = vi.hoisted(() => ({
  current: {
    id: 'ws-1',
    name: 'Personal',
    default_currency: 'BRL',
    kind: 'personal',
    role: 'owner',
  },
  canWrite: true,
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const authState = vi.hoisted(() => ({
  user: null as { is_superuser: boolean } | null,
}))

vi.mock('@/lib/api', () => ({
  agents: api.agents,
  quotas: api.quotas,
}))
vi.mock('@/lib/agents-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agents-stream')>()
  return { ...actual, streamChat: stream.streamChat, streamRegenerate: stream.streamRegenerate, followRun: stream.followRun }
})
vi.mock('@/contexts/auth-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/contexts/auth-context')>()
  return { ...actual, useAuth: () => ({ user: authState.user }) }
})
vi.mock('@/contexts/workspace-context', () => ({
  useWorkspace: () => ({
    current: workspaceState.current,
    workspaces: [workspaceState.current],
    switchWorkspace: vi.fn(),
    refresh: vi.fn(),
    hasModule: () => true,
    canWrite: workspaceState.canWrite,
    isLoading: false,
    loadFailed: false,
    role: 'owner',
    canManage: true,
    enabledModules: [],
  }),
}))
vi.mock('@/hooks/use-feature-flags', () => ({
  useFeatureFlags: () => flags.current,
}))
vi.mock('@/hooks/use-app-theme', () => ({ useAppTheme: () => ({}) }))
vi.mock('@/hooks/use-display-locale', () => ({
  useDisplayLocale: () => 'en-GB',
  useDateLocale: () => 'en-GB',
}))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/components/agents/proposal-card', () => ({
  ProposalCard: ({
    toolCallId,
    data,
    conversationId,
    onResolved,
    onAskAgain,
    readOnly,
  }: {
    toolCallId: string
    data: { kind?: string }
    conversationId?: string
    onResolved?: (status: 'applied' | 'dismissed', ref?: string) => void
    onAskAgain?: (prompt: string) => void
    readOnly?: boolean
  }) => (
    <div
      data-testid="proposal-card"
      data-tool-call-id={toolCallId}
      data-conversation={conversationId ?? ''}
      data-kind={data.kind ?? ''}
      data-read-only={String(readOnly)}
    >
      <button type="button" onClick={() => onResolved?.('applied')}>
        stub-resolved
      </button>
      <button type="button" onClick={() => onAskAgain?.('Ask for a different amount')}>
        stub-ask-again
      </button>
    </div>
  ),
}))

const finance: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: null,
  system_prompt: '',
  icon: 'sparkles',
  color: '#6366F1',
  connection_id: 'conn-openai',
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
  knowledge_count: 2,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}
const budget: Agent = { ...finance, id: 'agent-budget', name: 'Budget watcher', is_default: false, color: '#0EA5E9', model: 'gpt-4.1' }

const now = new Date()
const isoAgo = (ms: number) => new Date(now.getTime() - ms).toISOString()

const conversation = (over: Partial<AgentConversation> = {}): AgentConversation => ({
  ...emptyThreadLifecycle,
  id: 'conv-1',
  agent_id: finance.id,
  channel: 'web',
  title: 'Dining out in November',
  created_at: isoAgo(7_200_000),
  updated_at: isoAgo(60_000),
  ...over,
})

let seq = 0
function message(over: Partial<AgentMessage> & { role: AgentMessage['role']; created_at: string }): AgentMessage {
  seq += 1
  return {
    id: `msg-${seq}`,
    ordinal: seq,
    content: null,
    tool_calls: null,
    tool_result: null,
    citations: null,
    attachments: null,
    input_tokens: null,
    output_tokens: null,
    ...over,
  }
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname + location.search}</div>
}

function renderAssistant(route = '/assistant') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/" element={<h1>Home</h1>} />
        <Route path="/agents" element={<h1>Agents directory</h1>} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/assistant/new" element={<AssistantPage />} />
        <Route path="/assistant/knowledge" element={<AssistantKnowledgePage />} />
        <Route path="/transactions" element={<h1>Transactions page</h1>} />
      </Routes>
      <LocationProbe />
    </>,
    { route },
  )
}

function simpleHistory(): AgentMessage[] {
  seq = 0
  const t0 = isoAgo(120_000)
  const later = new Date(new Date(t0).getTime() + 12_000).toISOString()
  return [
    message({ role: 'user', content: 'How much did I spend on dining out?', created_at: t0 }),
    message({
      role: 'assistant',
      content: 'You spent **R$ 842,30** on dining out.',
      created_at: later,
    }),
  ]
}

function proposalMessages(): AgentMessage[] {
  seq = 0
  const t0 = isoAgo(60_000)
  return [
    message({ role: 'user', content: 'Set a monthly budget of R$ 900 for dining out.', created_at: t0 }),
    message({
      role: 'assistant',
      content: 'Here is the budget I would create for you:',
      created_at: t0,
      tool_calls: [{ id: 'call-budget', name: 'securo__propose_create_budget', arguments: {} }],
    }),
    message({
      role: 'tool',
      created_at: t0,
      tool_result: {
        tool_call_id: 'call-budget',
        name: 'securo__propose_create_budget',
        ok: true,
        data: {
          kind: 'create_budget',
          proposed: { category_name: 'Dining', amount: 900, currency: 'BRL', month: '2026-12-01' },
        },
      },
    }),
  ]
}

beforeEach(() => {
  vi.clearAllMocks()
  seq = 0
  flags.current = { isLoading: false, agentsEnabled: true, managedInstance: false }
  authState.user = null
  workspaceState.canWrite = true
  api.agents.list.mockResolvedValue([finance, budget])
  api.agents.getDefault.mockRejectedValue(Object.assign(new Error('not found'), { response: { status: 404 } }))
  api.agents.connections.list.mockResolvedValue([
    { id: 'conn-openai', name: 'OpenAI', kind: 'openai', base_url: null, default_model: 'gpt-4.1-mini', extra: {}, is_default: true, has_api_key: true, last_test_ok: true, last_test_detail: null, last_tested_at: null, created_at: '', updated_at: '' },
  ])
  api.agents.conversations.list.mockResolvedValue([])
  api.agents.conversations.get.mockRejectedValue(Object.assign(new Error('not found'), { response: { status: 404 } }))
  api.agents.conversations.messages.mockResolvedValue([])
  api.agents.conversations.markRead.mockResolvedValue(undefined)
  api.agents.conversations.rename.mockResolvedValue(conversation({ title: 'Renamed' }))
  api.agents.conversations.remove.mockResolvedValue(undefined)
  api.agents.conversations.generateTitle.mockResolvedValue(conversation({ title: 'Generated title' }))
  api.agents.conversations.unread.mockResolvedValue({ count: 0, items: [] })
  api.agents.proposals.list.mockResolvedValue([])
  api.agents.proposals.pending.mockResolvedValue([])
  api.agents.runs.active.mockResolvedValue({ run_id: null, status: null })
  api.agents.runs.mine.mockResolvedValue([])
  api.agents.runs.cancel.mockResolvedValue(undefined)
  api.agents.messages.setFeedback.mockImplementation(
    (_conversationId: string, messageId: string, rating: 'up' | 'down' | null) =>
      Promise.resolve({ id: messageId, feedback: rating }),
  )
  api.agents.voiceInput.status.mockResolvedValue({ enabled: false, connection_name: null, model: null })
  api.agents.knowledge.list.mockResolvedValue({ items: [], total: 0 })
  api.agents.memory.list.mockResolvedValue({
    enabled: true,
    general: [],
    mine: [],
    can_edit_general: true,
    mine_used: 0,
    general_used: 0,
    max_entries: 100,
    max_chars: 10000,
  })
  api.agents.tools.mockResolvedValue({ servers: [{ name: 'securo' }], tools: [] })
  api.agents.routines.list.mockResolvedValue([])
  api.quotas.mine.mockResolvedValue({
    enforced: false,
    info_url: null,
    above: false,
    effective_at: null,
    in_effect: false,
    sync_paused: false,
    counters: [],
  })
  stream.streamChat.mockResolvedValue(undefined)
  stream.streamRegenerate.mockResolvedValue(undefined)
  stream.followRun.mockResolvedValue(undefined)
})

describe('Assistant workspace page', () => {
  it('starts a new thread from the draft hero and updates the URL when a conversation is created', async () => {
    let finish: (() => void) | null = null
    let persistedReady = false
    api.agents.conversations.get.mockImplementation((id: string) =>
      id === 'conv-live'
        ? Promise.resolve(conversation({ id: 'conv-live', title: 'Spending in December' }))
        : Promise.reject(Object.assign(new Error('not found'), { response: { status: 404 } })),
    )
    api.agents.conversations.messages.mockImplementation((id: string) =>
      Promise.resolve(id === 'conv-live' && persistedReady ? simpleHistory() : []),
    )
    stream.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'conversation', conversation_id: 'conv-live' })
      onEvent({ kind: 'run', run_id: 'run-live' })
      onEvent({ kind: 'tool_call', tool_name: 'securo__list_transactions', tool_args: {} })
      onEvent({ kind: 'text_delta', text: 'Looking at your spending.' })
      return new Promise<void>((resolve) => {
        finish = () => {
          onEvent({ kind: 'tool_result', tool_name: 'securo__list_transactions', tool_result: { ok: true, data: {} } })
          onEvent({ kind: 'done', finish_reason: 'stop' })
          persistedReady = true
          resolve()
        }
      })
    })
    const { user } = renderAssistant('/assistant')

    expect(await screen.findByRole('heading', { name: 'What should we look into?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose agent: Finance assistant' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Where did my money go this month?' }))
    const textarea = screen.getByRole('textbox', { name: 'Message Finance assistant' })
    expect(textarea).toHaveValue('Where did my money go this month?')
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Send message' }))

    // Optimistic bubble and the live work fold show at once.
    expect(await screen.findByText('Where did my money go this month?')).toBeInTheDocument()
    expect(await screen.findByTestId('work-live')).toHaveTextContent('Working for 0:')
    expect(screen.getByText('Looking through your transactions…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop the answer' })).toBeInTheDocument()
    // The URL moves to the created conversation, and its title shows.
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/assistant?thread=conv-live&agent=agent-finance'),
    )
    expect(await screen.findByTestId('thread-title')).toHaveTextContent('Spending in December')
    expect(stream.streamChat).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-finance',
        content: 'Where did my money go this month?',
        conversationId: null,
      }),
    )

    await act(async () => {
      finish?.()
    })
    expect(await screen.findByText('R$ 842,30')).toBeInTheDocument()
    expect(screen.queryByTestId('work-live')).not.toBeInTheDocument()
    await waitFor(() => expect(api.agents.conversations.generateTitle).toHaveBeenCalledWith('conv-live'))
  })

  it('fills and focuses the composer from a follow-up chip without sending', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation())
    const history = simpleHistory()
    history[1] = {
      ...history[1],
      content:
        'You spent **R$ 842,30** on dining out.\n\n```securo-followups\n{"items":["Break it down by month","Show the 14 transactions"]}\n```',
    }
    api.agents.conversations.messages.mockResolvedValue(history)
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    const chip = await screen.findByRole('button', { name: 'Break it down by month' })
    const input = screen.getByRole('textbox', { name: 'Message Finance assistant' })
    await user.type(input, 'existing text')
    await user.click(chip)
    expect(input).toHaveValue('Break it down by month')
    await waitFor(() => expect(input).toHaveFocus())
    expect(stream.streamChat).not.toHaveBeenCalled()
  })

  it('follows an active run, renders its live work and stops it', async () => {
    const activeRun = {
      run_id: 'run-active',
      conversation_id: 'conv-1',
      agent_id: finance.id,
      label: 'Dining out in November',
      activity: 'tool:securo__list_transactions',
      started_at: Math.floor(Date.now() / 1000) - 12,
    }
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue([
      message({ role: 'user', content: 'Where did my money go?', created_at: isoAgo(30_000) }),
    ])
    api.agents.runs.mine.mockResolvedValue([activeRun])
    api.agents.runs.active.mockResolvedValue({ run_id: 'run-active', status: 'running' })
    stream.followRun.mockImplementation(
      ({ onEvent, signal }: { onEvent: (ev: AgentStreamEvent) => void; signal?: AbortSignal }) =>
        new Promise<void>((_resolve, reject) => {
          onEvent({ kind: 'tool_call', tool_name: 'securo__list_transactions', tool_args: {} })
          signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          )
        }),
    )
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByText(/Working for 0:1[23]/)).toBeInTheDocument()
    expect(screen.getByTestId('thread-status-chip')).toHaveTextContent(/Working · 0:1[23]/)
    expect(
      within(screen.getByTestId('thread-timeline')).getByText('Looking through your transactions…'),
    ).toBeInTheDocument()
    const rail = screen.getByTestId('assistant-thread-rail')
    expect(within(rail).getByText('Working')).toBeInTheDocument()
    expect(within(rail).getByTestId('thread-row-conv-1')).toHaveTextContent(/0:1[23]/)
    const stop = await screen.findByRole('button', { name: 'Stop the answer' })
    await waitFor(() => expect(stop).toBeEnabled())
    fireEvent.click(stop)
    await waitFor(() => expect(api.agents.runs.cancel).toHaveBeenCalledWith('run-active'))
  })

  it('groups history into shelves and searches threads with a debounce', async () => {
    const today = conversation({ id: 'conv-today', title: 'Dining out in November', updated_at: isoAgo(60_000) })
    const yesterday = conversation({
      id: 'conv-yesterday',
      title: 'Subscriptions I forgot',
      updated_at: new Date(now.getTime() - 86_400_000 - 60_000).toISOString(),
    })
    const earlier = conversation({
      id: 'conv-earlier',
      title: 'Emergency fund progress',
      updated_at: isoAgo(400_000_000),
    })
    const found = conversation({ id: 'conv-found', title: 'Dining budget for December', updated_at: isoAgo(120_000) })
    api.agents.conversations.list.mockImplementation((_agentId?: string, _limit?: number, query?: string) =>
      Promise.resolve(query?.trim() ? [found] : [today, yesterday, earlier]),
    )
    api.agents.conversations.get.mockResolvedValue(today)
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    const { user } = renderAssistant('/assistant?thread=conv-today&agent=agent-finance')

    const rail = await screen.findByTestId('assistant-thread-rail')
    expect(await within(rail).findByText('Today')).toBeInTheDocument()
    expect(within(rail).getByText('Yesterday')).toBeInTheDocument()
    expect(within(rail).getByText('Earlier')).toBeInTheDocument()
    expect(within(rail).getByTestId('thread-row-conv-today')).toHaveAttribute('aria-current', 'page')
    expect(within(rail).queryByText('Emergency fund progress')).not.toBeInTheDocument()
    await user.click(within(rail).getByRole('button', { name: /Earlier/ }))
    expect(within(rail).getByText('Emergency fund progress')).toBeInTheDocument()

    await user.type(within(rail).getByRole('searchbox', { name: 'Search threads' }), 'dining')
    await waitFor(() =>
      expect(api.agents.conversations.list).toHaveBeenCalledWith(undefined, 50, 'dining'),
    )
    expect(await within(rail).findByText('Dining budget for December')).toBeInTheDocument()
  })

  it('shows Needs you for a pending proposal and stops waiting once applied', async () => {
    const diningBudget = conversation({ title: 'December dining budget', latest_pending_proposal_at: isoAgo(0) })
    api.agents.conversations.list.mockResolvedValue([diningBudget])
    api.agents.conversations.get.mockResolvedValue(diningBudget)
    api.agents.conversations.messages.mockResolvedValue(proposalMessages())
    api.agents.proposals.list.mockResolvedValue([])
    api.agents.proposals.pending.mockResolvedValue([
      { conversation_id: 'conv-1', tool_call_id: 'call-budget', agent_id: finance.id },
    ])
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByTestId('thread-status-chip')).toHaveTextContent('Needs you')
    const rail = screen.getByTestId('assistant-thread-rail')
    expect(await within(rail).findByTestId('thread-waiting')).toHaveTextContent('Needs you')
    const waiting = await screen.findByTestId('context-waiting')
    expect(waiting).toHaveTextContent('Create budget proposal')
    expect(waiting).toHaveTextContent(/Dining/)
    expect(screen.getByTestId('proposal-card')).toHaveAttribute('data-conversation', 'conv-1')
    expect(screen.getByTestId('proposal-card')).not.toHaveAttribute('data-inbox-only')

    api.agents.proposals.list.mockResolvedValue([
      {
        tool_call_id: 'call-budget',
        status: 'applied',
        created_ref: null,
        resolved_at: new Date().toISOString(),
        resolved_by: 'user-1',
      },
    ])
    api.agents.proposals.pending.mockResolvedValue([])
    const applied = { ...diningBudget, latest_pending_proposal_at: null }
    api.agents.conversations.list.mockResolvedValue([applied])
    api.agents.conversations.get.mockResolvedValue(applied)
    await user.click(screen.getByRole('button', { name: 'stub-resolved' }))

    await waitFor(() => expect(screen.getByTestId('thread-status-chip')).toHaveTextContent('Applied'))
    expect(screen.queryByTestId('context-waiting')).not.toBeInTheDocument()
    expect(screen.getByTestId('context-resolution')).toHaveTextContent('Change applied')
    expect(within(rail).queryByTestId('thread-waiting')).not.toBeInTheDocument()
  })

  it('shows Undone in the header and context when the last proposal was reversed', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation({ title: 'December dining budget' }))
    api.agents.conversations.messages.mockResolvedValue(proposalMessages())
    api.agents.proposals.list.mockResolvedValue([
      {
        tool_call_id: 'call-budget',
        status: 'undone',
        created_ref: null,
        resolved_at: new Date().toISOString(),
        resolved_by: 'user-1',
      },
    ])
    api.agents.proposals.pending.mockResolvedValue([])
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByTestId('thread-status-chip')).toHaveTextContent('Undone')
    const resolution = await screen.findByTestId('context-resolution')
    expect(resolution).toHaveTextContent('Undone')
    expect(screen.getByText('Changes reversed')).toBeInTheDocument()
    expect(screen.queryByTestId('context-waiting')).not.toBeInTheDocument()
  })

  it('copies a thread link that keeps the thread and agent', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    const copy = await screen.findByTestId('copy-thread-link')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fireEvent.click(copy)
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0][0]).toContain('/assistant?thread=conv-1&agent=agent-finance')
    expect(toast.success).toHaveBeenCalledWith('Thread link copied')
  })

  it('renames the thread from the header more menu', async () => {
    const dining = conversation()
    let title = dining.title ?? ''
    api.agents.conversations.get.mockImplementation(() => Promise.resolve({ ...dining, title }))
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.conversations.rename.mockImplementation((_id: string, next: string) => {
      title = next
      return Promise.resolve({ ...dining, title })
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    await user.click(await screen.findByTestId('thread-more'))
    await user.click(await screen.findByRole('menuitem', { name: 'Rename thread' }))
    const input = await screen.findByLabelText('Thread title')
    await user.clear(input)
    await user.type(input, 'Dining budget review')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.agents.conversations.rename).toHaveBeenCalledWith('conv-1', 'Dining budget review'),
    )
    expect(await screen.findByTestId('thread-title')).toHaveTextContent('Dining budget review')
  })

  it('archives a thread from its row, keeps the transcript read only, and unarchives it in place', async () => {
    let thread = conversation()
    api.agents.conversations.list.mockImplementation(
      (_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
        Promise.resolve(!!thread.archived_at === (archived === 'only') ? [thread] : []),
    )
    api.agents.conversations.get.mockImplementation(() => Promise.resolve(thread))
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.conversations.organize.mockImplementation((_id, { action }) => {
      thread = { ...thread, archived_at: action === 'archive' ? isoAgo(0) : null }
      return Promise.resolve(thread)
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')
    const row = await screen.findByTestId('thread-row-conv-1')
    await user.click(within(row.parentElement!).getByRole('button', { name: 'More thread actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    expect(await screen.findByText('This thread is archived. Unarchive it to continue the conversation.')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Message Finance assistant' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Archived \(1\)/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('thread-title')).toHaveTextContent(thread.title ?? '')

    await user.click(screen.getByRole('button', { name: 'Unarchive' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message Finance assistant' })).toBeEnabled())
    expect(api.agents.conversations.organize.mock.calls).toEqual([
      ['conv-1', { action: 'archive' }],
      ['conv-1', { action: 'unarchive' }],
    ])
  })

  it('opens the custom snooze dialog from the header, then moves the thread to Snoozed', async () => {
    let thread = conversation()
    api.agents.conversations.list.mockImplementation(
      (_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
        Promise.resolve(archived === 'only' ? [] : [thread]),
    )
    api.agents.conversations.get.mockImplementation(() => Promise.resolve(thread))
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.conversations.organize.mockImplementation((_id, { snoozed_until }) => {
      thread = { ...thread, snoozed_at: isoAgo(0), snoozed_until }
      return Promise.resolve(thread)
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    await user.click(await screen.findByTestId('thread-more'))
    const submenu = await screen.findByRole('menuitem', { name: 'Snooze' })
    submenu.focus()
    await user.keyboard('{ArrowRight}')
    await user.click(await screen.findByRole('menuitem', { name: 'Custom…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Custom snooze' })
    await user.click(within(dialog).getByRole('button', { name: 'Snooze' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom snooze' })).not.toBeInTheDocument())
    expect(api.agents.conversations.organize).toHaveBeenCalledWith('conv-1', {
      action: 'snooze',
      snoozed_until: expect.stringMatching(/Z$/),
    })
    expect(screen.getByTestId('thread-status-chip')).toHaveTextContent('Snoozed')
  })

  it('pins a thread into the Pinned shelf and unpins it again', async () => {
    let thread = conversation()
    api.agents.conversations.list.mockImplementation(
      (_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
        Promise.resolve(archived === 'only' ? [] : [thread]),
    )
    api.agents.conversations.get.mockImplementation(() => Promise.resolve(thread))
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.conversations.organize.mockImplementation((_id, { action }) => {
      thread = {
        ...thread,
        pinned_at: action === 'pin' ? isoAgo(0) : action === 'unpin' ? null : thread.pinned_at,
      }
      return Promise.resolve(thread)
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    await user.click(await screen.findByTestId('thread-more'))
    await user.click(await screen.findByRole('menuitem', { name: 'Pin' }))
    await waitFor(() =>
      expect(api.agents.conversations.organize).toHaveBeenCalledWith('conv-1', { action: 'pin' }),
    )
    const rail = screen.getByTestId('assistant-thread-rail')
    await waitFor(() =>
      expect(within(rail).getByTestId('thread-row-conv-1')).toHaveAttribute('data-testid', 'thread-row-conv-1'),
    )
    expect(await within(rail).findByTestId('thread-pinned')).toHaveTextContent('Pinned')

    await user.click(await screen.findByTestId('thread-more'))
    await user.click(await screen.findByRole('menuitem', { name: 'Unpin' }))
    await waitFor(() =>
      expect(api.agents.conversations.organize).toHaveBeenLastCalledWith('conv-1', { action: 'unpin' }),
    )
    await waitFor(() =>
      expect(within(rail).queryByTestId('thread-pinned')).not.toBeInTheDocument(),
    )
  })

  it('toggles auto-settle from the thread menu', async () => {
    let thread = conversation()
    api.agents.conversations.list.mockImplementation(
      (_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
        Promise.resolve(archived === 'only' ? [] : [thread]),
    )
    api.agents.conversations.get.mockImplementation(() => Promise.resolve(thread))
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.conversations.organize.mockImplementation((_id, payload) => {
      thread = {
        ...thread,
        auto_settle_disabled_at: payload.action === 'auto_settle' && payload.auto_settle === false
          ? isoAgo(0)
          : null,
      }
      return Promise.resolve(thread)
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    await user.click(await screen.findByTestId('thread-more'))
    await user.click(await screen.findByRole('menuitem', { name: 'Disable auto-settle' }))
    await waitFor(() =>
      expect(api.agents.conversations.organize).toHaveBeenCalledWith('conv-1', {
        action: 'auto_settle',
        auto_settle: false,
      }),
    )

    await user.click(await screen.findByTestId('thread-more'))
    await user.click(await screen.findByRole('menuitem', { name: 'Enable auto-settle' }))
    await waitFor(() =>
      expect(api.agents.conversations.organize).toHaveBeenLastCalledWith('conv-1', {
        action: 'auto_settle',
        auto_settle: true,
      }),
    )
  })

  it('shows unread markers and marks the thread unread from the menu', async () => {
    const thread = conversation()
    api.agents.conversations.list.mockImplementation(
      (_agentId?: string, _limit?: number, _query?: string, archived?: 'only') =>
        Promise.resolve(archived === 'only' ? [] : [thread]),
    )
    api.agents.conversations.get.mockResolvedValue(thread)
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.conversations.organize.mockResolvedValue(thread)
    api.agents.conversations.unread.mockResolvedValue({
      count: 1,
      items: [{
        conversation_id: 'conv-1',
        agent_id: finance.id,
        title: thread.title,
        answered_at: isoAgo(0),
      }],
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    const row = await screen.findByTestId('thread-row-conv-1')
    expect(await within(row).findByTestId('thread-unread')).toHaveTextContent('Unread')
    const unreadCalls = api.agents.conversations.unread.mock.calls.length
    await user.click(await screen.findByTestId('thread-more'))
    await user.click(await screen.findByRole('menuitem', { name: 'Mark unread' }))
    await waitFor(() =>
      expect(api.agents.conversations.organize).toHaveBeenCalledWith('conv-1', { action: 'mark_unread' }),
    )
    await waitFor(() =>
      expect(api.agents.conversations.unread.mock.calls.length).toBeGreaterThan(unreadCalls),
    )
  })

  it('toggles the mobile rail and the context panel from the header', async () => {
    renderAssistant('/assistant')
    const openThreads = await screen.findByTestId('open-threads')
    const rail = screen.getByTestId('assistant-thread-rail')
    expect(openThreads).toHaveAttribute('aria-expanded', 'false')
    expect(rail).not.toHaveAttribute('data-open')
    fireEvent.click(openThreads)
    expect(openThreads).toHaveAttribute('aria-expanded', 'true')
    expect(rail).toHaveAttribute('data-open', 'true')

    const contextToggle = screen.getByTestId('toggle-context')
    expect(contextToggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(contextToggle)
    expect(contextToggle).toHaveAttribute('aria-pressed', 'true')
  })

  it('preselects an agent from ?agent= and switches agents from the draft picker', async () => {
    const { user } = renderAssistant('/assistant/new?agent=agent-budget')
    expect(await screen.findByRole('button', { name: 'Choose agent: Budget watcher' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'What should we look into?' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Choose agent: Budget watcher' }))
    await user.click(await screen.findByRole('menuitem', { name: /Finance assistant/ }))
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/assistant/new?agent=agent-finance'),
    )
    expect(await screen.findByRole('button', { name: 'Choose agent: Finance assistant' })).toBeInTheDocument()
    expect(screen.getByTestId('assistant-context-card')).toHaveTextContent('Finance assistant')
  })

  it('shows a quiet empty state when there are no agents', async () => {
    api.agents.list.mockResolvedValue([])
    renderAssistant('/assistant')
    expect(await screen.findByTestId('no-agents-state')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Agents' })).toHaveAttribute('href', '/agents')
  })

  it('renders the quiet off page instead of the workspace when the server has the assistant off', async () => {
    flags.current = { isLoading: false, agentsEnabled: false, managedInstance: false }
    renderAssistant('/assistant')

    expect(await screen.findByRole('heading', { name: 'Assistant is off' })).toBeInTheDocument()
    expect(
      screen.getByText(/An administrator turned the assistant off for this server/),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Securo' })).toHaveAttribute('href', '/')
    expect(screen.getByTestId('location')).toHaveTextContent('/assistant')
    expect(screen.queryByRole('heading', { name: 'What should we look into?' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('assistant-off-admin')).not.toBeInTheDocument()
    expect(screen.queryByText('AGENTS_ENABLED=true')).not.toBeInTheDocument()
    expect(api.agents.list).not.toHaveBeenCalled()
    expect(api.agents.conversations.list).not.toHaveBeenCalled()
  })

  it('renders the off page for a thread URL without fetching agent data', async () => {
    flags.current = { isLoading: false, agentsEnabled: false, managedInstance: false }
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByRole('heading', { name: 'Assistant is off' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/assistant?thread=conv-1&agent=agent-finance')
    expect(api.agents.list).not.toHaveBeenCalled()
    expect(api.agents.conversations.get).not.toHaveBeenCalled()
    expect(api.agents.conversations.messages).not.toHaveBeenCalled()
  })

  it('shows the server setting to admins only on the off page', async () => {
    flags.current = { isLoading: false, agentsEnabled: false, managedInstance: false }
    authState.user = { is_superuser: true }
    renderAssistant('/assistant')

    expect(await screen.findByTestId('assistant-off-admin')).toBeInTheDocument()
    expect(screen.getByText('AGENTS_ENABLED=true')).toBeInTheDocument()
    expect(
      screen.getByText(/Turn the assistant on with this setting in the server environment/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open admin settings' })).not.toBeInTheDocument()

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('AGENTS_ENABLED=true'))
    expect(toast.success).toHaveBeenCalledWith('Setting copied')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('shows the loading spinner while the assistant flag is still loading', () => {
    flags.current = { isLoading: true, agentsEnabled: false, managedInstance: false }
    const { container } = renderAssistant('/assistant')

    expect(container.querySelector('.animate-spin')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Assistant is off' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'What should we look into?' })).not.toBeInTheDocument()
    expect(api.agents.list).not.toHaveBeenCalled()
  })

  it('renders the workspace when the server has the assistant on', async () => {
    renderAssistant('/assistant')

    expect(await screen.findByRole('heading', { name: 'What should we look into?' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Assistant is off' })).not.toBeInTheDocument()
  })

  it('attaches a file and sends it encoded with the message', async () => {
    renderAssistant('/assistant')
    await screen.findByRole('heading', { name: 'What should we look into?' })
    const fileInput = screen.getByTestId('assistant-attachment-input')
    fireEvent.change(fileInput, {
      target: { files: [new File(['receipt bytes'], 'receipt.pdf', { type: 'application/pdf' })] },
    })
    expect(await screen.findByText('receipt.pdf')).toBeInTheDocument()
    const textarea = screen.getByRole('textbox', { name: 'Message Finance assistant' })
    fireEvent.change(textarea, { target: { value: 'Check this receipt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(stream.streamChat).toHaveBeenCalled())
    const options = stream.streamChat.mock.calls[0][0]
    expect(options.content).toBe('Check this receipt')
    expect(options.attachments).toEqual([
      expect.objectContaining({ name: 'receipt.pdf', media_type: 'application/pdf' }),
    ])
  })

  it('shows a quota refusal in the composer error surface', async () => {
    stream.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({
        kind: 'error',
        error_code: 'quota_exceeded',
        error_message: 'quota',
        quota: { counter: 'max_assistant_messages_per_month', current: 50, maximum: 50 },
      })
      onEvent({ kind: 'done', finish_reason: 'error' })
      return Promise.resolve()
    })
    renderAssistant('/assistant')
    await screen.findByRole('heading', { name: 'What should we look into?' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Finance assistant' }), {
      target: { value: 'Hello' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/limit of 50 assistant messages/)
  })

  it('shows a server error and a dropped connection as errors, without crashing', async () => {
    stream.streamChat.mockImplementationOnce(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'error', error_code: 'tool_limit', error_message: 'Agent reached its tool-call limit.' })
      onEvent({ kind: 'done', finish_reason: 'error' })
      return Promise.resolve()
    })
    const { unmount } = renderAssistant('/assistant')
    await screen.findByRole('heading', { name: 'What should we look into?' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Finance assistant' }), {
      target: { value: 'Hello' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The assistant stopped after too many steps. Try asking in smaller parts.',
    )
    unmount()

    stream.streamChat.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderAssistant('/assistant')
    await screen.findByRole('heading', { name: 'What should we look into?' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Finance assistant' }), {
      target: { value: 'Hello again' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch')
  })

  it('reports a dropped run stream as a lost connection after reconnecting', async () => {
    stream.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'run', run_id: 'run-drop' })
      onEvent({ kind: 'text_delta', text: 'Partial answer' })
      return Promise.resolve()
    })
    stream.followRun.mockRejectedValue(new TypeError('Failed to fetch'))
    renderAssistant('/assistant')
    const textarea = await screen.findByRole('textbox', { name: 'Message Finance assistant' })
    vi.useFakeTimers()
    try {
      fireEvent.change(textarea, { target: { value: 'Tell me about my month' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000)
      })
      expect(screen.getByRole('alert')).toHaveTextContent('Lost the connection to the answer.')
    } finally {
      vi.useRealTimers()
    }
  })

  it('records a stopped answer as stopped, not as an error', async () => {
    stream.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'run', run_id: 'run-stop' })
      onEvent({ kind: 'tool_call', tool_name: 'securo__list_transactions', tool_args: {} })
      onEvent({ kind: 'error', error_code: 'cancelled', error_message: 'Stopped.' })
      onEvent({ kind: 'done', finish_reason: 'cancelled' })
      return Promise.resolve()
    })
    renderAssistant('/assistant')
    await screen.findByRole('heading', { name: 'What should we look into?' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Finance assistant' }), {
      target: { value: 'Where did my money go?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByTestId('stopped-turn')).toHaveTextContent(/Stopped after 0:0/)
    expect(screen.getByTestId('stopped-turn')).toHaveTextContent('Stopped before the summary was ready')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByTestId('thread-status-chip')).toHaveTextContent('Stopped')
  })

  it('lets a viewer chat with a quiet read-only notice and skips title generation', async () => {
    workspaceState.canWrite = false
    let finish: (() => void) | null = null
    api.agents.conversations.get.mockImplementation((id: string) =>
      id === 'conv-viewer'
        ? Promise.resolve(conversation({ id: 'conv-viewer', title: null }))
        : Promise.reject(Object.assign(new Error('not found'), { response: { status: 404 } })),
    )
    api.agents.conversations.messages.mockResolvedValue([])
    stream.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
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
    const { user } = renderAssistant('/assistant')

    expect(await screen.findByRole('heading', { name: 'What should we look into?' })).toBeInTheDocument()
    expect(screen.getByTestId('read-only-chip')).toHaveTextContent('Read only')
    expect(screen.queryByTestId('read-only-state')).not.toBeInTheDocument()
    const textarea = screen.getByRole('textbox', { name: 'Message Finance assistant' })
    await user.type(textarea, 'How much did I spend?')
    await user.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByText(/A read-only answer\./)).toBeInTheDocument()
    await act(async () => {
      finish?.()
    })
    await waitFor(() => expect(screen.queryByTestId('work-live')).not.toBeInTheDocument())
    expect(screen.getByTestId('thread-title')).toHaveTextContent('New thread')
    expect(api.agents.conversations.generateTitle).not.toHaveBeenCalled()
    expect(stream.streamChat).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: 'agent-finance', content: 'How much did I spend?' }),
    )
  })

  it('lets a viewer stop a run', async () => {
    workspaceState.canWrite = false
    let emit: (ev: AgentStreamEvent) => void = () => {}
    stream.streamChat.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      emit = onEvent
      return new Promise<void>(() => {})
    })
    const { user } = renderAssistant('/assistant')
    await screen.findByRole('heading', { name: 'What should we look into?' })
    const textarea = screen.getByRole('textbox', { name: 'Message Finance assistant' })
    fireEvent.change(textarea, { target: { value: 'Stop this answer' } })
    await user.click(screen.getByRole('button', { name: 'Send message' }))

    const stop = await screen.findByRole('button', { name: 'Stop the answer' })
    expect(stop).toBeDisabled()
    act(() => emit({ kind: 'run', run_id: 'run-viewer' }))
    await waitFor(() => expect(stop).toBeEnabled())
    await user.click(stop)
    await waitFor(() => expect(api.agents.runs.cancel).toHaveBeenCalledWith('run-viewer'))
  })

  it('shows a viewer the historical proposal read-only and hides thread write actions', async () => {
    workspaceState.canWrite = false
    const dining = conversation()
    api.agents.conversations.list.mockResolvedValue([dining])
    api.agents.conversations.get.mockResolvedValue(dining)
    api.agents.conversations.messages.mockResolvedValue(proposalMessages())
    api.agents.proposals.pending.mockResolvedValue([
      { conversation_id: 'conv-1', tool_call_id: 'call-budget', agent_id: finance.id },
    ])
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByTestId('proposal-card')).toHaveAttribute('data-read-only', 'true')
    expect(screen.getByTestId('read-only-chip')).toHaveTextContent('Read only')
    expect(screen.getByTestId('context-read-only')).toHaveTextContent(/Read only/)
    expect(screen.queryByTestId('read-only-state')).not.toBeInTheDocument()

    await user.click(await screen.findByTestId('thread-more'))
    expect(await screen.findByRole('menuitem', { name: 'Agent settings' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Rename thread' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Delete thread' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Pin|Snooze|Mark unread|auto-settle/i })).not.toBeInTheDocument()
  })

  it('rates an answer with thumbs up, switches to down and clears the same thumb', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation())
    const history = simpleHistory()
    const answer = history[1]
    api.agents.conversations.messages.mockResolvedValue(history)
    api.agents.messages.setFeedback.mockImplementation(
      (_conversationId: string, messageId: string, rating: 'up' | 'down' | null) =>
        Promise.resolve({ ...answer, id: messageId, feedback: rating }),
    )
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    const up = await screen.findByRole('button', { name: 'Helpful' })
    const down = screen.getByRole('button', { name: 'Not helpful' })
    expect(up).toHaveAttribute('aria-pressed', 'false')
    await user.click(up)
    await waitFor(() =>
      expect(api.agents.messages.setFeedback).toHaveBeenCalledWith('conv-1', answer.id, 'up'),
    )
    await waitFor(() => expect(up).toHaveAttribute('aria-pressed', 'true'))
    await user.click(up)
    await waitFor(() =>
      expect(api.agents.messages.setFeedback).toHaveBeenLastCalledWith('conv-1', answer.id, null),
    )
    await waitFor(() => expect(up).toHaveAttribute('aria-pressed', 'false'))
    await user.click(down)
    await waitFor(() =>
      expect(api.agents.messages.setFeedback).toHaveBeenLastCalledWith('conv-1', answer.id, 'down'),
    )
    await waitFor(() => expect(down).toHaveAttribute('aria-pressed', 'true'))
  })

  it('reverts an optimistic rating and shows a toast when saving fails', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    api.agents.messages.setFeedback.mockRejectedValueOnce(new Error('Failed to fetch'))
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    const up = await screen.findByRole('button', { name: 'Helpful' })
    await user.click(up)
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(up).toHaveAttribute('aria-pressed', 'false')
  })

  it('regenerates the latest answer in place without duplicating the question', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation())
    const history = simpleHistory()
    const fresh = [
      history[0],
      { ...history[1], id: 'msg-fresh', content: 'A fresh **R$ 900,00** answer.' },
    ]
    let persisted = history
    api.agents.conversations.messages.mockImplementation(async () => persisted)
    let finish: (() => void) | null = null
    stream.streamRegenerate.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({ kind: 'conversation', conversation_id: 'conv-1' })
      onEvent({ kind: 'run', run_id: 'run-regen' })
      onEvent({ kind: 'text_delta', text: 'Fresh draft' })
      return new Promise<void>((resolve) => {
        finish = () => {
          persisted = fresh
          onEvent({ kind: 'done', finish_reason: 'stop' })
          resolve()
        }
      })
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    await user.click(await screen.findByRole('button', { name: 'Regenerate answer' }))
    await waitFor(() => expect(stream.streamRegenerate).toHaveBeenCalledTimes(1))
    expect(stream.streamRegenerate.mock.calls[0][0]).toMatchObject({ conversationId: 'conv-1' })
    expect(stream.streamRegenerate.mock.calls[0][0].onEvent).toEqual(expect.any(Function))
    expect(stream.streamChat).not.toHaveBeenCalled()
    expect(await screen.findByText(/Fresh draft/)).toBeInTheDocument()
    expect(screen.getAllByTestId('user-turn')).toHaveLength(1)

    await act(async () => {
      finish?.()
    })
    await waitFor(() => expect(screen.queryByTestId('work-live')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('R$ 900,00')).toBeInTheDocument())
    expect(screen.getAllByTestId('user-turn')).toHaveLength(1)
    expect(api.agents.conversations.generateTitle).not.toHaveBeenCalled()
  })

  it('shows a quota refusal from Regenerate in the composer error surface', async () => {
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    stream.streamRegenerate.mockImplementation(({ onEvent }: { onEvent: (ev: AgentStreamEvent) => void }) => {
      onEvent({
        kind: 'error',
        error_code: 'quota_exceeded',
        error_message: 'quota',
        quota: { counter: 'max_assistant_messages_per_month', current: 50, maximum: 50 },
      })
      onEvent({ kind: 'done', finish_reason: 'error' })
      return Promise.resolve()
    })
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    await user.click(await screen.findByRole('button', { name: 'Regenerate answer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/limit of 50 assistant messages/)
  })

  it('lets a viewer rate and regenerate an answer', async () => {
    workspaceState.canWrite = false
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    const { user } = renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByRole('button', { name: 'Helpful' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Regenerate answer' }))
    await waitFor(() =>
      expect(stream.streamRegenerate).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'conv-1' })),
    )
    expect(api.agents.conversations.generateTitle).not.toHaveBeenCalled()
  })

  it('shows the persisted page context label in the context card', async () => {
    api.agents.conversations.get.mockResolvedValue(
      conversation({ page_context_label: 'Transactions · Dec 2026' }),
    )
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByTestId('context-page-context')).toHaveTextContent(
      'Transactions · Dec 2026',
    )
  })

  it('uses the persisted turn duration for the header and context last answer', async () => {
    const t0 = isoAgo(120_000)
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue([
      message({
        role: 'user',
        content: 'How much did I spend on dining out?',
        created_at: t0,
        turn_duration_ms: 45_000,
      }),
      message({ role: 'assistant', content: 'You spent **R$ 842,30**.', created_at: t0 }),
    ])
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByTestId('thread-status-chip')).toHaveTextContent('Answered in 45s')
    const card = screen.getByTestId('assistant-context-card')
    expect(within(card).getByText('45s')).toBeInTheDocument()
  })

  it('keeps a conversation with an archived agent on that agent and sends with it', async () => {
    const archived = {
      ...finance,
      id: 'agent-archived',
      name: 'Old assistant',
      is_archived: true,
      is_default: false,
    }
    api.agents.list.mockImplementation((includeArchived?: boolean) =>
      Promise.resolve(includeArchived ? [budget, archived] : [budget]),
    )
    const conv = conversation({ id: 'conv-old', agent_id: archived.id, title: 'Old thread' })
    api.agents.conversations.list.mockResolvedValue([conv])
    api.agents.conversations.get.mockResolvedValue(conv)
    api.agents.conversations.messages.mockResolvedValue(simpleHistory())
    const { user } = renderAssistant(`/assistant?thread=conv-old&agent=${archived.id}`)

    expect(api.agents.list).toHaveBeenCalledWith(true)
    const input = await screen.findByRole('textbox', { name: 'Message Old assistant' })
    await user.type(input, 'Follow up{Enter}')
    await waitFor(() => expect(stream.streamChat).toHaveBeenCalled())
    expect(stream.streamChat).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: archived.id, conversationId: 'conv-old' }),
    )
  })

  it('renders the managed knowledge page with the agent knowledge and memory', async () => {
    flags.current = { isLoading: false, agentsEnabled: true, managedInstance: true }
    api.agents.getDefault.mockResolvedValue(finance)
    renderAssistant('/assistant/knowledge')

    expect(await screen.findByRole('heading', { level: 1, name: 'Knowledge base' })).toBeInTheDocument()
    expect(await screen.findByTestId('memory')).toBeInTheDocument()
    expect(api.agents.knowledge.list).toHaveBeenCalledWith(finance.id)
    expect(api.agents.memory.list).toHaveBeenCalledWith(finance.id)
  })

  it('shows a reopened stopped thread as stopped in the header, context and timeline', async () => {
    const t0 = isoAgo(120_000)
    api.agents.conversations.get.mockResolvedValue(conversation())
    api.agents.conversations.messages.mockResolvedValue([
      message({
        role: 'user',
        content: 'Where did my money go?',
        created_at: t0,
        turn_duration_ms: 12_000,
        turn_stopped: true,
      }),
      message({ role: 'assistant', content: 'Partial answer.', created_at: t0 }),
    ])
    renderAssistant('/assistant?thread=conv-1&agent=agent-finance')

    expect(await screen.findByTestId('thread-status-chip')).toHaveTextContent('Stopped')
    const card = screen.getByTestId('assistant-context-card')
    expect(card).toHaveTextContent('Stopped')
    expect(within(card).getByTestId('context-work-stopped')).toBeInTheDocument()
    expect(screen.getByText('Stopped after 0:12')).toBeInTheDocument()
    expect(screen.getByText('Partial answer.')).toBeInTheDocument()
  })
})
