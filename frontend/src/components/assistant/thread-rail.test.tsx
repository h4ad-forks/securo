import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, AgentConversation, AgentRunNow } from '@/lib/api'
import { renderWithProviders } from '@/test/utils'
import { emptyThreadLifecycle } from '@/components/assistant/thread-lifecycle'
import { ThreadRail } from './thread-rail'

const now = new Date()
const iso = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString()

const finance: Agent = {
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
  created_at: iso(86_400_000 * 30),
  updated_at: iso(86_400_000),
}
const budget: Agent = { ...finance, id: 'agent-budget', name: 'Budget watcher', color: '#0EA5E9', is_default: false, model: 'gpt-4.1' }

const conversations: AgentConversation[] = [
  { ...emptyThreadLifecycle, id: 'c-today', agent_id: finance.id, channel: 'web', title: 'Dining out in November', created_at: iso(3_600_000), updated_at: iso(60_000) },
  { ...emptyThreadLifecycle, id: 'c-untitled', agent_id: budget.id, channel: 'web', title: null, created_at: iso(1_800_000), updated_at: iso(120_000) },
  { ...emptyThreadLifecycle, id: 'c-yesterday', agent_id: finance.id, channel: 'web', title: 'Subscriptions', created_at: iso(90_000_000), updated_at: iso(86_400_000 + 60_000) },
  { ...emptyThreadLifecycle, id: 'c-earlier', agent_id: budget.id, channel: 'web', title: 'Emergency fund', created_at: iso(500_000_000), updated_at: iso(400_000_000) },
]

const runningNow = (): AgentRunNow => ({
  run_id: 'run-1',
  conversation_id: 'c-running',
  agent_id: finance.id,
  label: 'Where did my money go?',
  activity: 'tool:securo__list_transactions',
  started_at: Math.floor(Date.now() / 1000) - 12,
})

function setup(overrides: Partial<Parameters<typeof ThreadRail>[0]> = {}) {
  const props: Parameters<typeof ThreadRail>[0] = {
    workspace: { id: 'ws-1', name: 'Personal' },
    workspaces: [{ id: 'ws-1', name: 'Personal' } as never],
    onSwitchWorkspace: vi.fn(),
    agents: [finance, budget],
    agentsById: { [finance.id]: finance, [budget.id]: budget },
    conversations,
    activeRuns: [],
    activeThreadId: 'c-today',
    searchInput: '',
    onSearchInputChange: vi.fn(),
    onSelectThread: vi.fn(),
    onNewThread: vi.fn(),
    ...overrides,
  }
  const rendered = renderWithProviders(<ThreadRail {...props} />)
  return { ...props, ...rendered }
}

