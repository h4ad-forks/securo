import { renderWithProviders } from '@/test/utils'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import AgentsListPage from '@/pages/agents-list'
import { AGENT_TEMPLATES } from '@/lib/agent-templates'
import { AgentFormDialog } from '@/components/agents/agent-form-dialog'

const api = vi.hoisted(() => ({
  info: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  setTools: vi.fn(),
  connections: { list: vi.fn() },
  conversations: { list: vi.fn() },
}))
const role = vi.hoisted(() => ({ canWrite: true }))

vi.mock('@/lib/api', () => ({ agents: api }))
vi.mock('@/contexts/workspace-context', () => ({
  useWorkspace: () => ({ canWrite: role.canWrite, current: { name: 'Personal' } }),
}))

const CONN_A = { id: 'conn-1', name: '1188 Conn A', is_default: false }
const CONN_B = { id: 'conn-2', name: '1188 Conn B', is_default: true }

function agentStub(id: string, name: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    name,
    description: null,
    system_prompt: '',
    icon: 'bot',
    color: '#64748b',
    connection_id: null,
    provider: null,
    model: null,
    temperature: 0.4,
    max_history_messages: 20,
    top_n: 5,
    similarity_threshold: 0.75,
    extra: {},
    auto_context: true,
    is_archived: false,
    is_default: false,
    conversation_count: 0,
    knowledge_count: 0,
    created_at: '2026-10-24T00:00:00Z',
    updated_at: '2026-10-24T00:00:00Z',
    ...over,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  role.canWrite = true
  api.info.mockResolvedValue({
    enabled: true,
    providers: ['openai'],
    embedding_dim: 512,
    default_top_n: 5,
    default_similarity_threshold: 0.75,
  })
  api.list.mockResolvedValue([])
  api.create.mockResolvedValue(agentStub('agent-new', 'New agent'))
  api.update.mockResolvedValue(agentStub('a1', 'Finance assistant'))
  api.remove.mockResolvedValue(undefined)
  api.setTools.mockResolvedValue(undefined)
  api.conversations.list.mockResolvedValue([])
})

