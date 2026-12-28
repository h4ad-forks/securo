import type { Meta, StoryObj } from '@storybook/react-vite'
import { delay, http, HttpResponse } from 'msw'
import { useContext } from 'react'
import { WorkspaceContext } from '@/contexts/workspace-context'
import type { AgentRoutine, InboxItem, InboxList, ProposalDecision, RoutineRun, RoutineRunSummary } from '@/lib/api'
import RoutinesPage from '@/pages/routines'
import { financeAgent, storyDate } from './assistant-story-fixtures'

const monthlyRun: RoutineRunSummary = {
  id: 'story-december',
  status: 'reported',
  trigger: 'schedule',
  report_title: 'December spending review',
  error: null,
  reason: null,
  conversation_id: null,
  created_at: storyDate,
  started_at: storyDate,
  finished_at: '2026-12-25T12:00:18Z',
  duration_ms: 18_000,
  proposal_count: 2,
}

const monthlyReview: AgentRoutine = {
  id: 'story-monthly',
  agent_id: financeAgent.id,
  name: 'Monthly spending review',
  instructions: 'Compare spending against the monthly budget and flag changes for Alex to review.',
  kind: 'agent',
  trigger: { kind: 'schedule' },
  approval: 'ask',
  schedule: { frequency: 'monthly', day: 25, time: '09:00' },
  notify: 'new',
  active: true,
  paused_reason: null,
  next_run_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
  last_run_at: storyDate,
  created_by: 'user-story',
  mine: true,
  can_manage: true,
  last_run: monthlyRun,
}

const categorize: AgentRoutine = {
  ...monthlyReview,
  id: 'story-categorize',
  name: 'Categorize new transactions',
  instructions: 'File repeat merchants and send unfamiliar merchants to Inbox.',
  kind: 'categorize_transactions',
  trigger: { kind: 'event', event: 'transactions_arrived' },
  approval: 'repeat_merchants',
  schedule: null,
  next_run_at: null,
  last_run_at: null,
  last_run: null,
}

const routines: AgentRoutine[] = [
  monthlyReview,
  categorize,
  {
    ...monthlyReview,
    id: 'story-subscriptions',
    name: 'Weekly subscription audit',
    instructions: 'List recurring subscriptions and their prices.',
    schedule: { frequency: 'weekly', weekdays: [0], time: '08:00' },
    active: false,
    next_run_at: null,
    last_run_at: null,
    last_run: null,
  },
]

function proposal(id: string, kind: string, title: string, summary: string): InboxItem {
  return {
    id: `proposal:${id}`,
    type: 'proposal',
    kind,
    title,
    summary,
    source: monthlyReview.name,
    source_kind: 'routine',
    agent_id: financeAgent.id,
    routine_id: monthlyReview.id,
    run_id: monthlyRun.id,
    conversation_id: null,
    created_at: storyDate,
    status: 'pending',
    payload: {},
  }
}

const proposals = [
  proposal('dining', 'budget_change', 'Raise the dining budget', 'Increase the monthly limit from R$ 320 to R$ 380.'),
  proposal('groceries', 'rule', 'Create a rule for Cedar Market', 'Categorize payments to Cedar Market as Groceries.'),
]

const report: RoutineRun = {
  ...monthlyRun,
  routine_id: monthlyReview.id,
  report: 'Dining reached **R$ 372** against a R$ 320 budget. Groceries stayed within plan.\n\nReview the budget adjustment and the new merchant rule below.',
  proposals,
}

type RoutinesState = 'ready' | 'empty' | 'viewer' | 'error' | 'loading'
type Decision = 'applied' | 'dismissed'

function routineHandlers(state: RoutinesState, decisions: Map<string, Decision>) {
  const items = () => proposals.map((item) => ({ ...item, status: decisions.get(item.id) ?? item.status }))

  return [
    http.get('/api/agents', () => HttpResponse.json([financeAgent])),
    http.get('/api/timezones', () => HttpResponse.json({ default: 'America/Sao_Paulo', available: ['America/Sao_Paulo'] })),
    http.get('/api/agents/routines', async () => {
      if (state === 'loading') await delay('infinite')
      if (state === 'error') return new HttpResponse(null, { status: 503 })
      if (state === 'empty') return HttpResponse.json([])
      return HttpResponse.json(state === 'viewer'
        ? routines.map((routine) => ({ ...routine, mine: false, can_manage: false }))
        : routines)
    }),
    http.get('/api/agents/routines/:id/runs', ({ params }) =>
      HttpResponse.json(params.id === monthlyReview.id ? [monthlyRun] : [])),
    http.get('/api/agents/routines/runs/:runId', ({ params }) =>
      params.runId === monthlyRun.id
        ? HttpResponse.json({ ...report, proposals: items() })
        : new HttpResponse(null, { status: 404 })),
    http.get('/api/inbox', () => {
      const pending = state === 'empty' ? [] : items().filter((item) => item.status === 'pending')
      return HttpResponse.json({
        waiting: pending.length,
        counts: { proposal: pending.length },
        items: pending,
      } satisfies InboxList)
    }),
    http.post('/api/inbox/proposals/:id/:decision', ({ params }) => {
      const item = proposals.find((entry) => entry.id === `proposal:${params.id}`)
      const { decision } = params
      if (!item || (decision !== 'apply' && decision !== 'dismiss')) {
        return new HttpResponse(null, { status: 404 })
      }
      const status = decision === 'apply' ? 'applied' : 'dismissed'
      decisions.set(item.id, status)
      return HttpResponse.json({
        id: String(params.id),
        status,
        applied_ref: null,
        applied_kind: null,
        payload: item.payload,
      } satisfies ProposalDecision)
    }),
  ]
}

function ReadOnlyRoutines() {
  const workspace = useContext(WorkspaceContext)
  if (!workspace) throw new Error('Expected the Storybook workspace provider')

  const current = workspace.current ? { ...workspace.current, role: 'viewer' as const } : null
  const viewer = {
    ...workspace,
    current,
    workspaces: current ? [current] : [],
    role: 'viewer' as const,
    canWrite: false,
    canManage: false,
  }
  return (
    <WorkspaceContext.Provider value={viewer}>
      <RoutinesPage />
    </WorkspaceContext.Provider>
  )
}

const meta = {
  title: 'Agents/Pages/Routines',
  component: RoutinesPage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof RoutinesPage>

export default meta
type Story = StoryObj<typeof meta>

function at(route: string, state: RoutinesState = 'ready'): Story {
  const decisions = new Map<string, Decision>()
  return {
    beforeEach: () => { decisions.clear() },
    parameters: { route, msw: { handlers: routineHandlers(state, decisions) } },
  }
}

export const RoutinesOverview = at('/routines')
export const RoutinesOverviewEmpty = at('/routines', 'empty')
export const RoutineDetail = at('/routines/story-monthly')
export const RoutineBuilderCategorize = at('/routines/new?template=categorize')
export const RoutineBuilderSchedule = at('/routines/new?template=monthly-review')
export const RoutineBuilderManual = at('/routines/new?template=custom')
export const RoutineRunReport = at('/routines/story-monthly/runs/story-december')
export const RoutinesReadOnly: Story = {
  ...at('/routines/story-monthly', 'viewer'),
  render: () => <ReadOnlyRoutines />,
}
export const RoutinesError = at('/routines', 'error')
export const RoutinesLoading = at('/routines', 'loading')
