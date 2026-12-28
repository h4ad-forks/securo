import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes, useLocation } from 'react-router-dom'
import { renderWithProviders, createTestQueryClient } from '@/test/utils'
import type { Account, Category } from '@/types'
import type { InboxItem, InboxList } from '@/lib/api'

const api = vi.hoisted(() => ({
  inbox: { list: vi.fn(), applyProposal: vi.fn(), dismissProposal: vi.fn() },
  categoryFallback: {
    get: vi.fn(),
    update: vi.fn(),
    runNow: vi.fn(),
    suggestions: vi.fn(),
    accept: vi.fn(),
    reject: vi.fn(),
    decide: vi.fn(),
    similar: vi.fn(),
  },
  categories: { list: vi.fn(), create: vi.fn() },
  categoryGroups: { list: vi.fn() },
  accounts: { list: vi.fn() },
  reconciliation: { suggestions: vi.fn(), accept: vi.fn(), decline: vi.fn() },
  info: { get: vi.fn() },
}))
const role = vi.hoisted(() => ({
  canWrite: true,
  current: { name: 'Personal', timezone: 'America/Sao_Paulo' },
}))
vi.mock('@/lib/api', () => api)
vi.mock('@/contexts/workspace-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/contexts/workspace-context')>()
  return { ...actual, useWorkspace: () => role }
})
vi.mock('@/hooks/use-display-locale', () => ({
  useDisplayLocale: () => 'en-US',
  useDateLocale: () => 'en-US',
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import InboxPage from '@/pages/inbox'

const categories: Category[] = [
  {
    id: 'cat-dining',
    user_id: 'u1',
    group_id: null,
    name: 'Dining',
    icon: 'utensils',
    color: '#f59e0b',
    is_system: false,
    is_hidden: false,
    treat_as_transfer: false,
    is_ignored: false,
  },
  {
    id: 'cat-groceries',
    user_id: 'u1',
    group_id: null,
    name: 'Groceries',
    icon: 'shopping-cart',
    color: '#10b981',
    is_system: false,
    is_hidden: false,
    treat_as_transfer: false,
    is_ignored: false,
  },
]

const account = {
  id: 'acc-1',
  user_id: 'u1',
  connection_id: null,
  external_id: null,
  name: 'North Card',
  display_name: null,
  masked_number: null,
  institution_name: null,
  institution_logo_url: null,
  type: 'credit_card',
  balance: 0,
  current_balance: 0,
  previous_balance: null,
  balance_primary: 0,
  currency: 'BRL',
  credit_limit: null,
  available_credit: null,
  statement_close_day: null,
  payment_due_day: null,
  next_close_date: null,
  next_due_date: null,
  minimum_payment: null,
  card_brand: null,
} as unknown as Account

const budgetItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'proposal:p1',
  type: 'proposal',
  kind: 'update_budget',
  title: 'Raise the Dining budget',
  summary: 'Dining went over plan in 3 of the last 4 months.',
  source: 'Monthly spending review',
  source_kind: 'routine',
  agent_id: 'a1',
  routine_id: 'r1',
  run_id: 'run1',
  conversation_id: null,
  created_at: '2026-12-25T09:00:00Z',
  status: 'pending',
  payload: {
    kind: 'update_budget',
    proposed: { category_name: 'Dining', monthly_limit: 900 },
    target: { monthly_limit: 750 },
    changes: { monthly_limit: 900 },
    currency: 'BRL',
  },
  ...over,
})

const ruleItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'proposal:p2',
  type: 'proposal',
  kind: 'create_rule',
  title: 'Create a rule for Market Sample',
  summary: 'Nine Market Sample purchases were filed by hand in the last 60 days.',
  source: 'Monthly spending review',
  source_kind: 'routine',
  agent_id: 'a1',
  routine_id: 'r1',
  run_id: 'run1',
  conversation_id: null,
  created_at: '2026-12-25T09:00:00Z',
  status: 'pending',
  payload: {
    kind: 'create_rule',
    proposed: {
      name: 'Market Sample',
      conditions_op: 'and',
      conditions: [{ field: 'description', op: 'contains', value: 'Market Sample' }],
      actions: [{ op: 'set_category', value: 'cat-groceries' }],
    },
    matches: [
      { id: 't1', description: 'Market Sample', date: '2026-12-21', amount: 186.4, currency: 'BRL' },
    ],
  },
  ...over,
})

const categoryItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'category_suggestion:tx-1',
  type: 'category_suggestion',
  kind: 'category_suggestion',
  title: 'Categorize Cafe Example',
  summary: 'Suggested category: Dining',
  source: 'Categorize new transactions',
  source_kind: 'routine',
  agent_id: 'a1',
  routine_id: null,
  run_id: null,
  conversation_id: null,
  created_at: '2026-12-26T14:02:00Z',
  status: 'pending',
  payload: {
    transaction_id: 'tx-1',
    description: 'Cafe Example',
    payee: 'Cafe Example',
    date: '2026-12-26',
    amount: 42,
    type: 'debit',
    currency: 'BRL',
    category_id: 'cat-dining',
    category_name: 'Dining',
    confidence: 92,
  },
  ...over,
})

const secondCategoryItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  ...categoryItem(),
  id: 'category_suggestion:tx-2',
  title: 'Categorize Book Shop Sample',
  payload: {
    transaction_id: 'tx-2',
    description: 'Book Shop Sample',
    payee: 'Book Shop Sample',
    date: '2026-12-25',
    amount: 119.9,
    type: 'debit',
    currency: 'BRL',
    category_id: 'cat-groceries',
    category_name: 'Groceries',
    confidence: 74,
    runner_up: 'Dining',
  },
  ...over,
})

const reconciliationItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'reconciliation:rec-1',
  type: 'reconciliation',
  kind: 'reconciliation',
  title: 'Link a payment to North Card',
  summary: 'Possible transfer · Copper Bank',
  source: 'Rules & reconciliation',
  source_kind: 'reconciliation',
  agent_id: null,
  routine_id: null,
  run_id: null,
  conversation_id: null,
  created_at: '2026-12-23T10:00:00Z',
  status: 'pending',
  payload: {
    id: 'rec-1',
    expectation_kind: 'transaction',
    expectation_label: 'North Card bill',
    amount: '1200.00',
    scores: {
      currency: 'BRL',
      amount_exact: true,
      days_apart: 0,
      same_counterparty: true,
    },
    transaction: {
      id: 'tx-9',
      description: 'Copper Bank payment',
      date: '2026-12-23',
      amount: '1200.00',
      currency: 'BRL',
      account_id: 'acc-1',
      type: 'debit',
    },
    covers: [
      {
        expectation_kind: 'invoice',
        expectation_id: 'inv-1',
        label: 'North Card bill',
        amount: '1200.00',
      },
    ],
  },
  ...over,
})

const threadItem = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: 'proposal:p3',
  type: 'proposal',
  kind: 'update_routine',
  title: 'Move Subscription audit to Fridays',
  summary: 'The person asked to move the weekly audit to Friday evenings.',
  source: 'Finance assistant',
  source_kind: 'thread',
  agent_id: 'a1',
  routine_id: 'r2',
  run_id: null,
  conversation_id: 'c1',
  created_at: '2026-12-27T13:40:00Z',
  status: 'pending',
  payload: {
    kind: 'update_routine',
    proposed: { schedule: { frequency: 'weekly', weekdays: [4], time: '18:00' } },
    target: { name: 'Subscription audit', schedule: { frequency: 'weekly', weekdays: [0], time: '08:00' } },
    changes: { schedule: { frequency: 'weekly', weekdays: [4], time: '18:00' } },
  },
  ...over,
})

const listOf = (items: InboxItem[], over: Partial<InboxList> = {}): InboxList => ({
  waiting: items.length,
  counts: {},
  items,
  ...over,
})

function LocationProbe() {
  const location = useLocation()
  return (
    <div data-testid="location" className="sr-only">
      {location.pathname}
      {location.search}
    </div>
  )
}

function renderAt(route = '/inbox', queryClient = createTestQueryClient()) {
  const result = renderWithProviders(
    <Routes>
      <Route path="/inbox" element={<><InboxPage /><LocationProbe /></>} />
      <Route path="/inbox/:itemId" element={<><InboxPage /><LocationProbe /></>} />
    </Routes>,
    { route, queryClient },
  )
  return { ...result, queryClient }
}

function locationText(): string {
  return screen.getByTestId('location').textContent ?? ''
}

beforeEach(() => {
  vi.clearAllMocks()
  role.canWrite = true
  api.info.get.mockResolvedValue({ features: { agents: true } })
  api.categories.list.mockResolvedValue(categories)
  api.categoryGroups.list.mockResolvedValue([])
  api.accounts.list.mockResolvedValue([account])
  api.inbox.list.mockResolvedValue(listOf([]))
  api.categoryFallback.decide.mockResolvedValue({ changed: 1, rule_hints: [] })
  api.categoryFallback.reject.mockResolvedValue({ rejected: 1 })
  api.reconciliation.accept.mockResolvedValue({})
  api.reconciliation.decline.mockResolvedValue({})
})

