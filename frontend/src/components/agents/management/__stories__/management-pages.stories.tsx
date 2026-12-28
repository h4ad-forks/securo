import type { Meta, StoryObj } from '@storybook/react-vite'
import { http, HttpResponse } from 'msw'
import { Route, Routes } from 'react-router-dom'
import AgentsListPage from '@/pages/agents-list'
import AgentDetailPage from '@/pages/agent-detail'
import AgentProvidersPage from '@/pages/agent-providers'
import type {
  Agent,
  AgentConversation,
  AgentMemoryEntry,
  AgentMemoryList,
  AgentRoutine,
  KnowledgeDoc,
  LlmConnection,
  McpServer,
} from '@/lib/api'

const isoAgo = (ms: number) => new Date(Date.now() - ms).toISOString()

const connections: LlmConnection[] = [
  {
    id: 'conn-openai',
    name: 'OpenAI',
    kind: 'openai',
    base_url: null,
    default_model: 'gpt-4.1-mini',
    extra: {},
    is_default: true,
    has_api_key: true,
    last_test_ok: true,
    last_test_detail: 'reachable (12 models)',
    last_tested_at: isoAgo(4 * 60_000),
    created_at: isoAgo(86_400_000 * 30),
    updated_at: isoAgo(86_400_000 * 2),
  },
  {
    id: 'conn-anthropic',
    name: 'Anthropic',
    kind: 'anthropic',
    base_url: null,
    default_model: 'claude-sonnet-4',
    extra: {},
    is_default: false,
    has_api_key: true,
    last_test_ok: true,
    last_test_detail: 'reachable (9 models)',
    last_tested_at: isoAgo(26 * 60_000),
    created_at: isoAgo(86_400_000 * 22),
    updated_at: isoAgo(86_400_000 * 3),
  },
  {
    id: 'conn-ollama',
    name: 'Ollama local',
    kind: 'ollama',
    base_url: 'http://host.docker.internal:11434',
    default_model: 'qwen2.5vl:7b',
    extra: {},
    is_default: false,
    has_api_key: false,
    last_test_ok: false,
    last_test_detail: 'unreachable at http://host.docker.internal:11434: connection refused',
    last_tested_at: isoAgo(12 * 60_000),
    created_at: isoAgo(86_400_000 * 8),
    updated_at: isoAgo(86_400_000),
  },
]

const financeAgent: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: 'Answers questions about your accounts, spending, budgets and goals.',
  system_prompt:
    'You are a careful personal finance assistant. Answer with the person’s numbers in BRL, cite the accounts and categories you looked at, and never invent a value.',
  icon: 'sparkles',
  color: '#4f46e5',
  connection_id: 'conn-openai',
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 6,
  similarity_threshold: 0.25,
  extra: {},
  auto_context: true,
  memory_enabled: true,
  is_archived: false,
  is_default: true,
  conversation_count: 12,
  knowledge_count: 3,
  created_at: isoAgo(86_400_000 * 30),
  updated_at: isoAgo(86_400_000),
}

const budgetAgent: Agent = {
  ...financeAgent,
  id: 'agent-budget',
  name: 'Budget watcher',
  description: 'Keeps an eye on your budgets and tells you which ones are close or over.',
  icon: 'bot',
  color: '#0369a1',
  model: 'gpt-4.1',
  is_default: false,
  conversation_count: 4,
  knowledge_count: 0,
  created_at: isoAgo(86_400_000 * 18),
}

const taxAgent: Agent = {
  ...financeAgent,
  id: 'agent-tax',
  name: 'Tax helper',
  description: 'Reads receipts and keeps your tax notes in order.',
  icon: 'book',
  color: '#047857',
  connection_id: 'conn-anthropic',
  model: 'claude-sonnet-4',
  is_default: false,
  conversation_count: 2,
  knowledge_count: 5,
  created_at: isoAgo(86_400_000 * 9),
}

const conversationLifecycle = {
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
}

