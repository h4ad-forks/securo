import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes, useLocation } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import type { Agent, AgentMemoryList, AgentRoutine, AgentToolHandle, KnowledgeDoc, LlmConnection } from '@/lib/api'

const api = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  connections: { list: vi.fn() },
  knowledge: { list: vi.fn(), upload: vi.fn(), pin: vi.fn(), remove: vi.fn() },
  memory: { list: vi.fn(), add: vi.fn(), edit: vi.fn(), remove: vi.fn() },
  tools: vi.fn(),
  setTools: vi.fn(),
  routines: {
    list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
    runNow: vi.fn(), runs: vi.fn(), run: vi.fn(),
  },
}))
const quotas = vi.hoisted(() => ({ mine: vi.fn() }))
const role = vi.hoisted(() => ({
  canWrite: true,
  current: { name: 'Personal', timezone: 'America/Sao_Paulo' },
}))
vi.mock('@/lib/api', () => ({ agents: api, quotas }))
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => role }))
vi.mock('@/hooks/use-timezone', () => ({ useEffectiveTimezone: () => 'America/Sao_Paulo' }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import AgentDetailPage from '@/pages/agent-detail'

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 'a1',
  name: 'Finance assistant',
  description: 'Answers questions about your accounts.',
  system_prompt: 'You are a finance assistant.',
  icon: 'bot',
  color: '#4f46e5',
  connection_id: 'conn-1',
  provider: null,
  model: null,
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.75,
  extra: {},
  auto_context: true,
  memory_enabled: true,
  is_archived: false,
  is_default: true,
  conversation_count: 0,
  knowledge_count: 0,
  created_at: '2026-10-24T00:00:00Z',
  updated_at: '2026-10-24T00:00:00Z',
  ...over,
})

const connection: LlmConnection = {
  id: 'conn-1',
  name: 'OpenAI',
  kind: 'openai',
  base_url: null,
  default_model: 'gpt-4.1-mini',
  extra: {},
  is_default: true,
  has_api_key: true,
  last_test_ok: null,
  last_test_detail: null,
  last_tested_at: null,
  created_at: '2026-10-24T00:00:00Z',
  updated_at: '2026-10-24T00:00:00Z',
}

const doc = (over: Partial<KnowledgeDoc> = {}): KnowledgeDoc => ({
  id: 'k1', agent_id: 'a1', title: 'budget-method.pdf', source: null, mime: 'application/pdf',
  size_bytes: 184320, status: 'ready', error: null, chunk_count: 9, pinned: true,
  created_at: '2026-12-12T12:00:00Z', updated_at: '2026-12-12T12:00:00Z', ...over,
})

const memoryList = (over: Partial<AgentMemoryList> = {}): AgentMemoryList => ({
  enabled: true,
  mine: [{ id: 'm1', scope: 'person', agent_only: false, content: 'Prefers short answers', source: 'person', created_at: null, updated_at: null }],
  general: [],
  can_edit_general: true,
  mine_used: 1,
  general_used: 0,
  max_entries: 40,
  max_chars: 4000,
  ...over,
})

const tool = (name: string, enabled = true): AgentToolHandle => ({
  server: 'securo', name, description: `Description for ${name}`, is_proposal: false, enabled,
})

const routine = (over: Partial<AgentRoutine> = {}): AgentRoutine => ({
  id: 'r1', agent_id: 'a1', name: 'Monthly review', instructions: 'Summarize the month.',
  kind: 'agent', trigger: { kind: 'schedule' }, approval: 'ask',
  schedule: { frequency: 'monthly', day: 1, time: '09:00' }, notify: 'new', active: true, paused_reason: null,
  next_run_at: '2026-12-07T12:00:00Z', last_run_at: null, created_by: 'u1', mine: true, can_manage: true,
  last_run: null, ...over,
})

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}{location.search}</div>
}