describe('agents page templates', () => {
  it('shows every built-in template card', async () => {
    api.connections.list.mockResolvedValue([CONN_A])
    renderWithProviders(<AgentsListPage />)
    expect(await screen.findByText('Savings advisor')).toBeInTheDocument()
    expect(await screen.findByText('Monthly review')).toBeInTheDocument()
    expect(await screen.findByText('Budget watcher')).toBeInTheDocument()
    expect(await screen.findByText('Recurring auditor')).toBeInTheDocument()
    const templateButtons = screen.getAllByRole('button', { name: /Use template/ })
    expect(templateButtons).toHaveLength(AGENT_TEMPLATES.length)
    expect(templateButtons[0]).toHaveAccessibleName('Use template: Savings advisor')
  })

  it('creates the agent in one click using the default connection and the template tools', async () => {
    api.connections.list.mockResolvedValue([CONN_A, CONN_B])
    const user = userEvent.setup()
    renderWithProviders(<AgentsListPage />)
    await screen.findByText('Savings advisor')
    const createButtons = screen.getAllByRole('button', { name: /Use template/ })
    expect(createButtons).toHaveLength(AGENT_TEMPLATES.length)
    await user.click(createButtons[0])
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    const payload = api.create.mock.calls[0][0] as Record<string, unknown>
    expect(payload.name).toBe('Savings advisor')
    expect(payload.connection_id).toBe('conn-2')
    expect(payload.system_prompt).toContain('savings advisor')
    expect(payload.auto_context).toBe(true)
    // The tool scope is part of the create call, never a second request
    // that could fail and leave the agent with every tool allowed.
    const items = payload.tools as { server: string; tool_name: string; enabled: boolean }[]
    expect(items).toContainEqual({ server: 'securo', tool_name: 'propose_create_budget', enabled: true })
    expect(items).toHaveLength(AGENT_TEMPLATES[0].tools.length)
    expect(api.setTools).not.toHaveBeenCalled()
  })

  it('leaves no agent behind when the one-click creation fails', async () => {
    api.connections.list.mockResolvedValue([CONN_A])
    api.create.mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    renderWithProviders(<AgentsListPage />)
    await screen.findByText('Savings advisor')
    await user.click(screen.getAllByRole('button', { name: /Use template/ })[0])
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    // A single request carries the agent and its tools: when it fails there
    // is nothing to follow up with, and no separate tool call is attempted.
    expect(api.setTools).not.toHaveBeenCalled()
    expect(api.list).toHaveBeenCalledTimes(1)
  })

  it('opens the form prefilled when no AI provider connection exists yet', async () => {
    api.connections.list.mockResolvedValue([])
    const user = userEvent.setup()
    renderWithProviders(<AgentsListPage />)
    await screen.findByText('Savings advisor')
    await user.click(screen.getAllByRole('button', { name: /Use template/ })[0])
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByDisplayValue('Savings advisor')).toBeInTheDocument()
    // testing-library normalizes the element value but not the expected
    // string, so collapse the prompt's whitespace to match.
    const promptNormalized = AGENT_TEMPLATES[0].systemPrompt.replace(/\s+/g, ' ').trim()
    expect(await within(dialog).findByDisplayValue(promptNormalized)).toBeInTheDocument()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('applies the template tools when the agent is created from the prefilled form', async () => {
    api.connections.list.mockResolvedValue([CONN_A])
    const user = userEvent.setup()
    renderWithProviders(
      <AgentFormDialog open onOpenChange={() => {}} providers={['openai']} preset={AGENT_TEMPLATES[2]} />,
    )
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByDisplayValue('Budget watcher')).toBeInTheDocument()
    const submit = within(dialog).getByRole('button', { name: 'Create' })
    await waitFor(() => expect(submit).toBeEnabled())
    await user.click(submit)
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    const payload = api.create.mock.calls[0][0] as { tools: { tool_name: string }[] }
    expect(payload.tools.map((i) => i.tool_name)).toEqual(AGENT_TEMPLATES[2].tools)
    expect(api.setTools).not.toHaveBeenCalled()
  })
})

