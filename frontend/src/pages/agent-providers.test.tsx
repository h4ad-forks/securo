import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import type { Agent, LlmConnection, McpServer } from '@/lib/api'

const api = vi.hoisted(() => ({
  agents: {
    connections: {
      list: vi.fn(),
      test: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
    list: vi.fn(),
    voiceInput: {
      status: vi.fn(),
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
    },
    mcpServers: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      check: vi.fn(),
    },
    mcpTokens: { create: vi.fn() },
    info: vi.fn(),
  },
  documentAi: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
  },
}))
const workspace = vi.hoisted(() => ({
  canWrite: true,
  canManage: true,
  current: { name: 'Personal' } as { name: string } | null,
}))
const flags = vi.hoisted(() => ({
  voiceInputEnabled: true,
  pluginsEnabled: true,
}))

vi.mock('@/lib/api', () => api)
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => workspace }))
vi.mock('@/hooks/use-feature-flags', () => ({ useFeatureFlags: () => flags }))
vi.mock('@/hooks/use-plugin-icons', () => ({ usePluginIcons: () => new Map() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import AgentProvidersPage from './agent-providers'

const connection = (over: Partial<LlmConnection> = {}): LlmConnection => ({
  id: 'c1',
  name: 'OpenAI',
  kind: 'openai',
  base_url: null,
  default_model: 'gpt-4.1-mini',
  extra: {},
  is_default: false,
  has_api_key: true,
  last_test_ok: null,
  last_test_detail: null,
  last_tested_at: null,
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  ...over,
})

const openai = connection({
  id: 'c1',
  name: 'OpenAI',
  is_default: true,
  default_model: 'gpt-4.1-mini',
  last_test_ok: true,
  last_test_detail: '2 models answered',
  last_tested_at: new Date(Date.now() - 3600_000).toISOString(),
})
const anthropic = connection({
  id: 'c2',
  name: 'Anthropic',
  kind: 'anthropic',
  default_model: 'claude-sonnet-4',
  has_api_key: true,
  last_test_ok: false,
  last_test_detail: 'Connection refused',
  last_tested_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
})
const ollama = connection({
  id: 'c3',
  name: 'Ollama',
  kind: 'ollama',
  base_url: 'http://localhost:11434',
  default_model: 'llama3.1:8b',
  has_api_key: false,
  last_test_ok: null,
})
const compatible = connection({
  id: 'c4',
  name: 'Local compatible',
  kind: 'openai_compatible',
  base_url: 'http://localhost:1234',
  default_model: 'whisper-small',
  has_api_key: false,
})

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 'a1',
  name: 'Finance assistant',
  description: 'Answers questions about your accounts.',
  system_prompt: 'You are a finance assistant.',
  icon: 'bot',
  color: '#4f46e5',
  connection_id: 'c1',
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

const finance = agent()
const budget = agent({ id: 'a2', name: 'Budget watcher', connection_id: null, is_default: false })
const tax = agent({ id: 'a3', name: 'Tax helper', connection_id: 'c2', model: 'claude-sonnet-4', is_default: false })

const mcpServer = (over: Partial<McpServer> = {}): McpServer => ({
  id: null,
  name: 'securo',
  label: 'Securo',
  source: 'builtin',
  address: '',
  enabled: true,
  ready: true,
  plugin_id: null,
  description: null,
  header_name: null,
  has_secret: false,
  fields: [],
  tool_count: 11,
  last_error: null,
  checked_at: null,
  ...over,
})
const builtin = mcpServer()
const household = mcpServer({
  id: 's2',
  name: 'household',
  label: 'Household MCP',
  source: 'manual',
  address: 'https://mcp.household.example',
  description: 'Shared accounts, bills and budgets',
  tool_count: 2,
  checked_at: new Date(Date.now() - 3600_000).toISOString(),
})

let writeText: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  workspace.canWrite = true
  workspace.canManage = true
  workspace.current = { name: 'Personal' }
  flags.voiceInputEnabled = true
  flags.pluginsEnabled = true
  writeText = vi.fn().mockResolvedValue(undefined)

  api.agents.connections.list.mockResolvedValue([openai, anthropic, ollama])
  api.agents.connections.test.mockResolvedValue({ ok: true, detail: '2 models answered' })
  api.agents.connections.create.mockResolvedValue(connection({ id: 'c-new', name: 'Local engine', kind: 'ollama' }))
  api.agents.connections.update.mockResolvedValue(openai)
  api.agents.connections.remove.mockResolvedValue(undefined)
  api.agents.list.mockResolvedValue([finance, budget, tax])
  api.agents.voiceInput.status.mockResolvedValue({
    enabled: true,
    connection_name: 'OpenAI',
    model: 'whisper-1',
  })
  api.agents.voiceInput.getSettings.mockResolvedValue({ connection_id: 'c1', model: 'whisper-1' })
  api.agents.voiceInput.updateSettings.mockResolvedValue({ connection_id: null, model: null })
  api.agents.mcpServers.list.mockResolvedValue([builtin, household])
  api.agents.mcpServers.create.mockResolvedValue(
    mcpServer({ id: 's3', name: 'web-tools', label: 'Web tools', source: 'manual', address: 'https://tools.example' }),
  )
  api.agents.mcpServers.update.mockResolvedValue(household)
  api.agents.mcpServers.remove.mockResolvedValue(undefined)
  api.agents.mcpServers.check.mockResolvedValue({
    server: household,
    tools: [{ name: 'web_search', description: 'Search the web' }],
  })
  api.agents.mcpTokens.create.mockResolvedValue({
    token: 'secret-token-123',
    expires_in_seconds: 30 * 86400,
    expires_in_days: 30,
  })
  api.agents.info.mockResolvedValue({
    enabled: true,
    providers: ['openai'],
    embedding_dim: 512,
    default_top_n: 5,
    default_similarity_threshold: 0.75,
    extra_mcp_servers_configured: false,
    mcp_external_ttl_days: 30,
    external_mcp_url: 'https://finance.example/mcp',
  })
  api.documentAi.getSettings.mockResolvedValue({ connection_id: 'c2', model: null, vision: 'auto' })
  api.documentAi.updateSettings.mockResolvedValue({ connection_id: null, model: null, vision: 'auto' })
})

describe('AgentProvidersPage', () => {
  it('renders the providers, voice input, MCP servers, external access and glance counts', async () => {
    renderWithProviders(<AgentProvidersPage />)

    expect(await screen.findByRole('heading', { name: 'AI providers' })).toBeInTheDocument()
    expect(screen.getByText('Model connections, voice input and MCP servers available to your agents.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Assistant' })).toHaveAttribute('href', '/assistant')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByText('AI providers')).toHaveAttribute('aria-current', 'page')

    const openaiRow = await screen.findByTestId('provider-row-c1')
    expect(openaiRow).toHaveTextContent('OpenAI')
    expect(openaiRow).toHaveTextContent('Default')
    expect(openaiRow).toHaveTextContent('Connected')
    expect(openaiRow).toHaveTextContent('Last checked 1h ago')
    expect(openaiRow).toHaveTextContent('Used by Finance assistant, Budget watcher')
    const openaiCaps = within(openaiRow).getByTestId('provider-capabilities')
    expect(openaiCaps).toHaveTextContent('Chat')
    expect(openaiCaps).toHaveTextContent('gpt-4.1-mini')
    expect(openaiCaps).toHaveTextContent('Voice')
    expect(openaiCaps).toHaveTextContent('whisper-1')

    const anthropicRow = screen.getByTestId('provider-row-c2')
    expect(anthropicRow).toHaveTextContent('Unreachable')
    expect(anthropicRow).toHaveTextContent('Connection refused')
    expect(anthropicRow).toHaveTextContent('Used by Tax helper')
    expect(within(anthropicRow).getByTestId('provider-capabilities')).toHaveTextContent('claude-sonnet-4')
    expect(within(anthropicRow).getByRole('button', { name: 'Stop reading documents' })).toBeInTheDocument()

    const ollamaRow = screen.getByTestId('provider-row-c3')
    expect(ollamaRow).toHaveTextContent('Not tested')
    expect(ollamaRow).toHaveTextContent('http://localhost:11434')
    expect(ollamaRow).toHaveTextContent('Not used by any agent yet')

    const voice = screen.getByTestId('voice-input-section')
    expect(voice).toHaveTextContent('On · OpenAI whisper-1')
    expect(voice).toHaveTextContent('Recordings are never stored.')

    expect(screen.getByTestId('mcp-server-securo')).toHaveTextContent('Built-in Securo MCP')
    expect(screen.getByTestId('mcp-server-securo')).toHaveTextContent('11 tools')
    expect(screen.getByTestId('mcp-server-household')).toHaveTextContent('Household MCP')
    expect(screen.getByTestId('mcp-server-household')).toHaveTextContent('Ready')
    expect(screen.getByTestId('mcp-server-household')).toHaveTextContent('2 tools')

    const external = screen.getByTestId('external-access')
    expect(external).toHaveTextContent('https://finance.example/mcp')
    expect(external).toHaveTextContent('Shown once')
    expect(external).toHaveTextContent('Tokens expire in 30 days and are scoped to your user.')
    expect(screen.getByRole('button', { name: 'Generate token' })).toBeInTheDocument()

    const glance = screen.getByTestId('at-a-glance')
    expect(within(glance).getByTestId('glance-providers')).toHaveTextContent('3')
    expect(within(glance).getByTestId('glance-mcpReady')).toHaveTextContent('2')
    expect(within(glance).getByTestId('glance-toolsAvailable')).toHaveTextContent('13')
    expect(within(glance).getByTestId('glance-voiceConnections')).toHaveTextContent('1')
    expect(screen.getByRole('link', { name: /Manage agents/ })).toHaveAttribute('href', '/agents')

    expect(api.agents.voiceInput.getSettings).toHaveBeenCalledTimes(1)
    expect(api.documentAi.getSettings).toHaveBeenCalledTimes(1)
  })

  it('tests a provider, shows the checking state, and refreshes its persisted status', async () => {
    const untested = connection({ id: 'c1', name: 'OpenAI', last_test_ok: null })
    const tested = connection({
      id: 'c1',
      name: 'OpenAI',
      last_test_ok: true,
      last_test_detail: '2 models answered',
      last_tested_at: new Date().toISOString(),
    })
    api.agents.connections.list.mockReset()
    api.agents.connections.list.mockResolvedValueOnce([untested]).mockResolvedValue([tested])
    let resolveTest!: (value: { ok: boolean; detail: string }) => void
    api.agents.connections.test.mockReturnValue(
      new Promise((resolve) => {
        resolveTest = resolve
      }),
    )

    renderWithProviders(<AgentProvidersPage />)
    const row = await screen.findByTestId('provider-row-c1')
    expect(row).toHaveTextContent('Not tested')
    fireEvent.click(within(row).getByRole('button', { name: 'Test: OpenAI' }))
    const testing = await within(row).findByRole('button', { name: 'Test: OpenAI' })
    expect(testing).toBeDisabled()
    expect(testing).toHaveTextContent('Testing…')
    resolveTest({ ok: true, detail: '2 models answered' })
    await waitFor(() => expect(api.agents.connections.test).toHaveBeenCalledWith('c1'))
    await waitFor(() => expect(api.agents.connections.list).toHaveBeenCalledTimes(2))
    expect(await within(row).findByText('Connected')).toBeInTheDocument()
  })

  it('adds a provider from the page header and edits one from its row', async () => {
    const { user } = renderWithProviders(<AgentProvidersPage />)
    await screen.findByTestId('provider-row-c1')

    await user.click(screen.getAllByRole('button', { name: 'Add provider' })[0])
    const createDialog = await screen.findByRole('dialog')
    expect(within(createDialog).getByText('New AI provider')).toBeInTheDocument()
    await user.type(within(createDialog).getByLabelText('Name'), 'Local engine')
    await user.click(within(createDialog).getByRole('button', { name: 'Create' }))
    await waitFor(() =>
      expect(api.agents.connections.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Local engine',
          kind: 'ollama',
          base_url: null,
          default_model: null,
          is_default: false,
          api_key: null,
        }),
      ),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const row = screen.getByTestId('provider-row-c1')
    await user.click(within(row).getByRole('button', { name: 'Edit OpenAI provider' }))
    const editDialog = await screen.findByRole('dialog')
    expect(within(editDialog).getByText('Edit AI provider')).toBeInTheDocument()
    const nameInput = within(editDialog).getByLabelText('Name')
    expect(nameInput).toHaveValue('OpenAI')
    await user.clear(nameInput)
    await user.type(nameInput, 'OpenAI renamed')
    await user.click(within(editDialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.agents.connections.update).toHaveBeenCalledWith(
        'c1',
        expect.objectContaining({ name: 'OpenAI renamed', is_default: true, default_model: 'gpt-4.1-mini' }),
      ),
    )
  })

  it('sets a provider as default, then deletes one after confirmation', async () => {
    const { user } = renderWithProviders(<AgentProvidersPage />)
    await screen.findByTestId('provider-row-c1')

    const anthropicRow = screen.getByTestId('provider-row-c2')
    await user.click(within(anthropicRow).getByRole('button', { name: 'More actions for Anthropic' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Set as default' }))
    await waitFor(() =>
      expect(api.agents.connections.update).toHaveBeenCalledWith('c2', { is_default: true }),
    )

    const ollamaRow = screen.getByTestId('provider-row-c3')
    await user.click(within(ollamaRow).getByRole('button', { name: 'More actions for Ollama' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete provider' }))
    const confirm = await screen.findByRole('dialog')
    expect(within(confirm).getByText('Delete Ollama?')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Delete provider' }))
    await waitFor(() => expect(api.agents.connections.remove).toHaveBeenCalledWith('c3'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('toggles document reading on and off for a provider', async () => {
    renderWithProviders(<AgentProvidersPage />)
    const openaiRow = await screen.findByTestId('provider-row-c1')
    const anthropicRow = screen.getByTestId('provider-row-c2')

    fireEvent.click(within(openaiRow).getByRole('button', { name: 'Use for document reading' }))
    await waitFor(() =>
      expect(api.documentAi.updateSettings).toHaveBeenCalledWith({
        connection_id: 'c1',
        model: null,
        vision: 'auto',
      }),
    )

    fireEvent.click(within(anthropicRow).getByRole('button', { name: 'Stop reading documents' }))
    await waitFor(() =>
      expect(api.documentAi.updateSettings).toHaveBeenCalledWith({
        connection_id: null,
        model: null,
        vision: 'auto',
      }),
    )
  })

  it('turns voice input off, and turning it on asks for the transcription model first', async () => {
    const { user, unmount } = renderWithProviders(<AgentProvidersPage />)
    await screen.findByTestId('provider-row-c1')
    const voice = screen.getByTestId('voice-input-section')
    expect(voice).toHaveTextContent('On · OpenAI whisper-1')

    await user.click(within(voice).getByRole('switch', { name: 'Voice input' }))
    await waitFor(() =>
      expect(api.agents.voiceInput.updateSettings).toHaveBeenCalledWith({ connection_id: null, model: null }),
    )
    unmount()

    api.agents.voiceInput.status.mockResolvedValue({ enabled: false, connection_name: null, model: null })
    api.agents.voiceInput.getSettings.mockResolvedValue({ connection_id: null, model: null })
    api.agents.voiceInput.updateSettings.mockClear()
    const second = renderWithProviders(<AgentProvidersPage />)
    await screen.findByTestId('provider-row-c1')
    const offVoice = screen.getByTestId('voice-input-section')
    expect(offVoice).toHaveTextContent('Off')
    await second.user.click(within(offVoice).getByRole('switch', { name: 'Voice input' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Use OpenAI for voice input')).toBeInTheDocument()
    const modelInput = within(dialog).getByLabelText('Transcription model')
    expect(modelInput).toHaveValue('whisper-1')
    fireEvent.change(modelInput, { target: { value: 'whisper-large' } })
    await second.user.click(within(dialog).getByRole('button', { name: 'Use for voice input' }))
    await waitFor(() =>
      expect(api.agents.voiceInput.updateSettings).toHaveBeenCalledWith({
        connection_id: 'c1',
        model: 'whisper-large',
      }),
    )
  })

  it('changes the voice provider from the Change menu', async () => {
    api.agents.connections.list.mockResolvedValue([openai, compatible])
    api.agents.voiceInput.status.mockResolvedValue({ enabled: false, connection_name: null, model: null })
    api.agents.voiceInput.getSettings.mockResolvedValue({ connection_id: null, model: null })
    const { user } = renderWithProviders(<AgentProvidersPage />)
    await screen.findByTestId('provider-row-c1')
    const voice = screen.getByTestId('voice-input-section')
    await user.click(within(voice).getByRole('button', { name: 'Change' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Use Local compatible for voice input' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Use Local compatible for voice input')).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Use for voice input' })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Transcription model'), {
      target: { value: 'Systran/faster-whisper-small' },
    })
    await user.click(confirm)
    await waitFor(() =>
      expect(api.agents.voiceInput.updateSettings).toHaveBeenCalledWith({
        connection_id: 'c4',
        model: 'Systran/faster-whisper-small',
      }),
    )
  })

  it('adds and checks an MCP server and shows the found tools', async () => {
    const { user } = renderWithProviders(<AgentProvidersPage />)
    const row = await screen.findByTestId('mcp-server-household')
    await user.click(within(row).getByRole('button', { name: 'Check' }))
    await waitFor(() => expect(api.agents.mcpServers.check).toHaveBeenCalledWith('s2'))
    expect(await within(row).findByTestId('mcp-server-tools')).toHaveTextContent('web_search')

    await user.click(screen.getByRole('button', { name: 'Add MCP server' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Web tools')
    await user.type(within(dialog).getByLabelText('Address'), 'https://tools.example/mcp')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.agents.mcpServers.create).toHaveBeenCalledWith({
        label: 'Web tools',
        url: 'https://tools.example/mcp',
        header_name: undefined,
        header_value: undefined,
      }),
    )
  })

  it('generates a token once, keeps it masked, and copies it', async () => {
    const { container } = renderWithProviders(<AgentProvidersPage />)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    expect(container).toBeTruthy()
    const external = await screen.findByTestId('external-access')
    fireEvent.click(await within(external).findByRole('button', { name: 'Generate token' }))
    expect(await within(external).findByRole('button', { name: 'Copy token' })).toBeInTheDocument()
    expect(api.agents.mcpTokens.create).toHaveBeenCalledTimes(1)
    expect(external.textContent).not.toContain('secret-token-123')
    expect(within(external).getByText(/Copy the token now/)).toBeInTheDocument()
    fireEvent.click(within(external).getByRole('button', { name: 'Copy token' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('secret-token-123'))
  })

  it('shows a quiet empty model providers state and disables voice without a voice provider', async () => {
    api.agents.connections.list.mockResolvedValue([])
    api.agents.list.mockResolvedValue([])
    api.agents.voiceInput.status.mockResolvedValue({ enabled: false, connection_name: null, model: null })
    api.agents.voiceInput.getSettings.mockResolvedValue({ connection_id: null, model: null })
    api.agents.mcpServers.list.mockResolvedValue([mcpServer({ tool_count: null })])
    api.documentAi.getSettings.mockResolvedValue({ connection_id: null, model: null, vision: 'auto' })
    const { user } = renderWithProviders(<AgentProvidersPage />)

    const emptyText = await screen.findByText('No model providers yet. Add one so agents can answer.')
    expect(screen.getAllByRole('button', { name: 'Add provider' })).toHaveLength(2)
    await user.click(within(emptyText.parentElement!).getByRole('button', { name: 'Add provider' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('New AI provider')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    const voice = screen.getByTestId('voice-input-section')
    expect(voice).toHaveTextContent('Off')
    expect(within(voice).getByRole('switch', { name: 'Voice input' })).toBeDisabled()

    expect(screen.getByTestId('mcp-server-securo')).toHaveTextContent('Built-in Securo MCP')
    const glance = screen.getByTestId('at-a-glance')
    expect(within(glance).getByTestId('glance-providers')).toHaveTextContent('0')
    expect(within(glance).getByTestId('glance-mcpReady')).toHaveTextContent('1')
    expect(within(glance).getByTestId('glance-toolsAvailable')).toHaveTextContent('0')
    expect(within(glance).getByTestId('glance-voiceConnections')).toHaveTextContent('0')
  })

  it('shows the resolved transcription model, never the chat default model', async () => {
    api.agents.voiceInput.getSettings.mockResolvedValue({ connection_id: 'c1', model: null })
    api.agents.voiceInput.status.mockResolvedValue({
      enabled: true,
      connection_name: 'OpenAI',
      model: 'whisper-1',
    })
    renderWithProviders(<AgentProvidersPage />)
    const voice = await screen.findByTestId('voice-input-section')
    expect(await within(voice).findByText('On · OpenAI whisper-1')).toBeInTheDocument()
    expect(voice).not.toHaveTextContent('gpt-4.1-mini')
    const openaiRow = await screen.findByTestId('provider-row-c1')
    expect(await within(openaiRow).findByTestId('provider-capabilities')).toHaveTextContent('whisper-1')
  })

  it('shows read-only status to a viewer without write controls', async () => {
    workspace.canWrite = false
    workspace.canManage = false
    renderWithProviders(<AgentProvidersPage />)

    const openaiRow = await screen.findByTestId('provider-row-c1')
    expect(screen.queryByRole('button', { name: 'Add provider' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit OpenAI provider' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More actions for OpenAI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /document reading/ })).not.toBeInTheDocument()
    expect(within(openaiRow).queryByRole('button', { name: /Test/ })).not.toBeInTheDocument()

    const voice = screen.getByTestId('voice-input-section')
    expect(voice).toHaveTextContent('On · OpenAI whisper-1')
    expect(within(voice).queryByRole('switch')).not.toBeInTheDocument()
    expect(within(voice).queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
    expect(api.agents.voiceInput.getSettings).not.toHaveBeenCalled()
    expect(api.documentAi.getSettings).not.toHaveBeenCalled()

    expect(screen.queryByRole('button', { name: 'Add MCP server' })).not.toBeInTheDocument()
    expect(within(screen.getByTestId('mcp-server-household')).queryByRole('button', { name: 'Check' })).not.toBeInTheDocument()
    expect(within(screen.getByTestId('mcp-server-household')).queryByRole('switch')).not.toBeInTheDocument()

    const external = screen.getByTestId('external-access')
    expect(within(external).getByRole('button', { name: 'Copy endpoint URL' })).toBeInTheDocument()
    expect(within(external).queryByRole('button', { name: 'Generate token' })).not.toBeInTheDocument()
    expect(within(external).getByText('A workspace editor or owner can generate a token.')).toBeInTheDocument()
  })

  it('handles unavailable data quietly: no voice flag, failed providers, failed info and failed MCP', async () => {
    flags.voiceInputEnabled = false
    api.agents.connections.list.mockRejectedValue(new Error('providers down'))
    api.agents.info.mockRejectedValue(new Error('info down'))
    api.agents.mcpServers.list.mockRejectedValue(new Error('mcp down'))
    renderWithProviders(<AgentProvidersPage />)

    expect(await screen.findByText("Couldn't load your AI providers.")).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByTestId('voice-input-section')).not.toBeInTheDocument()
    expect(
      await screen.findByText("External access settings aren't available right now."),
    ).toBeInTheDocument()
    expect(await screen.findByText("Couldn't load the MCP servers.")).toBeInTheDocument()
    const glance = screen.getByTestId('at-a-glance')
    expect(within(glance).getByTestId('glance-voiceConnections')).toHaveTextContent('0')
  })
})