function renderAt(route = '/agents/a1') {
  return renderWithProviders(
    <Routes>
      <Route path="/agents/:id" element={<AgentDetailPage />} />
      <Route path="/agents" element={<LocationProbe />} />
      <Route path="/assistant" element={<LocationProbe />} />
    </Routes>,
    { route },
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  role.canWrite = true
  api.get.mockResolvedValue(agent())
  api.update.mockImplementation(async (_id: string, payload: Partial<Agent>) => agent(payload))
  api.remove.mockResolvedValue(undefined)
  api.connections.list.mockResolvedValue([connection])
  api.knowledge.list.mockResolvedValue({ items: [], total: 0 })
  api.knowledge.pin.mockResolvedValue(doc())
  api.knowledge.remove.mockResolvedValue(undefined)
  api.knowledge.upload.mockResolvedValue(doc({ id: 'k2' }))
  api.memory.list.mockResolvedValue(memoryList())
  api.memory.add.mockResolvedValue({ id: 'm2', scope: 'person', agent_only: false, content: 'New fact', source: 'person', created_at: null, updated_at: null })
  api.memory.edit.mockResolvedValue({})
  api.memory.remove.mockResolvedValue(undefined)
  api.tools.mockResolvedValue({
    servers: [{ name: 'securo' }],
    tools: [tool('list_accounts', true), tool('list_budgets', false)],
  })
  api.setTools.mockResolvedValue(undefined)
  api.routines.list.mockResolvedValue([])
  api.routines.runs.mockResolvedValue([])
  quotas.mine.mockResolvedValue({
    enforced: false, info_url: null, above: false, effective_at: null, in_effect: false, sync_paused: false, counters: [],
  })
})

describe('Agent studio shell and profile', () => {
  it('renders the studio nav with real counts, the breadcrumb and the profile fields', async () => {
    api.knowledge.list.mockResolvedValue({ items: [doc()], total: 1 })
    api.routines.list.mockResolvedValue([routine()])
    renderAt()

    expect(await screen.findByDisplayValue('Finance assistant')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Answers questions about your accounts.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Instructions' })).toHaveValue('You are a finance assistant.')
    expect(screen.getByRole('combobox', { name: 'Provider' })).toHaveTextContent('OpenAI')
    expect(screen.getByRole('textbox', { name: 'Model' })).toBeInTheDocument()
    expect(screen.getByText('Default agent · OpenAI')).toBeInTheDocument()
    const agentsLinks = screen.getAllByRole('link', { name: 'Agents' })
    expect(agentsLinks.some((link) => link.getAttribute('href') === '/agents')).toBe(true)
    expect(screen.getByRole('link', { name: /Open chat/ })).toHaveAttribute('href', '/assistant?agent=a1')
    expect(screen.getByRole('link', { name: 'Manage providers' })).toHaveAttribute('href', '/agents/providers')

    const nav = screen.getByRole('navigation', { name: 'Agent sections' })
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: /Knowledge & memory/ })).toHaveTextContent('1')
    expect(within(nav).getByRole('link', { name: /Tools/ })).toHaveTextContent('1 of 2')
    expect(within(nav).getByRole('link', { name: /Routines/ })).toHaveTextContent('1')
    expect(screen.queryByRole('link', { name: /View usage/ })).not.toBeInTheDocument()
  })

  it('saves identity, instructions, model, advanced and availability changes', async () => {
    const { toast } = await import('sonner')
    const { user } = renderAt()
    await screen.findByDisplayValue('Finance assistant')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Finance helper' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'New description' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'New prompt' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Model' }), { target: { value: 'gpt-4.1' } })
    fireEvent.change(screen.getByLabelText('Temperature'), { target: { value: '0.2' } })
    await user.click(screen.getByRole('button', { name: 'Sky' }))
    await user.click(screen.getByRole('switch', { name: 'Auto-inject account context' }))
    await user.click(screen.getByRole('switch', { name: 'Default agent' }))
    await user.click(screen.getByRole('switch', { name: 'Memory' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith('a1', {
        name: 'Finance helper',
        description: 'New description',
        system_prompt: 'New prompt',
        color: '#0369a1',
        connection_id: 'conn-1',
        model: 'gpt-4.1',
        temperature: 0.2,
        auto_context: false,
        is_default: false,
        memory_enabled: false,
      }),
    )
    expect(toast.success).toHaveBeenCalledWith('Agent updated')
  })

  it('refuses to save an empty name or a temperature outside 0 to 2', async () => {
    const { toast } = await import('sonner')
    const { user } = renderAt()
    await screen.findByDisplayValue('Finance assistant')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } })
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(toast.error).toHaveBeenCalledWith('Name is required')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Finance assistant' } })
    fireEvent.change(screen.getByLabelText('Temperature'), { target: { value: '2.5' } })
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(toast.error).toHaveBeenCalledWith('Temperature must be a number between 0 and 2.')
    expect(api.update).not.toHaveBeenCalled()
  })

  it('asks for an AI provider first when there are no connections', async () => {
    api.connections.list.mockResolvedValue([])
    renderAt()
    await screen.findByDisplayValue('Finance assistant')
    expect(screen.getByText('Add an AI provider first')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Go to AI providers/ })).toHaveAttribute('href', '/agents/providers')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('deletes the agent after confirming and returns to the directory', async () => {
    const { user } = renderAt()
    await screen.findByDisplayValue('Finance assistant')
    await user.click(screen.getByRole('button', { name: 'Delete agent' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Delete Finance assistant?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete agent' }))
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('a1'))
    expect(await screen.findByTestId('location')).toHaveTextContent('/agents')
  })

  it('shows a read-only profile to a viewer with no write controls', async () => {
    role.canWrite = false
    renderAt()
    const name = await screen.findByDisplayValue('Finance assistant')
    expect(name).toHaveAttribute('readonly')
    expect(screen.getByRole('switch', { name: 'Auto-inject account context' })).toBeDisabled()
    expect(screen.getByText('Read only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete agent' })).not.toBeInTheDocument()
  })

  it('shows a real usage meter only when the instance reports one', async () => {
    quotas.mine.mockResolvedValue({
      enforced: true, info_url: null, above: false, effective_at: null, in_effect: false, sync_paused: false,
      counters: [{ counter: 'max_assistant_messages_per_month', current: 18, maximum: 50, excess: 0 }],
    })
    renderAt()
    await screen.findByDisplayValue('Finance assistant')
    expect(await screen.findByText('Messages this month')).toBeInTheDocument()
    expect(screen.getByText('18 of 50')).toBeInTheDocument()
    expect(screen.getByTestId('studio-usage-bar')).toHaveStyle({ width: '36%' })
  })
})