describe('agents directory', () => {
  const finance = agentStub('a1', 'Finance assistant', {
    description: 'Answers questions about your accounts and budgets.',
    connection_id: 'conn-1',
    is_default: true,
    conversation_count: 3,
    knowledge_count: 2,
  })
  const watcher = agentStub('a2', 'Budget watcher', {
    description: 'Watches budgets close to the limit.',
    connection_id: 'conn-1',
    conversation_count: 1,
  })

  beforeEach(() => {
    api.connections.list.mockResolvedValue([
      { id: 'conn-1', name: 'OpenAI', kind: 'openai', default_model: 'gpt-4.1-mini', is_default: true },
    ])
    api.conversations.list.mockResolvedValue([
      { id: 'c1', agent_id: 'a1', channel: 'web', title: 'Dining', created_at: '2026-10-24T00:00:00Z', updated_at: '2026-10-24T12:00:00Z' },
    ])
  })

  it('renders the page header, rows with counts and status, and the row links', async () => {
    api.list.mockResolvedValue([finance, watcher])
    renderWithProviders(<AgentsListPage />)

    expect(screen.getByRole('heading', { name: 'Your agents' })).toBeInTheDocument()
    const providerLinks = screen.getAllByRole('link', { name: 'AI providers' })
    expect(providerLinks.some((link) => link.getAttribute('href') === '/agents/providers')).toBe(true)
    expect(screen.getByRole('link', { name: /Back to Assistant/ })).toHaveAttribute('href', '/assistant')
    expect(screen.getByRole('link', { name: 'Open Assistant' })).toHaveAttribute('href', '/assistant')

    const row = await screen.findByTestId('agent-row-a1')
    expect(row).toHaveTextContent('Finance assistant')
    expect(row).toHaveTextContent('Default')
    expect(row).toHaveTextContent('Answers questions about your accounts and budgets.')
    expect(row).toHaveTextContent('OpenAI · gpt-4.1-mini')
    expect(row).toHaveTextContent('3 threads')
    expect(row).toHaveTextContent('2 files')
    expect(row).toHaveTextContent('Answered')
    expect(within(row).getByRole('link', { name: /Open chat with Finance assistant/ })).toHaveAttribute(
      'href',
      '/assistant?agent=a1',
    )
    expect(within(row).getByRole('link', { name: /Settings for Finance assistant/ })).toHaveAttribute(
      'href',
      '/agents/a1',
    )
    expect(within(row).getByRole('switch', { name: 'Default for Finance assistant' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    const second = screen.getByTestId('agent-row-a2')
    expect(second).toHaveTextContent('1 thread')
    expect(second).toHaveTextContent('0 files')
    expect(second).toHaveTextContent('Active')
  })

  it('makes another agent the default and refreshes the agents queries', async () => {
    api.list.mockResolvedValue([finance, watcher])
    const { queryClient, user } = renderWithProviders(<AgentsListPage />)
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const row = await screen.findByTestId('agent-row-a2')
    await user.click(within(row).getByRole('switch', { name: 'Default for Budget watcher' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('a2', { is_default: true }))
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['agents'] })
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['agents-default'] })
    })
  })

  it('marks an agent with no conversations as having no threads yet', async () => {
    api.list.mockResolvedValue([agentStub('a3', 'Quiet helper')])
    renderWithProviders(<AgentsListPage />)
    const row = await screen.findByTestId('agent-row-a3')
    expect(row).toHaveTextContent('No threads yet')
    expect(row).toHaveTextContent('0 threads')
  })

  it('edits an agent from the overflow and deletes it after confirming', async () => {
    api.list.mockResolvedValue([finance, watcher])
    const { user } = renderWithProviders(<AgentsListPage />)
    const row = await screen.findByTestId('agent-row-a2')

    await user.click(within(row).getByRole('button', { name: 'More actions for Budget watcher' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit agent' }))
    const editDialog = await screen.findByRole('dialog')
    expect(await within(editDialog).findByDisplayValue('Budget watcher')).toBeInTheDocument()
    expect(within(editDialog).getByDisplayValue('Watches budgets close to the limit.')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(within(row).getByRole('button', { name: 'More actions for Budget watcher' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete agent' }))
    const confirm = await screen.findByRole('dialog')
    expect(within(confirm).getByText('Delete Budget watcher?')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Delete agent' }))
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('a2'))
  })

  it('keeps templates and shows one quiet line with Create agent when there are no agents', async () => {
    api.connections.list.mockResolvedValue([CONN_A])
    api.list.mockResolvedValue([])
    renderWithProviders(<AgentsListPage />)

    expect(await screen.findByText('Savings advisor')).toBeInTheDocument()
    expect(await screen.findByText(/No agents yet/)).toBeInTheDocument()
    expect(screen.queryByTestId(/agent-row-/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('New agent')
  })

  it('lets a viewer see agents and open chat without write controls', async () => {
    role.canWrite = false
    api.list.mockResolvedValue([finance])
    renderWithProviders(<AgentsListPage />)

    const row = await screen.findByTestId('agent-row-a1')
    expect(screen.queryByRole('button', { name: 'New agent' })).not.toBeInTheDocument()
    expect(screen.queryByText('Savings advisor')).not.toBeInTheDocument()
    expect(within(row).queryByRole('switch')).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument()
    expect(within(row).getByRole('link', { name: /Open chat with Finance assistant/ })).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: /Settings for Finance assistant/ })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'AI providers' }).length).toBeGreaterThan(0)
  })

  it('says the agents could not load and retries', async () => {
    api.list.mockRejectedValueOnce(new Error('down'))
    renderWithProviders(<AgentsListPage />)
    expect(await screen.findByText("Couldn't load your agents.")).toBeInTheDocument()
    api.list.mockResolvedValue([finance])
    api.connections.list.mockResolvedValue([{ id: 'conn-1', name: 'OpenAI', is_default: true }])
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByTestId('agent-row-a1')).toBeInTheDocument()
  })
})
