import { organizeStoryThread } from './compat-fixtures'
import { emptyThreadLifecycle } from '@/components/assistant/thread-lifecycle'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { http, HttpResponse } from 'msw'
import { expect, within } from 'storybook/test'
import { WorkspaceContext, useWorkspace } from '@/contexts/workspace-context'
import { GlobalChatPanel } from '@/components/global-chat-panel'
import { useRegisterPageChatContext } from '@/lib/page-chat-context'
import type { Agent, AgentConversation, AgentMessage, AgentRunNow } from '@/lib/api'

const STORAGE_KEY = 'securo.global-chat'
const isoAgo = (ms: number) => new Date(Date.now() - ms).toISOString()
const secondsAgo = (seconds: number) => Math.floor(Date.now() / 1000) - seconds

const financeAgent: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: 'Answers questions about your accounts, spending, budgets and goals.',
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
  memory_enabled: true,
  is_default: true,
  is_archived: false,
  conversation_count: 4,
  knowledge_count: 2,
  created_at: isoAgo(86_400_000 * 30),
  updated_at: isoAgo(86_400_000),
}

const budgetAgent: Agent = {
  ...financeAgent,
  id: 'agent-budget',
  name: 'Budget watcher',
  description: 'Keeps an eye on your budgets and tells you which ones are close or over.',
  color: '#0EA5E9',
  model: 'gpt-4.1',
  is_default: false,
  conversation_count: 1,
  knowledge_count: 0,
}

const managedAgent: Agent = {
  ...financeAgent,
  id: 'agent-managed',
  name: 'Assistant',
  description: 'Your workspace assistant for spending, budgets and net worth.',
  connection_id: null,
  model: null,
  is_managed: true,
  is_default: false,
  conversation_count: 0,
  knowledge_count: 0,
}

const diningConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-dining',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Dining out in November',
  created_at: isoAgo(7_200_000),
  updated_at: isoAgo(12 * 60_000),
}
const workingConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-working',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Where did my money go in December?',
  created_at: isoAgo(1_800_000),
  updated_at: isoAgo(1_800_000),
}
const proposalConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-proposal',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'December dining budget',
  created_at: isoAgo(3_600_000),
  updated_at: isoAgo(4 * 60_000),
}
const yesterdayConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-yesterday',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Emergency fund progress',
  created_at: isoAgo(86_400_000 + 3_600_000),
  updated_at: isoAgo(86_400_000 + 3_600_000),
}
const earlierConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-earlier',
  agent_id: budgetAgent.id,
  channel: 'web',
  title: 'Uncategorized transactions',
  created_at: isoAgo(86_400_000 * 4),
  updated_at: isoAgo(86_400_000 * 4),
}
const recentConversations = [
  diningConversation,
  workingConversation,
  proposalConversation,
  yesterdayConversation,
  earlierConversation,
]