describe('Inbox queue and selection', () => {
  it('renders the grouped queue, selection from the route and changes selection from a row', async () => {
    const items = [
      budgetItem(),
      ruleItem(),
      categoryItem(),
      reconciliationItem(),
      threadItem(),
    ]
    api.inbox.list.mockResolvedValue(listOf(items, { counts: { routine: 3, thread: 1 } }))
    const { user } = renderAt('/inbox/proposal:p1')

    expect(
      await screen.findByRole('heading', { name: 'Raise the Dining budget' }),
    ).toBeInTheDocument()
    const queue = screen.getByRole('complementary', { name: 'Inbox queue' })
    expect(within(queue).getByText('5 waiting · newest first')).toBeInTheDocument()
    expect(within(queue).getAllByText('Monthly spending review').length).toBeGreaterThan(0)
    expect(within(queue).getAllByText('From a thread').length).toBeGreaterThan(0)
    expect(within(queue).getAllByText('Rules & reconciliation').length).toBeGreaterThan(0)
    expect(
      within(queue).getByRole('button', { name: /Raise the Dining budget/ }),
    ).toHaveAttribute('aria-current', 'page')

    expect(screen.getByText('Waiting for you')).toBeInTheDocument()
    expect(screen.getByText('Budget')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply budget change' })).toBeInTheDocument()
    expect(screen.getByText('Monthly limit')).toBeInTheDocument()
    expect(screen.getByText('Dining')).toBeInTheDocument()

    await user.click(within(queue).getByRole('button', { name: /Create a rule for Market Sample/ }))
    await waitFor(() =>
      expect(decodeURIComponent(locationText())).toContain('/inbox/proposal:p2'),
    )
    expect(
      await screen.findByRole('heading', { name: 'Create a rule for Market Sample' }),
    ).toBeInTheDocument()
    expect(screen.getByText('The rule')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create rule' })).toBeInTheDocument()
    expect(screen.getByText('What it would have filed')).toBeInTheDocument()
  })

  it('accepts the source and item query parameters', async () => {
    api.inbox.list.mockResolvedValue(listOf([categoryItem()]))
    renderAt('/inbox?source=rules&item=category_suggestion:tx-1')

    expect(
      await screen.findByRole('heading', { name: 'Categorize Cafe Example' }),
    ).toBeInTheDocument()
    expect(api.inbox.list).toHaveBeenCalledWith({ source: 'rules' })
    expect(screen.getAllByText('Suggested category').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Accept category' })).toBeInTheDocument()
  })
})

describe('Inbox proposal decisions', () => {
  it('applies a proposal, invalidates the relevant queries and links to the created object', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([budgetItem()]))
    api.inbox.applyProposal.mockResolvedValue({
      id: 'p1',
      status: 'applied',
      applied_ref: 'budget-1',
      applied_kind: 'update_budget',
      payload: {},
    })
    const queryClient = createTestQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { user } = renderAt('/inbox/proposal:p1', queryClient)

    await screen.findByRole('heading', { name: 'Raise the Dining budget' })
    await user.click(screen.getByRole('button', { name: 'Apply budget change' }))

    await waitFor(() => expect(api.inbox.applyProposal).toHaveBeenCalledWith('p1'))
    expect(toast.success).toHaveBeenCalledWith('Change applied')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['inbox'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['agent-routines'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['notifications'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['budgets'] })
    expect((await screen.findAllByText('Applied')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Apply budget change' })).not.toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Open budgets/ })
    expect(link).toHaveAttribute('href', '/budgets')
  })

  it('dismisses a proposal without applying anything', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([budgetItem()]))
    api.inbox.dismissProposal.mockResolvedValue({
      id: 'p1',
      status: 'dismissed',
      applied_ref: null,
      applied_kind: null,
      payload: {},
    })
    const { user } = renderAt('/inbox/proposal:p1')

    await screen.findByRole('heading', { name: 'Raise the Dining budget' })
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))

    await waitFor(() => expect(api.inbox.dismissProposal).toHaveBeenCalledWith('p1'))
    expect(api.inbox.applyProposal).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith('Dismissed')
    expect((await screen.findAllByText('Dismissed')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Nothing changed.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /Open budgets/ })).not.toBeInTheDocument()
  })

  it('shows the conflict message and refreshes the queue when apply returns 409', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([budgetItem()]))
    api.inbox.applyProposal.mockRejectedValue({
      response: { status: 409, data: { detail: 'Proposal changed on the server' } },
    })
    const { user } = renderAt('/inbox/proposal:p1')

    await screen.findByRole('heading', { name: 'Raise the Dining budget' })
    const callsBefore = api.inbox.list.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Apply budget change' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('This proposal changed since it was prepared. The queue was refreshed.')
    await waitFor(() => expect(api.inbox.list.mock.calls.length).toBeGreaterThan(callsBefore))
    expect(screen.getByRole('button', { name: 'Apply budget change' })).toBeEnabled()
  })

  it('shows the conflict message and refreshes the queue when dismiss returns 409', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([budgetItem()]))
    api.inbox.dismissProposal.mockRejectedValue({
      response: { status: 409, data: { detail: 'Proposal already resolved' } },
    })
    const { user } = renderAt('/inbox/proposal:p1')

    await screen.findByRole('heading', { name: 'Raise the Dining budget' })
    const callsBefore = api.inbox.list.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This proposal changed since it was prepared. The queue was refreshed.',
    )
    await waitFor(() => expect(api.inbox.list.mock.calls.length).toBeGreaterThan(callsBefore))
  })

  it('shows the categorize batch table with the target category', async () => {
    const categorizeItem = budgetItem({
      id: 'proposal:p4',
      kind: 'categorize',
      title: 'Categorize 2 new merchants',
      summary: 'Two new merchants from today sync.',
      payload: {
        kind: 'categorize',
        target_category: { id: 'cat-dining', name: 'Dining' },
        affected_count: 2,
        affected: [
          { id: 't1', description: 'Cafe Example', date: '2026-12-26', amount: 42, currency: 'BRL', type: 'debit', confidence: 92 },
          {
            id: 't2',
            description: 'Book Shop Sample',
            date: '2026-12-25',
            amount: 119.9,
            currency: 'BRL',
            type: 'debit',
            confidence: 74,
            runner_up: 'Groceries',
          },
        ],
      },
    })
    api.inbox.list.mockResolvedValue(listOf([categorizeItem]))
    renderAt('/inbox/proposal:p4')

    expect(
      await screen.findByRole('heading', { name: 'Categorize 2 new merchants' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Cafe Example')).toBeInTheDocument()
    expect(screen.getByText('Book Shop Sample')).toBeInTheDocument()
    expect(screen.getByText('1 to check')).toBeInTheDocument()
    expect(screen.getByText('Runner-up: Groceries')).toBeInTheDocument()
    expect(screen.getByText('2 transactions')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply 2 categories' })).toBeInTheDocument()
  })
})

describe('Inbox category suggestions', () => {
  it('accepts a suggestion with the chosen category and invalidates inbox queries', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([categoryItem()]))
    const queryClient = createTestQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { user } = renderAt('/inbox/category_suggestion:tx-1', queryClient)

    await screen.findByRole('heading', { name: 'Categorize Cafe Example' })
    expect(screen.getByText('Cafe Example')).toBeInTheDocument()
    expect(screen.getByText('92% confident')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accept category' }))

    await waitFor(() =>
      expect(api.categoryFallback.decide).toHaveBeenCalledWith([
        { transaction_id: 'tx-1', category_id: 'cat-dining' },
      ]),
    )
    expect(toast.success).toHaveBeenCalledWith('Category applied')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['inbox'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['category-suggestions'] })
    expect((await screen.findAllByText('Accepted')).length).toBeGreaterThan(0)
  })

  it('lets the person pick another category before accepting', async () => {
    api.inbox.list.mockResolvedValue(listOf([categoryItem()]))
    const { user } = renderAt('/inbox/category_suggestion:tx-1')

    await screen.findByRole('heading', { name: 'Categorize Cafe Example' })
    await user.click(screen.getByRole('button', { name: /Category for Cafe Example/ }))
    await user.click(await screen.findByRole('option', { name: /Groceries/ }))
    await user.click(screen.getByRole('button', { name: 'Accept category' }))

    await waitFor(() =>
      expect(api.categoryFallback.decide).toHaveBeenCalledWith([
        { transaction_id: 'tx-1', category_id: 'cat-groceries' },
      ]),
    )
  })

  it('rejects a suggestion', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([categoryItem()]))
    const { user } = renderAt('/inbox/category_suggestion:tx-1')

    await screen.findByRole('heading', { name: 'Categorize Cafe Example' })
    await user.click(screen.getByRole('button', { name: 'Reject' }))

    await waitFor(() =>
      expect(api.categoryFallback.reject).toHaveBeenCalledWith(['tx-1']),
    )
    expect(toast.success).toHaveBeenCalledWith('Suggestion rejected')
    expect((await screen.findAllByText('Rejected')).length).toBeGreaterThan(0)
  })

  it('accepts all pending suggestions when asked', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([categoryItem(), secondCategoryItem()]))
    api.categoryFallback.decide.mockResolvedValue({ changed: 2, rule_hints: [] })
    const { user } = renderAt('/inbox/category_suggestion:tx-1')

    await screen.findByRole('heading', { name: 'Categorize Cafe Example' })
    await user.click(screen.getByRole('button', { name: 'Accept all 2' }))

    await waitFor(() =>
      expect(api.categoryFallback.decide).toHaveBeenCalledWith([
        { transaction_id: 'tx-1', category_id: 'cat-dining' },
        { transaction_id: 'tx-2', category_id: 'cat-groceries' },
      ]),
    )
    expect(toast.success).toHaveBeenCalledWith('Applied 2 categories')
  })
})