const conversations: AgentConversation[] = [
  {
    ...conversationLifecycle,
    id: 'conv-1',
    agent_id: financeAgent.id,
    channel: 'web',
    title: 'Dining out in November',
    created_at: isoAgo(7_200_000),
    updated_at: isoAgo(26 * 60_000),
  },
  {
    ...conversationLifecycle,
    id: 'conv-2',
    agent_id: budgetAgent.id,
    channel: 'web',
    title: 'Budget check for December',
    created_at: isoAgo(7_200_000),
    updated_at: isoAgo(26 * 3_600_000),
  },
  {
    ...conversationLifecycle,
    id: 'conv-3',
    agent_id: taxAgent.id,
    channel: 'web',
    title: 'Receipts for the tax return',
    created_at: isoAgo(86_400_000 * 2),
    updated_at: isoAgo(86_400_000 * 2),
  },
]

const knowledgeDocs: KnowledgeDoc[] = [
  {
    id: 'doc-1',
    agent_id: financeAgent.id,
    title: 'Emergency fund policy.md',
    source: 'file',
    mime: 'text/markdown',
    size_bytes: 4_812,
    status: 'ready',
    error: null,
    chunk_count: 3,
    pinned: true,
    created_at: isoAgo(86_400_000 * 12),
    updated_at: isoAgo(86_400_000 * 12),
  },
  {
    id: 'doc-2',
    agent_id: financeAgent.id,
    title: 'Dining budget rules.pdf',
    source: 'file',
    mime: 'application/pdf',
    size_bytes: 184_320,
    status: 'ready',
    error: null,
    chunk_count: 14,
    pinned: false,
    created_at: isoAgo(86_400_000 * 4),
    updated_at: isoAgo(86_400_000 * 4),
  },
  {
    id: 'doc-3',
    agent_id: financeAgent.id,
    title: 'December receipts.pdf',
    source: 'file',
    mime: 'application/pdf',
    size_bytes: 91_240,
    status: 'processing',
    error: null,
    chunk_count: 0,
    pinned: false,
    created_at: isoAgo(600_000),
    updated_at: isoAgo(600_000),
  },
]

const memoryEntry = (
  id: string,
  scope: AgentMemoryEntry['scope'],
  content: string,
  agentOnly = false,
): AgentMemoryEntry => ({
  id,
  scope,
  agent_only: agentOnly,
  content,
  source: 'agent',
  created_at: isoAgo(86_400_000 * 3),
  updated_at: isoAgo(86_400_000 * 3),
})

const memory: AgentMemoryList = {
  enabled: true,
  general: [
    memoryEntry('mem-1', 'person', 'Alex prefers answers in BRL with two decimal places.'),
    memoryEntry('mem-2', 'person', 'The household budget is split with one partner.'),
  ],
  mine: [
    memoryEntry('mem-3', 'general', 'Dining out is usually the most volatile category.', true),
    memoryEntry('mem-4', 'person', 'The December goal is to keep dining under R$ 900.'),
  ],
  can_edit_general: true,
  mine_used: 3,
  general_used: 3,
  max_entries: 100,
  max_chars: 2000,
}

const tools = {
  servers: [{ name: 'securo' }, { name: 'household' }],
  tools: [
    { server: 'securo', name: 'list_transactions', description: 'List transactions with filters for date, account and category.', is_proposal: false, enabled: true },
    { server: 'securo', name: 'get_accounts', description: 'Show accounts and their current balances.', is_proposal: false, enabled: true },
    { server: 'securo', name: 'list_budgets', description: 'List monthly budgets and actual spending.', is_proposal: false, enabled: true },
    { server: 'securo', name: 'propose_create_budget', description: 'Prepare a new monthly budget for review.', is_proposal: true, enabled: true },
    { server: 'securo', name: 'propose_update_transaction', description: 'Prepare a transaction edit for review.', is_proposal: true, enabled: true },
    { server: 'household', name: 'list_members', description: 'List the members of the shared household.', is_proposal: false, enabled: true },
    { server: 'household', name: 'get_chores', description: 'Read the shared chore list.', is_proposal: false, enabled: true },
    { server: 'household', name: 'list_suppliers', description: 'Read the household supplier list.', is_proposal: false, enabled: false },
  ],
  unreachable: [],
}