describe('ThreadRail', () => {
  it('groups threads into today, yesterday and earlier, and expands Earlier on click', () => {
    setup()
    const rail = screen.getByTestId('assistant-thread-rail')
    expect(within(rail).getByText('Today')).toBeInTheDocument()
    expect(within(rail).getByText('Yesterday')).toBeInTheDocument()
    expect(within(rail).getByText('Earlier')).toBeInTheDocument()
    expect(within(rail).getByRole('button', { name: /Dining out in November/ })).toHaveAttribute('aria-current', 'page')
    // Earlier starts folded; its row appears once the shelf is opened.
    expect(within(rail).queryByText('Emergency fund')).not.toBeInTheDocument()
    fireEvent.click(within(rail).getByRole('button', { name: /Earlier/ }))
    expect(within(rail).getByText('Emergency fund')).toBeInTheDocument()
  })

  it('says New thread for a thread without a title, never Untitled', () => {
    setup()
    expect(screen.getByRole('button', { name: /Budget watcher.*New thread/ })).toBeInTheDocument()
    expect(screen.queryByText(/Untitled/)).not.toBeInTheDocument()
  })

  it('shows a running thread under Working with its slow ring and elapsed time', () => {
    setup({ activeRuns: [runningNow()], conversations: [...conversations, {
      ...emptyThreadLifecycle, id: 'c-running', agent_id: finance.id, channel: 'web', title: 'Where did my money go?', created_at: iso(60_000), updated_at: iso(10_000),
    }] })
    const rail = screen.getByTestId('assistant-thread-rail')
    expect(within(rail).getByText('Working')).toBeInTheDocument()
    const row = within(rail).getByTestId('thread-row-c-running')
    expect(within(row).getByText(/0:1[23]/)).toBeInTheDocument()
    expect(within(row).getByText('Looking through your transactions…')).toBeInTheDocument()
    // The running thread appears in Working, not again under Today.
    expect(within(rail).getAllByTestId('thread-row-c-running')).toHaveLength(1)
  })

  it('marks a waiting thread with a word, not only a colour', () => {
    setup({ conversations: conversations.map((item) => item.id === 'c-untitled' ? { ...item, latest_pending_proposal_at: iso(0) } : item) })
    const row = screen.getByTestId('thread-row-c-untitled')
    expect(within(row).getByTestId('thread-waiting')).toHaveTextContent('Needs you')
  })

  it('keeps snoozed, settled and archived threads on their own collapsible shelves', () => {
    setup({ conversations: [
      { ...conversations[0], id: 'snoozed', title: 'Snoozed example', snoozed_until: iso(-60_000) },
      { ...conversations[0], id: 'settled', title: 'Settled example', settled_at: iso(0) },
      { ...conversations[0], id: 'archived', title: 'Archived example', archived_at: iso(0) },
    ] })
    expect(screen.queryByText('Today')).not.toBeInTheDocument()
    for (const label of ['Snoozed', 'Settled', 'Archived']) {
      const shelf = screen.getByRole('button', { name: new RegExp(label) })
      expect(shelf).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByText(`${label} example`)).not.toBeInTheDocument()
      fireEvent.click(shelf)
      expect(shelf).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByText(`${label} example`)).toBeInTheDocument()
    }
  })

  it('searches, starts a new thread and links to management and home', () => {
    const props = setup({ activeThreadId: null })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search threads' }), { target: { value: 'dining' } })
    expect(props.onSearchInputChange).toHaveBeenCalledWith('dining')
    fireEvent.click(screen.getByRole('button', { name: 'New thread' }))
    expect(props.onNewThread).toHaveBeenCalled()
    expect(screen.getByRole('link', { name: /Agents/ })).toHaveAttribute('href', '/agents')
    expect(screen.getByRole('link', { name: 'AI providers' })).toHaveAttribute('href', '/agents/providers')
    expect(screen.getByRole('link', { name: 'Back to Securo' })).toHaveAttribute('href', '/')
    expect(screen.getByText('Personal')).toBeInTheDocument()
  })

  it('selects a thread when a row is clicked', () => {
    const props = setup({ activeThreadId: null })
    fireEvent.click(screen.getByTestId('thread-row-c-today'))
    expect(props.onSelectThread).toHaveBeenCalledWith('c-today', finance.id)
  })

  it('groups pinned threads on a Pinned shelf while keeping their underlying cue', () => {
    const pinnedAt = iso(30_000)
    setup({ conversations: [
      { ...conversations[0], id: 'c-pinned', title: 'Pinned example', pinned_at: pinnedAt },
      {
        ...conversations[0],
        id: 'c-pinned-waiting',
        title: 'Pinned waiting example',
        pinned_at: pinnedAt,
        latest_pending_proposal_at: iso(0),
      },
    ] })
    const rail = screen.getByTestId('assistant-thread-rail')
    expect(within(rail).getAllByText('Pinned').length).toBeGreaterThan(0)
    const pinned = within(rail).getByTestId('thread-row-c-pinned')
    expect(within(pinned).getByTestId('thread-pinned')).toHaveTextContent('Pinned')
    const waiting = within(rail).getByTestId('thread-row-c-pinned-waiting')
    expect(within(waiting).getByTestId('thread-waiting')).toHaveTextContent('Needs you')
  })

  it('shows an accessible unread marker and exposes Pin and Mark unread in the row menu', async () => {
    const onOrganize = vi.fn()
    const rendered = setup({
      activeThreadId: null,
      unreadIds: ['c-today'],
      threadActions: {
        onCopy: vi.fn(),
        onOrganize,
        onCustomSnooze: vi.fn(),
      },
    })
    const row = screen.getByTestId('thread-row-c-today')
    expect(within(row).getByTestId('thread-unread')).toHaveTextContent('Unread')
    expect(row).toHaveAccessibleName(/Unread/)
    expect(within(screen.getByTestId('thread-row-c-untitled')).queryByTestId('thread-unread')).not.toBeInTheDocument()

    const wrapper = row.parentElement!
    await rendered.user.click(within(wrapper).getByRole('button', { name: 'More thread actions' }))
    await rendered.user.click(await screen.findByRole('menuitem', { name: 'Pin' }))
    expect(onOrganize).toHaveBeenCalledWith('c-today', 'pin')

    await rendered.user.click(within(wrapper).getByRole('button', { name: 'More thread actions' }))
    await rendered.user.click(await screen.findByRole('menuitem', { name: 'Mark unread' }))
    expect(onOrganize).toHaveBeenCalledWith('c-today', 'mark_unread')
  })
})
