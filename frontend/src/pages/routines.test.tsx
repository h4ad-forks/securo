import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient, renderWithProviders } from '@/test/utils'
import type { Agent, AgentRoutine, InboxItem, InboxList, RoutineRun, RoutineRunSummary } from '@/lib/api'

vi.mock('@xyflow/react', async () => {
  const React = await import('react')
  return {
    Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
    MarkerType: { ArrowClosed: 'arrowclosed' },
    Handle: () => null,
    Controls: () => React.createElement('div', { 'data-testid': 'flow-controls' }),
    MiniMap: () => React.createElement('div', { 'data-testid': 'flow-minimap' }),
    BaseEdge: () => null,
    EdgeLabelRenderer: ({ children }: { children?: React.ReactNode }) =>
      React.createElement('div', null, children),
    getBezierPath: () => ['', 0, 0],
    ReactFlow: ({
      nodes,
      nodeTypes,
      onNodeClick,
      children,
    }: {
      nodes: { id: string; type: string; selected?: boolean; data: Record<string, unknown> }[]
      nodeTypes: Record<string, React.ComponentType<Record<string, unknown>>>
      onNodeClick?: (event: unknown, node: unknown) => void
      children?: React.ReactNode
    }) =>
      React.createElement(
        'div',
        { 'data-testid': 'xyflow' },
        nodes.map((node) => {
          const Component = nodeTypes[node.type]
          return Component
            ? React.createElement(
                'div',
                { key: node.id, onClick: () => onNodeClick?.(null, node) },
                React.createElement(Component, {
                  id: node.id,
                  data: node.data,
                  selected: node.selected,
                }),
              )
            : null
        }),
        children,
      ),
  }
})

const api = vi.hoisted(() => ({
  agents: {
    list: vi.fn(),
    voiceInput: { status: vi.fn() },
    conversations: { messages: vi.fn(), list: vi.fn(), get: vi.fn() },
    proposals: { pending: vi.fn() },
    routines: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      runNow: vi.fn(),
      runs: vi.fn(),
      run: vi.fn(),
    },
  },
  inbox: { list: vi.fn(), applyProposal: vi.fn(), dismissProposal: vi.fn() },
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const role = vi.hoisted(() => ({
  canWrite: true,
  current: { name: 'Personal', timezone: 'America/Sao_Paulo' },
}))

vi.mock('@/lib/api', () => ({ agents: api.agents, inbox: api.inbox }))
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => role }))
vi.mock('@/hooks/use-timezone', () => ({ useEffectiveTimezone: () => 'America/Sao_Paulo' }))
vi.mock('sonner', () => ({ toast }))

import RoutinesPage from './routines'

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}{location.search}</div>
}

function renderAt(route: string, queryClient = createTestQueryClient()) {
  return renderWithProviders(
    <Routes>
      <Route path="/routines" element={<><RoutinesPage /><LocationProbe /></>} />
      <Route path="/routines/new" element={<><RoutinesPage /><LocationProbe /></>} />
      <Route path="/routines/:id" element={<><RoutinesPage /><LocationProbe /></>} />
      <Route path="/routines/:id/edit" element={<><RoutinesPage /><LocationProbe /></>} />
      <Route path="/routines/:id/runs/:runId" element={<><RoutinesPage /><LocationProbe /></>} />
      <Route path="/assistant" element={<LocationProbe />} />
    </Routes>,
    { route, queryClient },
  )
}

const finance: Agent = {
  id: 'a1',
  name: 'Finance assistant',
  description: null,
  system_prompt: '',
  icon: 'sparkles',
  color: '#4f46e5',
  connection_id: 'conn-1',
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.3,
  extra: {},
  auto_context: true,
  is_archived: false,
  is_default: true,
  conversation_count: 0,
  knowledge_count: 0,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}

const budget: Agent = { ...finance, id: 'a2', name: 'Budget watcher', is_default: false, color: '#0ea5e9' }

const runSummary = (over: Partial<RoutineRunSummary> = {}): RoutineRunSummary => ({
  id: 'run1',
  status: 'reported',
  trigger: 'schedule',
  report_title: 'Monthly report',
  error: null,
  reason: null,
  conversation_id: 'c1',
  created_at: '2026-12-25T12:00:00Z',
  started_at: '2026-12-25T12:00:00Z',
  finished_at: '2026-12-25T12:00:18Z',
  duration_ms: 18_000,
  proposal_count: 0,
  ...over,
})

