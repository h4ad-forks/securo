import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { delay, http, HttpResponse } from 'msw'
import { Route, Routes } from 'react-router-dom'
import { WorkspaceContext, useWorkspace } from '@/contexts/workspace-context'
import type { InboxItem, InboxList, ProposalDecision } from '@/lib/api'
import InboxPage from '@/pages/inbox'
import {
  account,
  budgetItem,
  categories,
  categoryItem,
  reconciliationItem,
  ruleItem,
  secondCategoryItem,
  threadItem,
} from './inbox-fixtures'

function InboxRoutes() {
  return (
    <Routes>
      <Route path="/inbox" element={<InboxPage />} />
      <Route path="/inbox/:itemId" element={<InboxPage />} />
    </Routes>
  )
}

function ViewerInbox() {
  const workspace = useWorkspace()
  return (
    <WorkspaceContext.Provider value={{ ...workspace, role: 'viewer', canManage: false, canWrite: false }}>
      <InboxRoutes />
    </WorkspaceContext.Provider>
  )
}

const meta = {
  title: 'Pages/Inbox',
  component: InboxRoutes,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof InboxRoutes>

export default meta
type Story = StoryObj<typeof meta>

const budget = budgetItem()
const rule = ruleItem()
const routine = threadItem()
const categorySuggestions = [secondCategoryItem(), categoryItem()]
const match = reconciliationItem()

const createBudget = budgetItem({
  id: 'proposal:p4',
  kind: 'create_budget',
  title: 'Set a budget for Groceries',
  summary: 'A monthly limit based on the last three months of grocery spending.',
  source: 'Sample MCP client',
  source_kind: 'external',
  agent_id: null,
  routine_id: null,
  run_id: null,
  payload: {
    kind: 'create_budget',
    proposed: { category_name: 'Groceries', monthly_limit: 650 },
    currency: 'BRL',
  },
})

const categorize = budgetItem({
  id: 'proposal:p5',
  kind: 'categorize',
  title: 'Categorize 4 cafe purchases',
  summary: 'Four new purchases could go under Dining.',
  payload: {
    kind: 'categorize',
    target_category: { id: 'cat-dining', name: 'Dining' },
    affected_count: 4,
    affected: [
      { id: 't1', description: 'Cafe Example', amount: 42, confidence: 96 },
      { id: 't2', description: 'Sample Garden Cafe', amount: 36.5, confidence: 94 },
      { id: 't3', description: 'Example Corner Bakery', amount: 25, confidence: 89 },
      { id: 't4', description: 'Sample Station Kiosk', amount: 19, confidence: 64, runner_up: 'Groceries' },
    ].map((row) => ({ date: '2026-12-26', currency: 'BRL', type: 'debit', ...row })),
  },
})

const mixedQueue = [budget, rule, routine, createBudget, ...categorySuggestions, match]

function listResponse(items: InboxItem[]) {
  const counts: InboxList['counts'] = { all: items.length }
  for (const item of items) counts[item.type] = (counts[item.type] ?? 0) + 1
  return HttpResponse.json<InboxList>({ waiting: items.length, counts, items })
}

const lookupHandlers = [
  http.get('/api/categories', () => HttpResponse.json(categories)),
  http.get('/api/category-groups', () => HttpResponse.json([])),
  http.get('/api/accounts', () => HttpResponse.json([account])),
]

function inboxParameters(items: InboxItem[], selected?: InboxItem, agents = true) {
  return {
    route: selected ? `/inbox/${selected.id}` : '/inbox',
    msw: {
      handlers: [
        http.get('/api/inbox', () => listResponse(items)),
        http.get('/api/info', () => HttpResponse.json({ features: { agents } })),
        ...lookupHandlers,
        http.post('/api/inbox/proposals/:id/:action', ({ params }) => {
          const item = items.find((entry) => entry.id === `proposal:${params.id}`)
          if (!item || (params.action !== 'apply' && params.action !== 'dismiss')) {
            return new HttpResponse(null, { status: 404 })
          }
          const applied = params.action === 'apply'
          return HttpResponse.json<ProposalDecision>({
            id: String(params.id),
            status: applied ? 'applied' : 'dismissed',
            applied_ref: applied ? 'example-result' : null,
            applied_kind: applied ? item.kind : null,
            payload: {},
          })
        }),
        http.post('/api/category-fallback/suggestions/decide', async ({ request }) => {
          const { decisions } = await request.json() as { decisions: unknown[] }
          return HttpResponse.json({ changed: decisions.length, rule_hints: [] })
        }),
        http.post('/api/category-fallback/suggestions/reject', () =>
          HttpResponse.json({ rejected: 1 }),
        ),
        http.post('/api/reconciliation/suggestions/:id/accept', () => HttpResponse.json({})),
        http.post('/api/reconciliation/suggestions/:id/decline', () => HttpResponse.json({})),
      ],
    },
  }
}

function workbench(item: InboxItem, items = [item]): Story {
  return { parameters: inboxParameters(items, item) }
}

export const InboxQueueMixed: Story = { parameters: inboxParameters(mixedQueue) }
export const ProposalBudgetUpdateWorkbench = workbench(budget)
export const ProposalBudgetCreateWorkbench = workbench(createBudget)
export const ProposalRuleWorkbench = workbench(rule)
export const ProposalRoutineWorkbench = workbench(routine)
export const ProposalCategorizeWorkbench = workbench(categorize)

export const ProposalAppliedState: Story = {
  ...workbench(budget),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Apply budget change' }))
    await expect(await canvas.findByRole('link', { name: /Open budgets/ })).toBeVisible()
  },
}

export const ProposalDismissedState: Story = {
  ...workbench(budget),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Dismiss' }))
    await expect(await canvas.findByText('Nothing to decide')).toBeVisible()
  },
}

export const CategorySuggestionWorkbench = workbench(categorySuggestions[0], categorySuggestions)
export const ReconciliationWorkbench = workbench(match)
export const InboxEmpty: Story = { parameters: inboxParameters([]) }

export const InboxLoading: Story = {
  parameters: {
    route: '/inbox',
    msw: {
      handlers: [
        http.get('/api/inbox', async () => {
          await delay('infinite')
          return listResponse([])
        }),
      ],
    },
  },
}

export const InboxError: Story = {
  parameters: {
    route: '/inbox',
    msw: {
      handlers: [http.get('/api/inbox', () => new HttpResponse(null, { status: 500 }))],
    },
  },
}

export const InboxReadOnly: Story = {
  ...workbench(budget),
  render: () => <ViewerInbox />,
}

export const InboxAgentsOff: Story = {
  parameters: inboxParameters(categorySuggestions, categorySuggestions[0], false),
}

export const InboxSearch: Story = {
  ...InboxQueueMixed,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByRole('textbox', { name: 'Search proposals' }), 'Market Sample')
    await expect(await canvas.findByRole('button', { name: /Create a rule for Market Sample/ })).toBeVisible()
  },
}

export const InboxMobile: Story = {
  ...workbench(budget, mixedQueue),
  globals: { viewport: { value: 'mobile2', isRotated: false } },
}
