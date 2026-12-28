import { organizeStoryThread } from './compat-fixtures'
import { CustomSnoozeDialog } from '@/components/assistant/thread-lifecycle-controls'
import { emptyThreadLifecycle } from '@/components/assistant/thread-lifecycle'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { http, HttpResponse } from 'msw'
import { expect, within } from 'storybook/test'
import { WorkspaceContext, useWorkspace } from '@/contexts/workspace-context'
import { AssistantWorkspace } from '@/components/assistant'
import type { Agent, AgentConversation, AgentMessage, AgentRunNow, AgentUnreadAnswer } from '@/lib/api'

const isoAgo = (ms: number) => new Date(Date.now() - ms).toISOString()

const finance: Agent = {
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
const budget: Agent = {
  ...finance,
  id: 'agent-budget',
  name: 'Budget watcher',
  color: '#0EA5E9',
  model: 'gpt-4.1',
  is_default: false,
}

const diningConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-dining',
  agent_id: finance.id,
  channel: 'web',
  title: 'Dining out in November',
  created_at: isoAgo(7_200_000),
  updated_at: isoAgo(12 * 60_000),
}
const workingConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-working',
  agent_id: finance.id,
  channel: 'web',
  title: 'Where did my money go in December?',
  created_at: isoAgo(1_800_000),
  updated_at: isoAgo(1_800_000),
}
const proposalConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-proposal',
  agent_id: finance.id,
  channel: 'web',
  title: 'December dining budget',
  created_at: isoAgo(3_600_000),
  updated_at: isoAgo(4 * 60_000),
}
const yesterdayConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-yesterday',
  agent_id: finance.id,
  channel: 'web',
  title: 'Emergency fund progress',
  created_at: isoAgo(86_400_000 + 3_600_000),
  updated_at: isoAgo(86_400_000 + 3_600_000),
}
const earlierConversation: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-earlier',
  agent_id: budget.id,
  channel: 'web',
  title: 'Uncategorized transactions',
  created_at: isoAgo(86_400_000 * 4),
  updated_at: isoAgo(86_400_000 * 4),
}
const conversations = [diningConversation, workingConversation, proposalConversation, yesterdayConversation, earlierConversation]

let seq = 0
function message(over: Partial<AgentMessage> & { role: AgentMessage['role']; created_at: string }): AgentMessage {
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
      content: 'Let me check your dining transactions.',
      created_at: t0,
      tool_calls: [
        { id: 'call-1', name: 'securo__list_transactions', arguments: {} },
        { id: 'call-2', name: 'securo__get_budget_vs_actual', arguments: {} },
        { id: 'call-3', name: 'securo__list_categories', arguments: {} },
      ],
    }),
    message({ role: 'tool', created_at: at(4), tool_result: { tool_call_id: 'call-1', name: 'securo__list_transactions', ok: true, data: {} } }),
    message({ role: 'tool', created_at: at(7), tool_result: { tool_call_id: 'call-2', name: 'securo__get_budget_vs_actual', ok: true, data: {} } }),
    message({ role: 'tool', created_at: at(9), tool_result: { tool_call_id: 'call-3', name: 'securo__list_categories', ok: true, data: {} } }),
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