const routine = (over: Partial<AgentRoutine> = {}): AgentRoutine => ({
  id: 'r1',
  agent_id: 'a1',
  name: 'Categorize new transactions',
  instructions: 'Sort new transactions into categories.',
  kind: 'categorize_transactions',
  trigger: { kind: 'event', event: 'transactions_arrived' },
  approval: 'repeat_merchants',
  schedule: null,
  notify: 'new',
  active: true,
  paused_reason: null,
  next_run_at: null,
  last_run_at: '2026-12-25T12:00:00Z',
  created_by: 'u1',
  mine: true,
  can_manage: true,
  last_run: runSummary({ trigger: 'event', report_title: null }),
  ...over,
})

const monthly = routine({
  id: 'r2',
  agent_id: 'a2',
  name: 'Monthly spending review',
  instructions: 'Read the month and compare it with your budgets.',
  kind: 'agent',
  trigger: { kind: 'schedule' },
  approval: 'ask',
  schedule: { frequency: 'monthly', day: 25, time: '09:00' },
  next_run_at: '2027-01-25T12:00:00Z',
  last_run: runSummary({ id: 'run2', proposal_count: 2, report_title: 'December in review' }),
})

const inboxItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'proposal:p1',
  type: 'proposal',
  kind: 'categorize_batch',
  title: 'Categorize 4 new merchants',
  summary: 'Café Lumen, Farmácia Verde and 2 more',
  source: 'Categorize new transactions',
  source_kind: 'routine',
  agent_id: 'a1',
  routine_id: 'r1',
  run_id: 'run1',
  conversation_id: null,
  created_at: '2026-12-27T14:02:00Z',
  status: 'pending',
  payload: {},
  ...over,
})

const inboxList = (over: Partial<InboxList> = {}): InboxList => ({
  waiting: 0,
  counts: {},
  items: [],
  ...over,
})

beforeEach(() => {
  role.canWrite = true
  vi.clearAllMocks()
  api.agents.list.mockResolvedValue([finance, budget])
  api.agents.routines.list.mockResolvedValue([routine(), monthly])
  api.agents.voiceInput.status.mockResolvedValue({ enabled: false })
  api.agents.proposals.pending.mockResolvedValue([])
  api.agents.routines.runs.mockResolvedValue([runSummary()])
  api.agents.routines.run.mockResolvedValue({
    ...runSummary(),
    routine_id: 'r2',
    report: 'Spent **R$ 4.281,40** this month.',
    proposals: [],
  } satisfies RoutineRun)
  api.agents.routines.create.mockImplementation(async (_agentId: string, payload) => ({
    ...routine({ id: 'r-new', kind: payload.kind ?? 'agent' }),
    ...payload,
  }))
  api.agents.routines.update.mockResolvedValue(routine())
  api.agents.routines.runNow.mockResolvedValue(runSummary({ id: 'run-new', status: 'queued' }))
  api.inbox.list.mockResolvedValue(inboxList())
})