let seq = 0
function message(
  over: Partial<AgentMessage> & { role: AgentMessage['role']; created_at: string },
): AgentMessage {
  seq += 1
  return {
    id: `story-msg-${seq}`,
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

function diningMessages(): AgentMessage[] {
  seq = 0
  const t0 = isoAgo(7_200_000)
  const at = (seconds: number) => new Date(new Date(t0).getTime() + seconds * 1000).toISOString()
  return [
    message({
      role: 'user',
      content: 'How much did I spend on dining out in November? Compare it with October.',
      created_at: t0,
    }),
    message({
      role: 'assistant',
      content: 'Let me check your dining transactions and open the filtered list.',
      created_at: t0,
      tool_calls: [
        {
          id: 'call-dining',
          name: 'securo__list_transactions',
          arguments: { category: 'Dining', from: '2026-11-01', to: '2026-11-30' },
        },
        { id: 'call-budget', name: 'securo__get_budget_vs_actual', arguments: { month: '2026-11' } },
        {
          id: 'call-navigate',
          name: 'show_page',
          arguments: { page: 'transactions', filters: { month: '2026-11', category: 'Dining' } },
        },
      ],
    }),
    message({
      role: 'tool',
      created_at: at(4),
      tool_result: {
        tool_call_id: 'call-dining',
        name: 'securo__list_transactions',
        ok: true,
        data: {
          items: [
            { date: '2026-11-28', description: 'Café Lumen', amount: 64.9 },
            { date: '2026-11-15', description: 'Restaurante Vila', amount: 92.4 },
          ],
          total: 14,
        },
      },
    }),
    message({
      role: 'tool',
      created_at: at(7),
      tool_result: {
        tool_call_id: 'call-budget',
        name: 'securo__get_budget_vs_actual',
        ok: true,
        data: { items: [] },
      },
    }),
    message({
      role: 'tool',
      created_at: at(9),
      tool_result: {
        tool_call_id: 'call-navigate',
        name: 'show_page',
        ok: true,
        data: {
          kind: 'navigate',
          page: 'transactions',
          title: 'Transactions',
          url: '/transactions?month=2026-11&category=Dining',
          filters: { month: '2026-11', category: 'Dining' },
          label: 'Dining in November',
          open: false,
        },
      },
    }),
    message({
      role: 'assistant',
      content:
        "You spent **R$ 842,30** on dining out in November across 14 purchases. That is **R$ 128,40 more** than October, an 18% increase driven mostly by the last week of the month.\n\n```securo-stats\n{\"items\":[{\"label\":\"November total\",\"value\":\"R$ 842,30\",\"note\":\"14 purchases\"},{\"label\":\"Versus October\",\"value\":\"+ R$ 128,40\",\"note\":\"↑ 18% higher\",\"tone\":\"up\"},{\"label\":\"Biggest payee\",\"value\":\"Café Lumen\",\"note\":\"R$ 312,40 · 9 visits\"}]}\n```\n\n```securo-bars\n{\"title\":\"Where it went\",\"aria_label\":\"Dining out spending by payee in November\",\"currency\":\"BRL\",\"data\":[{\"name\":\"Café Lumen\",\"value\":312.4},{\"name\":\"Restaurante Vila\",\"value\":218},{\"name\":\"Padaria Aurora\",\"value\":146},{\"name\":\"Mercado Horizonte\",\"value\":92.5},{\"name\":\"Other\",\"value\":73.4}]}\n```\n\n```securo-source\nFrom 14 transactions in Dining · 1–30 Nov 2026\n```\n\n```securo-followups\n{\"items\":[\"Break it down by month\",\"Compare with my dining budget\",\"Show the 14 transactions\"]}\n```",
      created_at: at(12),
      input_tokens: 1842,
      output_tokens: 286,
    }),
  ]
}

function proposalMessages(): AgentMessage[] {
  seq = 0
  const t0 = isoAgo(4 * 60_000)
  const at = (seconds: number) => new Date(new Date(t0).getTime() + seconds * 1000).toISOString()
  return [
    message({
      role: 'user',
      content: 'Set a monthly budget of R$ 900 for dining out, starting this month.',
      created_at: t0,
    }),
    message({
      role: 'assistant',
      content:
        'I can set that up. This creates a monthly budget for **Dining** that starts in **December 2026**.',
      created_at: t0,
      tool_calls: [{ id: 'call-budget', name: 'securo__propose_create_budget', arguments: {} }],
    }),
    message({
      role: 'tool',
      created_at: at(7),
      tool_result: {
        tool_call_id: 'call-budget',
        name: 'securo__propose_create_budget',
        ok: true,
        data: {
          kind: 'create_budget',
          proposed: {
            category_id: 'cat-dining',
            category_name: 'Dining',
            month: '2026-12-01',
            amount: 900,
            currency: 'BRL',
            is_recurring: true,
          },
        },
      },
    }),
  ]
}

function stoppedMessages(): AgentMessage[] {
  return diningMessages().map((entry, index, history) => {
    if (index === 0) return { ...entry, turn_stopped: true, turn_duration_ms: 12_000 }
    if (index === history.length - 1) {
      return { ...entry, content: 'I found 14 dining purchases in November.' }
    }
    return entry
  })
}

function workingMessages(): AgentMessage[] {
  seq = 0
  return [
    message({
      role: 'user',
      content: 'Where did most of my money go this month? Check my budgets too.',
      created_at: isoAgo(20_000),
    }),
  ]
}

type SseEvent = { event: string; data: Record<string, unknown> }
const encoder = new TextEncoder()

function sseStream(events: SseEvent[], closeAfterMs = 60_000): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const body = events
        .map(
          ({ event, data }) =>
            `id: ${crypto.randomUUID()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
        )
        .join('')
      controller.enqueue(encoder.encode(body))
      setTimeout(() => {
        try {
          controller.close()
        } catch {
          // Already cancelled by an abort.
        }
      }, closeAfterMs)
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  })
}

interface ResolutionItem {
  tool_call_id: string
  status: 'applied' | 'dismissed' | 'undone'
  created_ref: string | null
  resolved_at: string
  resolved_by: string | null
}

interface BaseOptions {
  managed?: boolean
  agents?: Agent[]
  /** `null` makes the default agent lookup answer 404. */
  defaultAgent?: Agent | null
  conversations?: AgentConversation[]
  messages?: Record<string, AgentMessage[]>
  resolutions?: Record<string, ResolutionItem[]>
  pending?: Array<{ conversation_id: string; tool_call_id: string; agent_id: string }>
  activeRuns?: AgentRunNow[]
  runEvents?: Record<string, SseEvent[]>
}

function baseHandlers(options: BaseOptions = {}) {
  const agentList = options.agents ?? [financeAgent, budgetAgent]
  const defaultAgent = options.defaultAgent === undefined ? financeAgent : options.defaultAgent
  let conversationList = (options.conversations ?? []).map((thread) =>
    options.pending?.some((proposal) => proposal.conversation_id === thread.id)
      ? { ...thread, latest_pending_proposal_at: thread.updated_at }
      : thread)
  const messageMap = options.messages ?? {}
  const resolutionMap = options.resolutions ?? {}
  const activeRuns = options.activeRuns ?? []
  const runEvents = options.runEvents ?? {}

  return [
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
          managed: options.managed ?? false,
        },
        account_management_url: null,
      }),
    ),
    http.get('/api/agents', () => HttpResponse.json(agentList)),
    http.get('/api/agents/default', () =>
      defaultAgent
        ? HttpResponse.json(defaultAgent)
        : HttpResponse.json({ detail: 'No agents' }, { status: 404 }),
    ),
    http.get('/api/agents/connections', () =>
      HttpResponse.json([
        {
          id: 'conn-openai',
          name: 'OpenAI',
          kind: 'openai',
          base_url: null,
          default_model: 'gpt-4.1-mini',
          extra: {},
          is_default: true,
          has_api_key: true,
          created_at: '2026-01-02T12:00:00Z',
          updated_at: '2026-01-02T12:00:00Z',
        },
      ]),
    ),
    http.get('/api/agents/voice-input/status', () =>
      HttpResponse.json({ enabled: false, connection_name: null, model: null }),
    ),
    http.get('/api/agents/conversations', ({ request }) => {
      const params = new URL(request.url).searchParams
      const archived = params.get('archived_only') === 'true'
      return HttpResponse.json(conversationList.filter((thread) =>
        !!thread.archived_at === archived))
    }),
    http.get('/api/agents/conversations/unread', () =>
      HttpResponse.json({ count: 0, items: [] }),
    ),
    http.get('/api/agents/conversations/:id', ({ params }) => {
      const found = conversationList.find((item) => item.id === params.id)
      return found
        ? HttpResponse.json(found)
        : HttpResponse.json({ detail: 'Not found' }, { status: 404 })
    }),
    http.post('/api/agents/conversations/:id/organize', async ({ params, request }) => {
      const thread = conversationList.find((item) => item.id === params.id)
      if (!thread) return HttpResponse.json({ detail: 'Not found' }, { status: 404 })
      const updated = organizeStoryThread(thread, await request.json() as { action: string; snoozed_until?: string; auto_settle?: boolean })
      conversationList = conversationList.map((item) => item.id === updated.id ? updated : item)
      return HttpResponse.json(updated)
    }),
    http.get('/api/agents/conversations/:id/messages', ({ params }) =>
      HttpResponse.json(messageMap[String(params.id)] ?? []),
    ),
    http.get('/api/agents/conversations/:id/run', ({ params }) => {
      const run = activeRuns.find((item) => item.conversation_id === params.id)
      return HttpResponse.json(
        run ? { run_id: run.run_id, status: 'running' } : { run_id: null, status: null },
      )
    }),
    http.post('/api/agents/conversations/:id/read', () => HttpResponse.json({ ok: true })),
    http.post('/api/agents/conversations/:id/generate-title', ({ params }) =>
      HttpResponse.json({ id: params.id }),
    ),
    http.post('/api/agents/conversations/:id/messages/:messageId/feedback', async ({ params, request }) => {
      const body = (await request.json()) as { rating?: 'up' | 'down' | null }
      return HttpResponse.json({ id: params.messageId, feedback: body.rating ?? null })
    }),
    http.post('/api/agents/conversations/:id/regenerate', ({ params }) =>
      sseStream([
        { event: 'conversation', data: { conversation_id: params.id } },
        { event: 'run', data: { run_id: 'run-regenerate' } },
        { event: 'text_delta', data: { text: 'A fresh answer.' } },
        { event: 'done', data: { finish_reason: 'stop' } },
      ]),
    ),
    http.get('/api/agents/conversations/:id/proposals', ({ params }) =>
      HttpResponse.json({ items: resolutionMap[String(params.id)] ?? [] }),
    ),
    http.get('/api/agents/proposals/pending', () =>
      HttpResponse.json({ items: options.pending ?? [] }),
    ),
    http.get('/api/agents/runs/active', () => HttpResponse.json({ items: activeRuns })),
    http.post('/api/agents/runs/:id/cancel', () =>
      HttpResponse.json({ ok: true }, { status: 202 }),
    ),
    http.get('/api/agents/runs/:id/events', ({ params }) =>
      sseStream(
        runEvents[String(params.id)] ?? [
          { event: 'run', data: { run_id: params.id } },
        ],
      ),
    ),
    http.get('/api/quotas/mine', () =>
      HttpResponse.json({
        enforced: false,
        info_url: null,
        above: false,
        effective_at: null,
        in_effect: false,
        sync_paused: false,
        counters: [],
      }),
    ),
    http.get('/api/admin/number-format', () => HttpResponse.json({ format: 'auto' })),
    http.get('/api/admin/date-format', () => HttpResponse.json({ format: 'auto' })),
  ]
}

function TransactionsContext() {
  useRegisterPageChatContext(
    {
      path: '/transactions',
      label: 'Transactions',
      summary: 'Transactions list with active filters.',
      filters: { month: 'Dec 2026' },
    },
    'transactions:dec-2026',
  )
  return null
}

function PageBackdrop() {
  return (
    <div className="min-h-screen bg-muted/30 p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-7 w-40 rounded-md bg-foreground/10" />
          <div className="h-8 w-28 rounded-md bg-foreground/10" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-28 rounded-xl border border-border bg-card" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-border bg-card" />
      </div>
    </div>
  )
}

function PanelStory() {
  return (
    <>
      <TransactionsContext />
      <PageBackdrop />
      <GlobalChatPanel open onOpenChange={() => undefined} />
    </>
  )
}

function storeThread(agentId: string, conversationId?: string) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      agentId,
      ...(conversationId
        ? { conversationByAgent: { [agentId]: conversationId } }
        : {}),
    }),
  )
}

function waitForSelector<T extends Element = HTMLElement>(
  root: HTMLElement,
  selector: string,
  timeoutMs = 5000,
): Promise<T | null> {
  const doc = root.ownerDocument
  const started = Date.now()
  return new Promise((resolve) => {
    const check = () => {
      const found = doc.querySelector<T>(selector)
      if (found) {
        resolve(found)
        return
      }
      if (Date.now() - started > timeoutMs) {
        resolve(null)
        return
      }
      setTimeout(check, 40)
    }
    check()
  })
}

const workingRun: AgentRunNow = {
  run_id: 'run-working',
  conversation_id: workingConversation.id,
  agent_id: financeAgent.id,
  label: 'Where did my money go in December?',
  activity: 'tool:securo__list_transactions',
  started_at: secondsAgo(12),
}

const meta = {
  title: 'Agents/Ask panel',
  component: PanelStory,
  parameters: { layout: 'fullscreen', route: '/transactions' },
  render: () => <PanelStory />,
  afterEach: () => {
    localStorage.removeItem(STORAGE_KEY)
  },
} satisfies Meta<typeof PanelStory>

export default meta
type Story = StoryObj<typeof meta>

export const EmptyDocked: Story = {
  beforeEach: () => {
    localStorage.removeItem(STORAGE_KEY)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: [],
        }),
      ],
    },
  },
}

export const Thread: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, diningConversation.id)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: recentConversations,
          messages: { [diningConversation.id]: diningMessages() },
          resolutions: { [diningConversation.id]: [] },
        }),
      ],
    },
  },
}

export const History: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: [
            ...recentConversations,
            { ...diningConversation, id: 'conv-pinned', title: 'Pinned dining review', pinned_at: isoAgo(60_000) },
            { ...diningConversation, id: 'conv-snoozed', title: 'Review next month', snoozed_at: isoAgo(60_000), snoozed_until: isoAgo(-3_600_000) },
            { ...diningConversation, id: 'conv-settled', title: 'Annual subscriptions', settled_at: isoAgo(60_000) },
            { ...diningConversation, id: 'conv-archived', title: 'Old dining review', archived_at: isoAgo(60_000) },
          ],
          pending: [{ conversation_id: proposalConversation.id, agent_id: proposalConversation.agent_id, tool_call_id: 'call-budget' }],
          activeRuns: [workingRun],
        }),
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const button = await waitForSelector<HTMLButtonElement>(
      canvasElement,
      'button[aria-label="Thread history"]',
    )
    button?.click()
    await new Promise((resolve) => setTimeout(resolve, 600))
  },
}

export const ProposalWaiting: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, proposalConversation.id)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: recentConversations,
          messages: { [proposalConversation.id]: proposalMessages() },
          pending: [
            {
              conversation_id: proposalConversation.id,
              tool_call_id: 'call-budget',
              agent_id: financeAgent.id,
            },
          ],
          resolutions: { [proposalConversation.id]: [] },
        }),
      ],
    },
  },
}

export const Working: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, workingConversation.id)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: recentConversations,
          messages: { [workingConversation.id]: workingMessages() },
          activeRuns: [workingRun],
          runEvents: {
            [workingRun.run_id]: [
              { event: 'run', data: { run_id: workingRun.run_id } },
              {
                event: 'tool_call',
                data: {
                  tool_name: 'securo__list_transactions',
                  tool_args: { month: '2026-12' },
                },
              },
              {
                event: 'text_delta',
                data: { text: 'Checking your December spending. ' },
              },
            ],
          },
        }),
      ],
    },
  },
}

export const WorkingPendingAnswer: Story = {
  beforeEach: () => {
    storeThread(financeAgent.id, workingConversation.id)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: recentConversations,
          messages: { [workingConversation.id]: workingMessages() },
          activeRuns: [workingRun],
          runEvents: {
            [workingRun.run_id]: [
              { event: 'run', data: { run_id: workingRun.run_id } },
              {
                event: 'tool_call',
                data: {
                  tool_name: 'securo__get_budget_vs_actual',
                  tool_args: { month: '2026-12' },
                },
              },
            ],
          },
        }),
      ],
    },
  },
}

export const ManagedAssistant: Story = {
  beforeEach: () => {
    localStorage.removeItem(STORAGE_KEY)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          managed: true,
          defaultAgent: managedAgent,
          conversations: [],
        }),
      ],
    },
  },
}

export const NoAgent: Story = {
  beforeEach: () => {
    localStorage.removeItem(STORAGE_KEY)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          agents: [],
          defaultAgent: null,
          conversations: [],
        }),
      ],
    },
  },
}

export const ManagedUnavailable: Story = {
  beforeEach: () => {
    localStorage.removeItem(STORAGE_KEY)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          managed: true,
          defaultAgent: null,
          conversations: [],
        }),
      ],
    },
  },
}

export const MobileSheet: Story = {
  globals: { viewport: { value: 'mobile2', isRotated: false } },
  beforeEach: () => {
    storeThread(financeAgent.id, diningConversation.id)
  },
  parameters: {
    msw: {
      handlers: [
        ...baseHandlers({
          conversations: recentConversations,
          messages: { [diningConversation.id]: diningMessages() },
          resolutions: { [diningConversation.id]: [] },
        }),
      ],
    },
  },
}

export const FloatingAnswerWithStepsExpanded: Story = {
  ...Thread,
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await page.findByRole('button', { name: /^Worked for 12\s*s, 3 steps$/ }))
    const steps = within(await page.findByTestId('work-steps'))
    for (const duration of [4, 7, 9]) {
      await expect(steps.getByText(new RegExp(`^${duration}\\s*s$`))).toBeVisible()
    }
  },
}

export const FloatingWorkingFollowUpDraft: Story = {
  ...WorkingPendingAnswer,
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByText(/Working for/)).toBeVisible()
    const composer = page.getByRole('textbox', { name: 'Message Finance assistant' })
    const followUp = 'How does that compare with November?'
    await userEvent.type(composer, followUp)
    await userEvent.keyboard('{Enter}')
    await expect(composer).toHaveValue(followUp)
    await expect(page.getByRole('button', { name: 'Stop the answer' })).toBeEnabled()
  },
}

export const FloatingStoppedTurn: Story = {
  beforeEach: Thread.beforeEach,
  parameters: {
    msw: {
      handlers: baseHandlers({
        conversations: recentConversations,
        messages: { [diningConversation.id]: stoppedMessages() },
      }),
    },
  },
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body)
    const turn = within(await page.findByTestId('stopped-turn'))
    await userEvent.click(turn.getByRole('button', { name: /Stopped after 0:12/ }))
    await expect(turn.getByTestId('work-steps')).toBeVisible()
    await expect(turn.getByText('I found 14 dining purchases in November.')).toBeVisible()
  },
}

function resolvedProposal(status: 'applied' | 'dismissed'): Story {
  return {
    beforeEach: ProposalWaiting.beforeEach,
    parameters: {
      msw: {
        handlers: baseHandlers({
          conversations: recentConversations,
          messages: { [proposalConversation.id]: proposalMessages() },
          resolutions: {
            [proposalConversation.id]: [{
              tool_call_id: 'call-budget',
              status,
              created_ref: status === 'applied' ? 'budget-story-dining' : null,
              resolved_at: isoAgo(60_000),
              resolved_by: 'user-story',
            }],
          },
        }),
      },
    },
  }
}

export const FloatingProposalApplied: Story = {
  ...resolvedProposal('applied'),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByText('Applied', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
  },
}

export const FloatingProposalDismissed: Story = {
  ...resolvedProposal('dismissed'),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByText('Dismissed')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Ask for a different amount' })).toBeEnabled()
  },
}

function ViewerPanelStory() {
  const workspace = useWorkspace()
  return (
    <WorkspaceContext.Provider value={{ ...workspace, role: 'viewer', canManage: false, canWrite: false }}>
      <PanelStory />
    </WorkspaceContext.Provider>
  )
}

export const FloatingReadOnly: Story = {
  ...ProposalWaiting,
  render: () => <ViewerPanelStory />,
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByTestId('ask-read-only')).toHaveTextContent('Read only')
    await expect(await page.findByText('View only. Ask an editor to apply or dismiss this proposal.')).toBeVisible()
    await expect(page.queryByRole('button', { name: /^(Apply|Dismiss)/ })).not.toBeInTheDocument()
    const history = page.getByRole('button', { name: 'Thread history' })
    await userEvent.click(history)
    await expect(await page.findByTestId(`ask-history-row-${proposalConversation.id}`)).toBeVisible()
    await expect(page.queryByRole('button', { name: 'More thread actions' })).not.toBeInTheDocument()
    await userEvent.click(history)
  },
}

export const FloatingLoadError: Story = {
  beforeEach: Thread.beforeEach,
  parameters: {
    msw: {
      handlers: [
        http.get('/api/agents/conversations/conv-dining/messages', () => new HttpResponse(null, { status: 500 })),
        ...baseHandlers({ conversations: recentConversations }),
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    const alert = within(await page.findByTestId('thread-load-failed', {}, { timeout: 5_000 }))
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeEnabled()
  },
}

const knowledgeTitle = 'Household budget rules.md'

export const FloatingKnowledge: Story = {
  beforeEach: ManagedAssistant.beforeEach,
  parameters: {
    msw: {
      handlers: [
        http.get('/api/agents/agent-managed/knowledge', () => HttpResponse.json({
          items: [{
            id: 'doc-story-budget',
            agent_id: managedAgent.id,
            title: knowledgeTitle,
            source: null,
            mime: 'text/markdown',
            size_bytes: 1200,
            status: 'ready',
            error: null,
            chunk_count: 4,
            pinned: true,
            created_at: isoAgo(86_400_000),
            updated_at: isoAgo(86_400_000),
          }],
          total: 1,
        })),
        ...baseHandlers({ managed: true, defaultAgent: managedAgent }),
      ],
    },
  },
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await page.findByTestId('ask-knowledge-button'))
    const knowledge = within(await page.findByTestId('ask-knowledge'))
    await expect(await knowledge.findByText(knowledgeTitle)).toBeVisible()
  },
}

export const HistoryArchivedOpen: Story = {
  ...History,
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await page.findByRole('button', { name: 'Thread history' }))
    await userEvent.click(await page.findByRole('button', { name: 'Archived (1)' }))
    await expect(await page.findByTestId('ask-history-row-conv-archived')).toBeVisible()
  },
}