const routines: AgentRoutine[] = [
  {
    id: 'routine-1',
    agent_id: financeAgent.id,
    name: 'Monthly review',
    instructions: 'Summarize the month, compare spending with the budget, and call out the three biggest changes.',
    kind: 'agent',
    trigger: { kind: 'schedule' },
    approval: 'ask',
    schedule: { frequency: 'monthly', day: 1, time: '09:00' },
    notify: 'new',
    active: true,
    paused_reason: null,
    next_run_at: '2027-01-01T12:00:00Z',
    last_run_at: isoAgo(86_400_000 * 26),
    created_by: 'user-story',
    mine: true,
    can_manage: true,
    last_run: {
      id: 'run-1',
      status: 'reported',
      trigger: 'schedule',
      report_title: 'December in review: dining was R$ 142 over plan',
      error: null,
      reason: null,
      conversation_id: 'conv-1',
      created_at: isoAgo(86_400_000 * 26),
      started_at: isoAgo(86_400_000 * 26),
      finished_at: isoAgo(86_400_000 * 26),
      duration_ms: 18000,
      proposal_count: 2,
    },
  },
  {
    id: 'routine-2',
    agent_id: financeAgent.id,
    name: 'Budget watch',
    instructions: 'Check whether any budget is close to its limit and stay quiet when nothing needs attention.',
    kind: 'agent',
    trigger: { kind: 'schedule' },
    approval: 'ask',
    schedule: { frequency: 'weekly', weekdays: [1, 4], time: '08:00' },
    notify: 'new',
    active: true,
    paused_reason: null,
    next_run_at: '2026-12-28T11:00:00Z',
    last_run_at: isoAgo(86_400_000 * 5),
    created_by: 'user-story',
    mine: true,
    can_manage: true,
    last_run: {
      id: 'run-2',
      status: 'silent',
      trigger: 'schedule',
      report_title: null,
      error: null,
      reason: null,
      conversation_id: null,
      created_at: isoAgo(86_400_000 * 5),
      started_at: isoAgo(86_400_000 * 5),
      finished_at: isoAgo(86_400_000 * 5),
      duration_ms: 6000,
      proposal_count: 0,
    },
  },
  {
    id: 'routine-3',
    agent_id: financeAgent.id,
    name: 'Tax inbox check',
    instructions: 'Look through the tax inbox and list any missing receipts.',
    kind: 'agent',
    trigger: { kind: 'schedule' },
    approval: 'ask',
    schedule: { frequency: 'daily', time: '08:30' },
    notify: 'always',
    active: false,
    paused_reason: 'agent_error',
    next_run_at: null,
    last_run_at: isoAgo(86_400_000 * 29),
    created_by: 'user-story',
    mine: true,
    can_manage: true,
    last_run: {
      id: 'run-3',
      status: 'failed',
      trigger: 'schedule',
      report_title: null,
      error: 'provider unreachable',
      reason: 'agent_error',
      conversation_id: null,
      created_at: isoAgo(86_400_000 * 29),
      started_at: isoAgo(86_400_000 * 29),
      finished_at: isoAgo(86_400_000 * 29),
      duration_ms: 3000,
      proposal_count: 0,
    },
  },
]

const mcpServers: McpServer[] = [
  {
    id: null,
    name: 'securo',
    label: 'Built-in Securo MCP',
    source: 'builtin',
    address: 'http://mcp-server:8765/mcp',
    enabled: true,
    ready: true,
    plugin_id: null,
    description: 'Accounts, transactions, budgets, goals and proposals from your ledger.',
    header_name: null,
    has_secret: false,
    fields: [],
    tool_count: 11,
    last_error: null,
    checked_at: isoAgo(18 * 60_000),
  },
  {
    id: 'server-household',
    name: 'household',
    label: 'Household MCP',
    source: 'manual',
    address: 'https://household.example.ts.net/mcp',
    enabled: true,
    ready: true,
    plugin_id: null,
    description: 'Shared shopping list and household suppliers.',
    header_name: 'Authorization',
    has_secret: true,
    fields: [],
    tool_count: 4,
    last_error: null,
    checked_at: isoAgo(32 * 60_000),
  },
  {
    id: 'server-market',
    name: 'market',
    label: 'Market data',
    source: 'manual',
    address: 'https://market.example.ts.net/mcp',
    enabled: true,
    ready: false,
    plugin_id: null,
    description: 'Ticker quotes for the assets page.',
    header_name: null,
    has_secret: false,
    fields: [],
    tool_count: 3,
    last_error: 'connection refused',
    checked_at: isoAgo(9 * 60_000),
  },
]

const quotasHandler = http.get('/api/quotas/mine', () =>
  HttpResponse.json({
    enforced: true,
    info_url: null,
    above: false,
    effective_at: null,
    in_effect: false,
    sync_paused: false,
    counters: [
      { counter: 'max_assistant_messages_per_month', current: 18, maximum: 50, excess: 0 },
    ],
  }),
)