describe('RoutinesPage overview', () => {
  it('shows stats, coming up, active routines, waiting badges and the inspector', async () => {
    api.inbox.list.mockResolvedValue(
      inboxList({
        waiting: 1,
        items: [inboxItem()],
      }),
    )
    renderAt('/routines')
    expect(await screen.findByRole('heading', { level: 1, name: 'Routines' })).toBeInTheDocument()
    const row = await screen.findByTestId('overview-routine-r1')
    expect(row).toHaveTextContent('Categorize new transactions')
    expect(row).toHaveTextContent('Active')
    expect(row).toHaveTextContent('When transactions arrive')
    expect(within(row).getByRole('link', { name: /1 waiting in Inbox/ })).toHaveAttribute('href', '/inbox')

    const scheduled = screen.getByTestId('overview-routine-r2')
    expect(scheduled).toHaveTextContent('Monthly spending review')
    expect(scheduled).toHaveTextContent('Every month on day 25 at 09:00')

    expect(screen.getByRole('heading', { name: 'Coming up' })).toBeInTheDocument()
    expect(screen.getByText(/Next scheduled runs/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Start from a template' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Monthly spending review/ }).some((link) => link.getAttribute('href')?.includes('/routines/new?template=monthly-review'))).toBe(true)

    const inspector = screen.getByRole('complementary', { name: 'Routines at a glance' })
    expect(inspector).toHaveTextContent('waiting for your decision')
    expect(inspector).toHaveTextContent('File repeat merchants only')
    expect(inspector).toHaveTextContent('Categorize new transactions')
    expect(within(inspector).getByRole('link', { name: /Open Inbox/ })).toHaveAttribute('href', '/inbox')

    fireEvent.click(within(row).getByRole('button', { name: /Run now/ }))
    await waitFor(() => expect(api.agents.routines.runNow).toHaveBeenCalledWith('r1'))
  })

  it('shows one quiet line and templates when there are no routines', async () => {
    api.agents.routines.list.mockResolvedValue([])
    renderAt('/routines')
    expect(await screen.findByText(/No routines yet/)).toBeInTheDocument()
    expect(screen.queryByText('Runs this week')).not.toBeInTheDocument()
    const template = screen.getAllByRole('link', { name: /Categorize new transactions/ })[0]
    expect(template).toHaveAttribute('href', '/routines/new?template=categorize')
    expect(screen.getAllByRole('link', { name: /Monthly spending review/ })[0]).toHaveAttribute(
      'href',
      '/routines/new?template=monthly-review',
    )
    expect(screen.getByRole('link', { name: 'Describe it to the assistant' })).toHaveAttribute(
      'href',
      '/assistant/new?agent=a1',
    )
  })
})

describe('RoutinesPage detail', () => {
  it('renders the flow map, lets a node be selected, and runs the routine now', async () => {
    renderAt('/routines/r1')
    const flow = await screen.findByTestId('routine-flow')
    expect(within(flow).getByTestId('flow-node-trigger')).toHaveTextContent('When transactions arrive')
    expect(within(flow).getByTestId('flow-node-rules')).toHaveTextContent('Rules first')
    expect(within(flow).getByTestId('flow-node-agent-after-rules')).toHaveTextContent('Categorize the rest')
    expect(within(flow).getByTestId('flow-node-outcome-auto')).toHaveTextContent('Auto-file repeat merchants')
    expect(within(flow).getByTestId('flow-node-outcome-inbox')).toHaveTextContent('Send new ones to Inbox')

    const inspector = screen.getByTestId('routine-detail-inspector')
    expect(inspector).toHaveTextContent('Selected step')
    expect(inspector).toHaveTextContent('When transactions arrive')
    fireEvent.click(within(flow).getByTestId('flow-node-outcome-inbox'))
    await waitFor(() => expect(inspector).toHaveTextContent('Send new ones to Inbox'))

    expect(await screen.findByTestId('routine-run-run1')).toHaveTextContent('Reported')
    expect(screen.getByRole('link', { name: /View report/ })).toHaveAttribute('href', '/routines/r1/runs/run1')

    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(api.agents.routines.runNow).toHaveBeenCalledWith('r1'))
  })
})

describe('RoutinesPage builder', () => {
  it('embeds the assistant conversation in the builder and returns to the inspector', async () => {
    api.agents.routines.list.mockResolvedValue([])
    renderAt('/routines/new?template=categorize')
    const assistant = await screen.findByRole('button', { name: /Describe it to the assistant/ })
    expect(assistant).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(assistant)
    const pane = await screen.findByTestId('routine-assistant-pane')
    expect(pane).toHaveTextContent('Finance assistant')
    expect(within(pane).getByTestId('routine-assistant-empty')).toHaveTextContent(
      'Describe the routine you want',
    )
    expect(screen.queryByRole('button', { name: 'Create routine' })).not.toBeInTheDocument()
    expect(screen.getByTestId('routine-assistant-pane')).toHaveTextContent('Creates a routine with you')
    fireEvent.click(
      within(pane).getByRole('button', { name: /Send me a monthly spending review/ }),
    )
    const composer = within(pane).getByRole('textbox', { name: 'Message Finance assistant' })
    expect(composer).toHaveValue('Send me a monthly spending review on the 25th at 9:00.')
    expect(within(pane).getByRole('button', { name: 'Send message' })).toBeEnabled()
    fireEvent.click(within(pane).getByRole('button', { name: 'Adjust manually' }))
    expect(await screen.findByTestId('routine-builder-inspector')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create routine' })).toBeInTheDocument()
  })

  it('creates a routine from the categorize template with its event trigger and approval policy', async () => {
    api.agents.routines.list.mockResolvedValue([])
    renderAt('/routines/new?template=categorize')
    const nameInput = await screen.findByLabelText('Name')
    expect(nameInput).toHaveValue('Categorize new transactions')
    expect(screen.getByRole('radio', { name: /File repeat merchants automatically/ })).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Event' })).toHaveTextContent('When transactions arrive')
    fireEvent.click(screen.getByRole('button', { name: 'Create routine' }))
    await waitFor(() =>
      expect(api.agents.routines.create).toHaveBeenCalledWith('a1', {
        name: 'Categorize new transactions',
        instructions:
          'Sort new transactions into categories. File repeat merchants you already filed before automatically, and send new or unsure merchants to Inbox.',
        kind: 'categorize_transactions',
        trigger: { kind: 'event', event: 'transactions_arrived' },
        approval: 'repeat_merchants',
        schedule: null,
        notify: 'new',
      }),
    )
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/routines/r-new'))
  })

  it('saves the schedule time and approval chosen in the inspector', async () => {
    api.agents.routines.list.mockResolvedValue([])
    renderAt('/routines/new?template=monthly-review')
    expect(await screen.findByLabelText('Name')).toHaveValue('Monthly spending review')
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '07:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create routine' }))
    await waitFor(() =>
      expect(api.agents.routines.create).toHaveBeenCalledWith('a1', {
        name: 'Monthly spending review',
        instructions: "Read the month's spending, compare it with your budgets, and report where it went over.",
        kind: 'agent',
        trigger: { kind: 'schedule' },
        approval: 'ask',
        schedule: { frequency: 'monthly', day: 25, time: '07:30' },
        notify: 'new',
      }),
    )
  })

  it('lets the built-in categorize routine switch to asking first', async () => {
    api.agents.routines.list.mockResolvedValue([])
    renderAt('/routines/new?template=categorize')
    await screen.findByLabelText('Name')
    fireEvent.click(screen.getByRole('radio', { name: /Ask me first/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create routine' }))
    await waitFor(() =>
      expect(api.agents.routines.create).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ kind: 'categorize_transactions', approval: 'ask' }),
      ),
    )
  })

  it('edits an existing routine and saves the changes', async () => {
    renderAt('/routines/r2/edit')
    const nameInput = await screen.findByLabelText('Name')
    expect(nameInput).toHaveValue('Monthly spending review')
    fireEvent.change(nameInput, { target: { value: 'Monthly review' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(api.agents.routines.update).toHaveBeenCalledWith('r2', {
        name: 'Monthly review',
        instructions: 'Read the month and compare it with your budgets.',
        kind: 'agent',
        trigger: { kind: 'schedule' },
        approval: 'ask',
        schedule: { frequency: 'monthly', day: 25, time: '09:00' },
        notify: 'new',
      }),
    )
  })
})

describe('RoutinesPage run report', () => {
  const proposals: InboxItem[] = [
    inboxItem({
      id: 'proposal:budget-1',
      kind: 'budget_change',
      title: 'Raise Dining budget to R$ 900,00',
      summary: 'Dining from R$ 750,00 to R$ 900,00',
      source: 'Monthly spending review',
      routine_id: 'r2',
      run_id: 'run2',
    }),
    inboxItem({
      id: 'proposal:rule-1',
      kind: 'rule',
      title: 'Create a rule for Mercado Horizonte',
      summary: 'When description contains Mercado Horizonte, set Groceries',
      source: 'Monthly spending review',
      routine_id: 'r2',
      run_id: 'run2',
    }),
  ]

  it('renders the report with inline Apply and Dismiss for editors', async () => {
    api.agents.routines.run.mockResolvedValue({
      ...runSummary({
        id: 'run2',
        report_title: 'December in review: dining ran R$ 92,30 over plan',
        duration_ms: 18_000,
        proposal_count: 2,
      }),
      routine_id: 'r2',
      report: 'You spent **R$ 4.281,40** this month.',
      proposals,
    } satisfies RoutineRun)
    api.inbox.list.mockResolvedValue(inboxList({ waiting: 2, items: proposals }))
    renderAt('/routines/r2/runs/run2')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'December in review: dining ran R$ 92,30 over plan' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('R$ 4.281,40')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2 proposals from this run' })).toBeInTheDocument()

    const first = screen.getByTestId('report-proposal-proposal:budget-1')
    expect(first).toHaveTextContent('Raise Dining budget to R$ 900,00')
    expect(first).toHaveTextContent('Waiting in Inbox')
    expect(within(first).getByRole('button', { name: 'Dismiss' })).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Apply change' })).toBeInTheDocument()
    expect(within(first).queryByRole('link', { name: /Review/ })).not.toBeInTheDocument()

    const inspector = screen.getByTestId('run-report-inspector')
    expect(inspector).toHaveTextContent('Monthly spending review')
    expect(inspector).toHaveTextContent('18s')
    expect(within(inspector).getByRole('link', { name: 'Ask about this' })).toHaveAttribute(
      'href',
      '/assistant?thread=c1',
    )
  })

  it('applies a report proposal inline and switches the row to Decided', async () => {
    api.agents.routines.run.mockResolvedValue({
      ...runSummary({ id: 'run2', proposal_count: 2 }),
      routine_id: 'r2',
      report: 'Report.',
      proposals,
    } satisfies RoutineRun)
    api.inbox.list.mockResolvedValue(inboxList({ waiting: 2, items: proposals }))
    api.inbox.applyProposal.mockResolvedValue({
      id: 'budget-1',
      status: 'applied',
      applied_ref: 'budget-9',
      applied_kind: 'create_budget',
      payload: {},
    })
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const { user } = renderAt('/routines/r2/runs/run2', queryClient)

    const row = await screen.findByTestId('report-proposal-proposal:budget-1')
    await user.click(within(row).getByRole('button', { name: 'Apply change' }))

    await waitFor(() => expect(api.inbox.applyProposal).toHaveBeenCalledWith('budget-1'))
    expect(await within(row).findByText('Decided')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Apply change' })).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument()
    expect(screen.getByTestId('run-report-inspector')).toHaveTextContent('Decided')
    expect(toast.success).toHaveBeenCalledWith('Change applied')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['agent-routines'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['inbox'] })
  })

  it('dismisses a report proposal inline and surfaces conflict errors', async () => {
    api.agents.routines.run.mockResolvedValue({
      ...runSummary({ id: 'run2', proposal_count: 2 }),
      routine_id: 'r2',
      report: 'Report.',
      proposals,
    } satisfies RoutineRun)
    api.inbox.list.mockResolvedValue(inboxList({ waiting: 2, items: proposals }))
    api.inbox.dismissProposal.mockResolvedValue({
      id: 'rule-1',
      status: 'dismissed',
      applied_ref: null,
      applied_kind: null,
      payload: {},
    })
    const { user } = renderAt('/routines/r2/runs/run2')
    const second = await screen.findByTestId('report-proposal-proposal:rule-1')
    await user.click(within(second).getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(api.inbox.dismissProposal).toHaveBeenCalledWith('rule-1'))
    expect(await within(second).findByText('Decided')).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith('Dismissed')

    vi.clearAllMocks()
    api.agents.routines.run.mockResolvedValue({
      ...runSummary({ id: 'run3', proposal_count: 1 }),
      routine_id: 'r2',
      report: 'Report.',
      proposals: [proposals[0]],
    } satisfies RoutineRun)
    api.inbox.list.mockResolvedValue(inboxList({ waiting: 1, items: [proposals[0]] }))
    api.inbox.applyProposal.mockRejectedValue({
      response: { status: 409, data: { detail: 'The proposal changed; review it again' } },
    })
    const conflict = renderAt('/routines/r2/runs/run3')
    const row = await screen.findByTestId('report-proposal-proposal:budget-1')
    await conflict.user.click(within(row).getByRole('button', { name: 'Apply change' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This proposal changed since it was prepared. The queue was refreshed.',
      ),
    )
    expect(within(row).getByRole('button', { name: 'Apply change' })).toBeEnabled()
  })

  it('keeps the quiet Inbox link row for viewers', async () => {
    role.canWrite = false
    api.agents.routines.run.mockResolvedValue({
      ...runSummary({ id: 'run2', proposal_count: 2 }),
      routine_id: 'r2',
      report: 'Report.',
      proposals,
    } satisfies RoutineRun)
    api.inbox.list.mockResolvedValue(inboxList({ waiting: 2, items: proposals }))
    renderAt('/routines/r2/runs/run2')
    const first = await screen.findByTestId('report-proposal-proposal:budget-1')
    expect(within(first).getByRole('link', { name: /Review Raise Dining budget to R\$ 900,00 in Inbox/ })).toHaveAttribute(
      'href',
      `/inbox/${encodeURIComponent('proposal:budget-1')}`,
    )
    expect(within(first).queryByRole('button', { name: /Apply|Dismiss/i })).not.toBeInTheDocument()
  })

  it('shows the quiet line when the run left no proposals', async () => {
    api.agents.routines.run.mockResolvedValue({
      ...runSummary({ id: 'run3', report_title: 'Nothing new', proposal_count: 0, conversation_id: null }),
      routine_id: 'r2',
      report: 'All budgets finished within plan.',
      proposals: [],
    } satisfies RoutineRun)
    renderAt('/routines/r2/runs/run3')
    expect(
      await screen.findByText('No proposals from this run · nothing needed a decision.'),
    ).toBeInTheDocument()
  })
})