function proposalMessages(): AgentMessage[] {
  seq = 0
  const t0 = isoAgo(4 * 60_000)
  const at = (seconds: number) => new Date(new Date(t0).getTime() + seconds * 1000).toISOString()
  return [
    message({ role: 'user', content: 'Set a monthly budget of R$ 900 for dining out, starting this month.', created_at: t0 }),
    message({
      role: 'assistant',
      content: 'I can set that up. This creates a monthly budget for **Dining** that starts in **December 2026**.',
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

type SseEvent = { event: string; data: Record<string, unknown> }
const encoder = new TextEncoder()

function sseStream(events: SseEvent[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const body = events
        .map(({ event, data }) => `id: ${crypto.randomUUID()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        .join('')
      controller.enqueue(encoder.encode(body))
      setTimeout(() => {
        try {
          controller.close()
        } catch {
          // Already cancelled by an abort.
        }
      }, 60_000)
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  })
}

function baseHandlers(options: {
  messages?: Record<string, AgentMessage[]>
  pending?: Array<{ conversation_id: string; tool_call_id: string; agent_id: string; proposal_id?: string | null }>
  resolutions?: Record<string, Array<{ tool_call_id: string; status: 'applied' | 'dismissed' | 'undone'; created_ref: string | null; resolved_at: string; resolved_by: string | null }>>
  activeRuns?: AgentRunNow[]
  runEvents?: SseEvent[]
  unread?: AgentUnreadAnswer[]
  conversations?: AgentConversation[]
  emptyCapabilities?: boolean
}) {
  const messageMap = options.messages ?? {}
  let threads = (options.conversations ?? conversations).map((thread) =>
    options.pending?.some((proposal) => proposal.conversation_id === thread.id)
      ? { ...thread, latest_pending_proposal_at: thread.updated_at }
      : thread)
  const resolutionMap = options.resolutions ?? {}
  const activeRuns = options.activeRuns ?? []
  return [
    http.get('/api/agents', () => HttpResponse.json([finance, budget])),
    http.get('/api/agents/conversations', ({ request }) => {
      const params = new URL(request.url).searchParams
      const archived = params.get('archived_only') === 'true'
      const search = params.get('query')?.toLowerCase()
      return HttpResponse.json(threads.filter((thread) =>
        !!thread.archived_at === archived && (!search || thread.title?.toLowerCase().includes(search))))
    }),
    http.get('/api/agents/conversations/unread', () => HttpResponse.json({ count: options.unread?.length ?? 0, items: options.unread ?? [] })),
    http.get('/api/agents/conversations/:id', ({ params }) => {
      const found = threads.find((item) => item.id === params.id)
      return found ? HttpResponse.json(found) : HttpResponse.json({ detail: 'Not found' }, { status: 404 })
    }),
    http.post('/api/agents/conversations/:id/organize', async ({ params, request }) => {
      const thread = threads.find((item) => item.id === params.id)
      if (!thread) return HttpResponse.json({ detail: 'Not found' }, { status: 404 })
      const updated = organizeStoryThread(thread, await request.json() as { action: string; snoozed_until?: string; auto_settle?: boolean })
      threads = threads.map((item) => item.id === updated.id ? updated : item)
      return HttpResponse.json(updated)
    }),
    http.get('/api/agents/conversations/:id/messages', ({ params }) =>
      HttpResponse.json(messageMap[String(params.id)] ?? []),
    ),
    http.get('/api/agents/conversations/:id/run', ({ params }) => {
      const run = activeRuns.find((item) => item.conversation_id === params.id)
      return HttpResponse.json(run ? { run_id: run.run_id, status: 'running' } : { run_id: null, status: null })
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
    http.get('/api/agents/proposals/pending', () => HttpResponse.json({ items: options.pending ?? [] })),
    http.get('/api/agents/runs/active', () => HttpResponse.json({ items: activeRuns })),
    http.post('/api/agents/runs/:id/cancel', () => HttpResponse.json({ ok: true }, { status: 202 })),
    http.get('/api/agents/runs/:id/events', ({ params }) =>
      sseStream([
        { event: 'run', data: { run_id: params.id } },
        ...(options.runEvents ?? [
          { event: 'tool_call', data: { tool_name: 'securo__list_accounts', tool_args: {} } },
        ]),
      ]),
    ),
    http.get('/api/agents/:id/knowledge', () =>
      HttpResponse.json(
        options.emptyCapabilities
          ? { items: [], total: 0 }
          : {
              items: [
                { id: 'doc-1', agent_id: finance.id, title: 'Household budget rules.md', source: null, mime: 'text/markdown', size_bytes: 1200, status: 'ready', error: null, chunk_count: 4, pinned: true, created_at: isoAgo(86_400_000), updated_at: isoAgo(86_400_000) },
                { id: 'doc-2', agent_id: finance.id, title: 'Tax notes 2026.pdf', source: null, mime: 'application/pdf', size_bytes: 48_000, status: 'ready', error: null, chunk_count: 12, pinned: false, created_at: isoAgo(86_400_000 * 3), updated_at: isoAgo(86_400_000 * 3) },
              ],
              total: 2,
            },
      ),
    ),
    http.get('/api/agents/memory', () =>
      HttpResponse.json({
        enabled: !options.emptyCapabilities,
        general: options.emptyCapabilities
          ? []
          : [{ id: 'mem-1', scope: 'general', agent_only: false, content: 'The Home category covers rent and utilities.', source: 'person', created_at: isoAgo(86_400_000), updated_at: isoAgo(86_400_000) }],
        mine: [],
        can_edit_general: true,
        mine_used: 0,
        general_used: options.emptyCapabilities ? 0 : 1,
        max_entries: 100,
        max_chars: 4000,
      }),
    ),
    http.get('/api/agents/:id/tools', () =>
      HttpResponse.json({
        servers: [{ name: 'securo' }],
        tools: options.emptyCapabilities
          ? []
          : Array.from({ length: 11 }, (_, index) => ({
              server: 'securo',
              name: `tool_${index}`,
              description: 'Reads data',
              is_proposal: index < 2,
              enabled: true,
            })),
      }),
    ),
    http.get('/api/agents/routines', () =>
      HttpResponse.json(
        options.emptyCapabilities
          ? []
          : [
              { id: 'routine-1', agent_id: finance.id, name: 'Monthly review', instructions: 'Summarize the month.', kind: 'agent', trigger: { kind: 'schedule' }, approval: 'ask', schedule: { frequency: 'monthly', day: 1, time: '08:00' }, notify: 'new', active: true, paused_reason: null, next_run_at: null, last_run_at: null, created_by: 'user-story', mine: true, can_manage: true, last_run: null },
              { id: 'routine-2', agent_id: finance.id, name: 'Budget watch', instructions: 'Check budgets.', kind: 'agent', trigger: { kind: 'schedule' }, approval: 'ask', schedule: { frequency: 'weekly', weekdays: [1], time: '08:00' }, notify: 'new', active: true, paused_reason: null, next_run_at: null, last_run_at: null, created_by: 'user-story', mine: true, can_manage: true, last_run: null },
            ],
      ),
    ),
    http.get('/api/quotas/mine', () =>
      HttpResponse.json({
        enforced: true,
        info_url: null,
        above: false,
        effective_at: null,
        in_effect: false,
        sync_paused: false,
        counters: [{ counter: 'max_assistant_messages_per_month', current: 18, maximum: 50, excess: 0 }],
      }),
    ),
  ]
}

function WorkspaceFrame({
  threadId,
  agentId,
}: {
  threadId: string | null
  agentId: string | null
}) {
  return (
    <div className="h-dvh">
      <AssistantWorkspace
        threadId={threadId}
        agentId={agentId}
        onSelectThread={() => undefined}
        onNewThread={() => undefined}
        onChangeAgent={() => undefined}
      />
    </div>
  )
}

const meta = {
  title: 'Agents/Assistant workspace',
  component: WorkspaceFrame,
  parameters: { layout: 'fullscreen' },
  render: ({ threadId, agentId }) => <WorkspaceFrame threadId={threadId} agentId={agentId} />,
} satisfies Meta<{ threadId: string | null; agentId: string | null }>

export default meta
type Story = StoryObj<typeof meta>

export const Answer: Story = {
  args: { threadId: 'conv-dining', agentId: 'agent-finance' },
  parameters: {
    route: '/assistant?thread=conv-dining&agent=agent-finance',
    msw: {
      handlers: baseHandlers({
        messages: { 'conv-dining': diningMessages() },
        resolutions: { 'conv-dining': [] },
      }),
    },
  },
}

const workingRun: AgentRunNow = {
  run_id: 'run-working',
  conversation_id: workingConversation.id,
  agent_id: finance.id,
  label: 'Where did my money go in December?',
  activity: 'tool:securo__get_budget_vs_actual',
  started_at: Math.floor(Date.now() / 1000) - 12,
}

export const Working: Story = {
  args: { threadId: 'conv-working', agentId: 'agent-finance' },
  parameters: {
    route: '/assistant?thread=conv-working&agent=agent-finance',
    msw: {
      handlers: baseHandlers({
        messages: { 'conv-working': workingMessages() },
        activeRuns: [workingRun],
      }),
    },
  },
}

export const ProposalWaiting: Story = {
  args: { threadId: 'conv-proposal', agentId: 'agent-finance' },
  parameters: {
    route: '/assistant?thread=conv-proposal&agent=agent-finance',
    msw: {
      handlers: baseHandlers({
        messages: { 'conv-proposal': proposalMessages() },
        pending: [
          {
            conversation_id: 'conv-proposal',
            tool_call_id: 'call-budget',
            agent_id: 'agent-finance',
            proposal_id: 'proposal-story-budget',
          },
        ],
        resolutions: { 'conv-proposal': [] },
      }),
    },
  },
}

export const NewThread: Story = {
  args: { threadId: null, agentId: null },
  parameters: {
    route: '/assistant/new',
    msw: {
      handlers: baseHandlers({
        resolutions: { 'conv-dining': [] },
      }),
    },
  },
}

export const NewThreadSparse: Story = {
  args: { threadId: null, agentId: 'agent-budget' },
  parameters: {
    route: '/assistant/new?agent=agent-budget',
    msw: {
      handlers: baseHandlers({ emptyCapabilities: true }),
    },
  },
}

const lifecycleThreads = [
  ...conversations,
  { ...diningConversation, id: 'conv-pinned', title: 'Pinned dining review', pinned_at: isoAgo(60_000) },
  { ...diningConversation, id: 'conv-snoozed', title: 'Review next month', snoozed_at: isoAgo(60_000), snoozed_until: isoAgo(-3_600_000) },
  { ...diningConversation, id: 'conv-settled', title: 'Annual subscriptions', settled_override: 'settled' as const, settled_at: isoAgo(60_000) },
  { ...diningConversation, id: 'conv-archived', title: 'Old dining review', archived_at: isoAgo(60_000) },
]

export const ThreadLifecycle: Story = {
  args: { threadId: 'conv-dining', agentId: finance.id },
  parameters: {
    route: '/assistant?thread=conv-dining',
    msw: {
      handlers: baseHandlers({
        conversations: lifecycleThreads,
        messages: { 'conv-dining': diningMessages() },
        pending: [{ conversation_id: 'conv-proposal', tool_call_id: 'call-budget', agent_id: finance.id }],
      }),
    },
  },
}

export const ArchivedThread: Story = {
  args: { threadId: 'conv-archived', agentId: finance.id },
  parameters: {
    route: '/assistant?thread=conv-archived',
    msw: {
      handlers: baseHandlers({
        conversations: lifecycleThreads,
        messages: { 'conv-archived': diningMessages() },
      }),
    },
  },
}

export const LifecycleMenu: Story = {
  args: ThreadLifecycle.args,
  parameters: ThreadLifecycle.parameters,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByTestId('thread-more'))
  },
}

export const CustomSnooze: Story = {
  args: ThreadLifecycle.args,
  parameters: ThreadLifecycle.parameters,
  render: ({ threadId, agentId }) => <>
    <WorkspaceFrame threadId={threadId} agentId={agentId} />
    <CustomSnoozeDialog onClose={() => undefined} onSnooze={() => undefined} />
  </>,
}

export const AnswerWithStepsExpanded: Story = {
  ...Answer,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /^Worked for 12\s*s, 3 steps$/ }))
    const steps = within(await canvas.findByTestId('work-steps'))
    for (const duration of [4, 7, 9]) {
      await expect(steps.getByText(new RegExp(`^${duration}\\s*s$`))).toBeVisible()
    }
  },
}

export const WorkingTimeline: Story = {
  args: Working.args,
  parameters: {
    ...Working.parameters,
    msw: {
      handlers: baseHandlers({
        messages: { [workingConversation.id]: workingMessages() },
        activeRuns: [workingRun],
        runEvents: [
          { event: 'tool_call', data: { tool_name: 'securo__list_transactions', tool_args: {} } },
          { event: 'tool_result', data: { tool_name: 'securo__list_transactions', tool_result: { ok: true, data: {} } } },
          { event: 'tool_call', data: { tool_name: 'securo__get_budget_vs_actual', tool_args: {} } },
        ],
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/Working for/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Stop this work' })).toBeEnabled()
    const steps = within(await canvas.findByTestId('work-live-steps'))
    await expect(await steps.findByText('Looking through your transactions…')).toBeVisible()
    await expect(await steps.findByText('Checking your budgets…')).toBeVisible()
    const toggle = canvas.getByTestId('toggle-context')
    if (toggle.getAttribute('aria-pressed') === 'false') await userEvent.click(toggle)
    const page = within(toggle.ownerDocument.body)
    await expect(await page.findByTestId('context-work-current')).toBeVisible()
  },
}

export const WorkingFollowUpDraft: Story = {
  ...WorkingTimeline,
  play: async (context) => {
    const { canvas, userEvent } = context
    await expect(await canvas.findByText(/Working for/)).toBeVisible()
    const composer = canvas.getByRole('textbox', { name: 'Message Finance assistant' })
    const followUp = 'How does that compare with November?'
    await userEvent.type(composer, followUp)
    await userEvent.keyboard('{Enter}')
    await expect(composer).toHaveValue(followUp)
    await expect(canvas.getByRole('button', { name: 'Stop the answer' })).toBeEnabled()
  },
}

export const StoppedTurn: Story = {
  args: Answer.args,
  parameters: {
    ...Answer.parameters,
    msw: { handlers: baseHandlers({ messages: { [diningConversation.id]: stoppedMessages() } }) },
  },
  play: async ({ canvas, userEvent }) => {
    const turn = within(await canvas.findByTestId('stopped-turn'))
    await userEvent.click(turn.getByRole('button', { name: /Stopped after 0:12/ }))
    await expect(turn.getByTestId('work-steps')).toBeVisible()
    await expect(turn.getByText('I found 14 dining purchases in November.')).toBeVisible()
  },
}

function resolvedProposal(status: 'applied' | 'dismissed' | 'undone'): Story {
  return {
    args: ProposalWaiting.args,
    parameters: {
      ...ProposalWaiting.parameters,
      msw: {
        handlers: baseHandlers({
          messages: { [proposalConversation.id]: proposalMessages() },
          resolutions: {
            [proposalConversation.id]: [{
              tool_call_id: 'call-budget',
              status,
              created_ref: status === 'dismissed' ? null : 'budget-story-dining',
              resolved_at: isoAgo(60_000),
              resolved_by: 'user-story',
            }],
          },
        }),
      },
    },
  }
}

export const ProposalApplied: Story = {
  ...resolvedProposal('applied'),
  play: async ({ canvas }) => {
    const turn = within(await canvas.findByTestId('assistant-turn'))
    await expect(await turn.findByText('Applied', { exact: true })).toBeVisible()
    await expect(turn.getByRole('button', { name: 'Undo' })).toBeEnabled()
  },
}

export const ProposalDismissed: Story = {
  ...resolvedProposal('dismissed'),
  play: async ({ canvas }) => {
    const turn = within(await canvas.findByTestId('assistant-turn'))
    await expect(await turn.findByText('Dismissed')).toBeVisible()
    await expect(turn.getByRole('button', { name: 'Ask for a different amount' })).toBeEnabled()
  },
}

export const ProposalUndone: Story = {
  ...resolvedProposal('undone'),
  play: async ({ canvas }) => {
    const turn = within(await canvas.findByTestId('assistant-turn'))
    await expect(await turn.findByText('Changes reversed')).toBeVisible()
  },
}

function ViewerWorkspaceFrame(props: Parameters<typeof WorkspaceFrame>[0]) {
  const workspace = useWorkspace()
  return (
    <WorkspaceContext.Provider value={{ ...workspace, role: 'viewer', canManage: false, canWrite: false }}>
      <WorkspaceFrame {...props} />
    </WorkspaceContext.Provider>
  )
}

export const ReadOnlyViewer: Story = {
  ...ProposalWaiting,
  render: (args) => <ViewerWorkspaceFrame {...args} />,
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByTestId('read-only-chip')).toHaveTextContent('Read only')
    await expect(await canvas.findByText('View only. Ask an editor to apply or dismiss this proposal.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^(Apply|Dismiss)/ })).not.toBeInTheDocument()
    const more = canvas.getByTestId('thread-more')
    await userEvent.click(more)
    const menu = within(await within(more.ownerDocument.body).findByRole('menu'))
    await expect(menu.queryByRole('menuitem', { name: /Rename|Delete/ })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
  },
}

export const LoadError: Story = {
  args: ArchivedThread.args,
  parameters: {
    ...ArchivedThread.parameters,
    msw: {
      handlers: [
        // Archived threads stay in the timeline when reading their history fails.
        http.get('/api/agents/conversations/conv-archived/messages', () => new HttpResponse(null, { status: 500 })),
        ...baseHandlers({ conversations: lifecycleThreads }),
      ],
    },
  },
  play: async ({ canvas }) => {
    const alert = within(await canvas.findByTestId('thread-load-failed', {}, { timeout: 5_000 }))
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeEnabled()
  },
}

export const NoAgents: Story = {
  args: NewThread.args,
  parameters: {
    ...NewThread.parameters,
    msw: {
      handlers: [
        http.get('/api/agents', () => HttpResponse.json([])),
        ...baseHandlers({ conversations: [] }),
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No agents yet')).toBeVisible()
  },
}

export const ThreadShelvesFull: Story = {
  args: ThreadLifecycle.args,
  parameters: {
    ...ThreadLifecycle.parameters,
    msw: {
      handlers: baseHandlers({
        conversations: lifecycleThreads,
        messages: { [diningConversation.id]: diningMessages() },
        activeRuns: [workingRun],
        pending: [{ conversation_id: proposalConversation.id, tool_call_id: 'call-budget', agent_id: finance.id }],
        unread: [{
          conversation_id: 'conv-pinned',
          agent_id: finance.id,
          title: 'Pinned dining review',
          answered_at: isoAgo(30_000),
        }],
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    for (const shelf of ['Snoozed', 'Settled', 'Archived']) {
      await userEvent.click(await canvas.findByRole('button', { name: `${shelf} (1)` }))
    }
    for (const threadId of ['conv-pinned', 'conv-proposal', 'conv-working', 'conv-snoozed', 'conv-settled', 'conv-archived']) {
      await expect(canvas.getByTestId(`thread-row-${threadId}`)).toBeVisible()
    }
    await expect(canvas.getByTestId('thread-unread')).toBeVisible()
  },
}