describe('Agent studio navigation and tabs', () => {
  it('redirects the old chat tab to the Assistant workspace', async () => {
    renderAt('/agents/a1?tab=chat')
    expect(await screen.findByTestId('location')).toHaveTextContent('/assistant?agent=a1')
    expect(api.get).not.toHaveBeenCalled()
  })

  it('shows the knowledge and memory tab with both sections', async () => {
    api.knowledge.list.mockResolvedValue({ items: [doc()], total: 1 })
    api.memory.list.mockResolvedValue(memoryList())
    renderAt('/agents/a1?tab=knowledge')
    expect(await screen.findByRole('heading', { name: 'Knowledge & memory' })).toBeInTheDocument()
    expect(await screen.findByText('budget-method.pdf')).toBeInTheDocument()
    expect(await screen.findByText('Prefers short answers')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument()
  })

  it('shows the tools tab, filters and saves the selection', async () => {
    const { user } = renderAt('/agents/a1?tab=tools')
    expect(await screen.findByRole('heading', { name: 'Tools' })).toBeInTheDocument()
    expect(await screen.findByTestId('tools-enabled-count')).toHaveTextContent('1 of 2 enabled')
    expect(screen.getByRole('textbox', { name: 'Filter tools' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enable all' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(api.setTools).toHaveBeenCalledWith('a1', [
        { server: 'securo', tool_name: 'list_accounts', enabled: true },
        { server: 'securo', tool_name: 'list_budgets', enabled: true },
      ]),
    )
  })

  it('opens a routine report from the notification deep link and asks about it in a thread', async () => {
    api.routines.list.mockResolvedValue([routine({
      last_run: {
        id: 'run1', status: 'reported', trigger: 'schedule', report_title: 'Monthly report',
        error: null, reason: null, conversation_id: 'c1',
        created_at: '2026-12-03T12:00:00Z', started_at: '2026-12-03T12:00:00Z',
        finished_at: '2026-12-03T12:01:00Z', duration_ms: 60000, proposal_count: 0,
      },
    })])
    api.routines.run.mockResolvedValue({
      id: 'run1', routine_id: 'r1', status: 'reported', trigger: 'schedule', report_title: 'Monthly report',
      report: 'You saved **R$ 40** this month.', error: null, reason: null, conversation_id: 'c1',
      created_at: '2026-12-03T12:00:00Z', started_at: '2026-12-03T12:00:00Z',
      finished_at: '2026-12-03T12:01:00Z', duration_ms: 60000, proposal_count: 0, proposals: [],
    })
    const { user } = renderAt('/agents/a1?tab=routines&run=run1')
    const dialog = await screen.findByTestId('routine-report')
    expect(await within(dialog).findByText('Monthly report')).toBeInTheDocument()
    expect(await within(dialog).findByText('R$ 40')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Ask about this' }))
    expect(await screen.findByTestId('location')).toHaveTextContent('/assistant?thread=c1')
  })

  it('says when the agent does not exist and offers a way back', async () => {
    api.get.mockRejectedValue(new Error('404'))
    renderAt('/agents/missing')
    expect((await screen.findAllByText('Agent not found.')).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Back to agents' })).toHaveAttribute('href', '/agents')
  })
})