describe('Inbox reconciliation suggestions', () => {
  it('shows the match evidence and accepts the match', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([reconciliationItem()]))
    const { user } = renderAt('/inbox/reconciliation:rec-1')

    expect(
      await screen.findByRole('heading', { name: 'Link a payment to North Card' }),
    ).toBeInTheDocument()
    expect(screen.getAllByText('North Card bill').length).toBeGreaterThan(0)
    expect(screen.getByText('Copper Bank payment')).toBeInTheDocument()
    expect(screen.getAllByText('Exact amount').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Same day').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Accept' }))

    await waitFor(() => expect(api.reconciliation.accept).toHaveBeenCalledWith('rec-1'))
    expect(toast.success).toHaveBeenCalledWith('Match accepted')
    expect((await screen.findAllByText('Accepted')).length).toBeGreaterThan(0)
  })

  it('declines the match', async () => {
    const { toast } = await import('sonner')
    api.inbox.list.mockResolvedValue(listOf([reconciliationItem()]))
    const { user } = renderAt('/inbox/reconciliation:rec-1')

    await screen.findByRole('heading', { name: 'Link a payment to North Card' })
    await user.click(screen.getByRole('button', { name: 'Decline' }))

    await waitFor(() => expect(api.reconciliation.decline).toHaveBeenCalledWith('rec-1'))
    expect(toast.success).toHaveBeenCalledWith('Match declined')
    expect((await screen.findAllByText('Declined')).length).toBeGreaterThan(0)
  })
})