const agentsInfoHandler = http.get('/api/agents/info', () =>
  HttpResponse.json({
    enabled: true,
    providers: ['openai', 'anthropic', 'ollama', 'openai_compatible'],
    embedding_dim: 1536,
    default_top_n: 6,
    default_similarity_threshold: 0.25,
    extra_mcp_servers_configured: true,
    mcp_external_ttl_days: 30,
    external_mcp_url: 'https://securo.example.ts.net/mcp',
  }),
)

const directoryHandlers = [
  agentsInfoHandler,
  quotasHandler,
  http.get('/api/agents', () => HttpResponse.json([financeAgent, budgetAgent, taxAgent])),
  http.get('/api/agents/conversations', () => HttpResponse.json(conversations)),
]

const studioHandlers = [
  agentsInfoHandler,
  quotasHandler,
  http.get('/api/agents', () => HttpResponse.json([financeAgent, budgetAgent, taxAgent])),
  http.get('/api/agents/agent-finance', () => HttpResponse.json(financeAgent)),
  http.get('/api/agents/agent-finance/knowledge', () =>
    HttpResponse.json({ items: knowledgeDocs, total: knowledgeDocs.length }),
  ),
  http.get('/api/agents/memory', () => HttpResponse.json(memory)),
  http.get('/api/agents/agent-finance/tools', () => HttpResponse.json(tools)),
  http.get('/api/agents/routines', () => HttpResponse.json(routines)),
  http.get('/api/agents/routines/:id/runs', () =>
    HttpResponse.json(routines.map((routine) => routine.last_run).filter(Boolean)),
  ),
]

const providerHandlers = [
  agentsInfoHandler,
  quotasHandler,
  http.get('/api/info', () =>
    HttpResponse.json({
      features: {
        agents: true,
        performance_benchmarks: true,
        plugins: true,
        document_ai: true,
        voice_input: true,
        category_fallback: false,
        category_fallback_settings: false,
        managed: false,
      },
      account_management_url: null,
    }),
  ),
  http.get('/api/agents', () => HttpResponse.json([financeAgent, budgetAgent, taxAgent])),
  http.get('/api/agents/connections', () => HttpResponse.json(connections)),
  http.get('/api/agents/voice-input/status', () =>
    HttpResponse.json({ enabled: true, connection_name: 'OpenAI', model: 'whisper-1' }),
  ),
  http.get('/api/agents/voice-input/settings', () =>
    HttpResponse.json({ connection_id: 'conn-openai', model: 'whisper-1' }),
  ),
  http.get('/api/document-ai/settings', () =>
    HttpResponse.json({ connection_id: null, model: null, vision: 'auto' }),
  ),
  http.get('/api/agents/mcp-servers', () => HttpResponse.json(mcpServers)),
]

function StudioAt() {
  return (
    <Routes>
      <Route path="/agents/:id" element={<AgentDetailPage />} />
    </Routes>
  )
}

const meta = {
  title: 'Agents/Pages',
  component: AgentsListPage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AgentsListPage>

export default meta
type Story = StoryObj<typeof meta>

export const Directory: Story = {
  parameters: {
    route: '/agents',
    msw: { handlers: directoryHandlers },
  },
  render: () => <AgentsListPage />,
}

export const StudioProfile: Story = {
  parameters: {
    route: '/agents/agent-finance',
    msw: { handlers: studioHandlers },
  },
  render: () => <StudioAt />,
}

export const StudioKnowledge: Story = {
  parameters: {
    route: '/agents/agent-finance?tab=knowledge',
    msw: { handlers: studioHandlers },
  },
  render: () => <StudioAt />,
}

export const StudioTools: Story = {
  parameters: {
    route: '/agents/agent-finance?tab=tools',
    msw: { handlers: studioHandlers },
  },
  render: () => <StudioAt />,
}

export const StudioRoutines: Story = {
  parameters: {
    route: '/agents/agent-finance?tab=routines',
    msw: { handlers: studioHandlers },
  },
  render: () => <StudioAt />,
}

export const Providers: Story = {
  parameters: {
    route: '/agents/providers',
    msw: { handlers: providerHandlers },
  },
  render: () => <AgentProvidersPage />,
}