describe('Inbox states and permissions', () => {
  it('shows the quiet empty state with links to routines and notifications', async () => {
    api.inbox.list.mockResolvedValue(listOf([]))
    renderAt('/inbox')

    expect(
      await screen.findByRole('heading', { name: "You're all caught up." }),
    ).toBeInTheDocument()
    expect(screen.getByText('No proposals are waiting for you.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open routines' })).toHaveAttribute('href', '/routines')
    expect(screen.getByRole('link', { name: 'View notifications' })).toHaveAttribute(
      'href',
      '/notifications',
    )
    expect(screen.queryByRole('button', { name: 'Apply change' })).not.toBeInTheDocument()
  })

  it('shows the error state with retry', async () => {
    api.inbox.list.mockRejectedValueOnce(new Error('network'))
    api.inbox.list.mockResolvedValueOnce(listOf([]))
    const { user } = renderAt('/inbox')

    expect(
      await screen.findByRole('heading', { name: "Couldn't load Inbox." }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(
      await screen.findByRole('heading', { name: "You're all caught up." }),
    ).toBeInTheDocument()
  })

  it('disables decisions and explains read-only access to a viewer', async () => {
    role.canWrite = false
    api.inbox.list.mockResolvedValue(listOf([budgetItem()]))
    renderAt('/inbox/proposal:p1')

    await screen.findByRole('heading', { name: 'Raise the Dining budget' })
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Apply budget change' })).toBeDisabled()
    expect(screen.getByText('Read only')).toBeInTheDocument()
    expect(
      screen.getByText('Viewers can review items but cannot decide them.'),
    ).toBeInTheDocument()
  })

  it('keeps rules suggestions decidable and says agents are off', async () => {
    api.info.get.mockResolvedValue({ features: { agents: false } })
    api.inbox.list.mockResolvedValue(listOf([categoryItem()]))
    renderAt('/inbox/category_suggestion:tx-1')

    await screen.findByRole('heading', { name: 'Categorize Cafe Example' })
    expect(
      screen.getByText('Agent proposals and routines are off on this server. Rules suggestions still wait here.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accept category' })).toBeEnabled()
  })

  it('shows the off notice in the empty state when agents are disabled', async () => {
    api.info.get.mockResolvedValue({ features: { agents: false } })
    api.inbox.list.mockResolvedValue(listOf([]))
    renderAt('/inbox')

    expect(
      await screen.findByText('Agent proposals and routines are off on this server.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: "You're all caught up." }),
    ).toBeInTheDocument()
  })
})
