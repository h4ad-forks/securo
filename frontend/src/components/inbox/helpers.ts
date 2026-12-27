import type { TFunction } from 'i18next'
import type { Account, Category, RuleConditionNode } from '@/types'
import type { InboxItem, RoutineSchedule } from '@/lib/api'
import type { ProposalData, ProposalKind } from '@/lib/agent-proposals'
import { conditionSummary } from '@/lib/rule-summary'
import { describeSchedule } from '@/lib/routine-schedule'
import { formatCurrency } from '@/lib/format'
import { getAccountName } from '@/lib/account-utils'

export type JsonRecord = Record<string, unknown>

export function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : {}
}

export function asString(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() ? value : null
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

export function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function nameOf(value: unknown): string | null {
  if (typeof value === 'string') return asString(value)
  const record = asRecord(value)
  return asString(record.name) ?? asString(record.label) ?? asString(record.title)
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The id after its unified prefix, e.g. `proposal:<uuid>` -> `<uuid>`. */
export function afterPrefix(id: string): string {
  const index = id.indexOf(':')
  return index >= 0 ? id.slice(index + 1) : id
}

export function proposalIdFromItem(item: InboxItem): string {
  const payload = asRecord(item.payload)
  const explicit = asString(payload.proposal_id) ?? asString(payload.id)
  if (item.id.startsWith('proposal:')) return item.id.slice('proposal:'.length)
  return explicit ?? item.id
}

export function reconciliationIdFromItem(item: InboxItem): string {
  const payload = asRecord(item.payload)
  const nested = asRecord(payload.suggestion ?? payload.reconciliation)
  if (item.id.startsWith('reconciliation:')) return item.id.slice('reconciliation:'.length)
  return (
    asString(payload.id) ??
    asString(nested.id) ??
    afterPrefix(item.id)
  )
}

// ── Source grouping ────────────────────────────────────────────────────────

export type SourceBucket = 'routine' | 'thread' | 'external' | 'rules'

export function inboxSourceBucket(item: InboxItem): SourceBucket {
  if (item.source_kind === 'thread') return 'thread'
  if (item.source_kind === 'external') return 'external'
  if (item.source_kind === 'rules' || item.source_kind === 'reconciliation') return 'rules'
  if (item.type === 'category_suggestion' || item.type === 'reconciliation') return 'rules'
  return 'routine'
}

export interface InboxGroup {
  key: string
  label: string
  bucket: SourceBucket
  items: InboxItem[]
}

export function groupInboxItems(items: InboxItem[], t: TFunction): InboxGroup[] {
  const groups = new Map<string, InboxGroup>()
  for (const item of items) {
    const bucket = inboxSourceBucket(item)
    let key: string
    let label: string
    if (bucket === 'thread') {
      key = 'thread'
      label = t('inbox.groups.thread', 'From a thread')
    } else if (bucket === 'external') {
      key = 'external'
      label = t('inbox.groups.external', 'External MCP')
    } else if (bucket === 'rules') {
      key = 'rules'
      label = t('inbox.groups.rules', 'Rules & reconciliation')
    } else {
      const name = asString(item.source) ?? t('inbox.groups.routines', 'Routines')
      key = `routine:${name}`
      label = name
    }
    const existing = groups.get(key)
    if (existing) existing.items.push(item)
    else groups.set(key, { key, label, bucket, items: [item] })
  }
  return [...groups.values()]
}

export function inboxSourceLabel(item: InboxItem, t: TFunction): string {
  switch (inboxSourceBucket(item)) {
    case 'thread':
      return t('inbox.source.thread', 'Thread')
    case 'external':
      return t('inbox.source.external', 'External MCP')
    case 'rules':
      return t('inbox.source.rules', 'Rules & reconciliation')
    default:
      return t('inbox.source.routine', 'Routine')
  }
}

export function inboxAgentName(item: InboxItem): string | null {
  const raw = asRecord(item.payload)
  const nested = asRecord(raw.proposal)
  const agent = asRecord(raw.agent)
  const explicit =
    asString(raw.agent_name) ??
    asString(nested.agent_name) ??
    asString(agent.name) ??
    asString(raw.assistant_name)
  if (explicit) return explicit
  const source = asString(item.source)
  if (source && source.startsWith('Thread with ')) return source.slice('Thread with '.length)
  return null
}

export function inboxAgentColor(item: InboxItem): string | null {
  const raw = asRecord(item.payload)
  const nested = asRecord(raw.proposal)
  const agent = asRecord(raw.agent)
  return (
    asString(raw.agent_color) ??
    asString(nested.agent_color) ??
    asString(agent.color)
  )
}

// ── Labels and labels of kinds ────────────────────────────────────────────

const PROPOSAL_KIND_LABELS: Record<string, [string, string]> = {
  categorize: ['inbox.kind.categorize', 'Categorize'],
  create_budget: ['inbox.kind.budget', 'Budget'],
  update_budget: ['inbox.kind.budget', 'Budget'],
  delete_budget: ['inbox.kind.budget', 'Budget'],
  create_rule: ['inbox.kind.rule', 'Rule'],
  create_payee_rule: ['inbox.kind.rule', 'Rule'],
  update_rule: ['inbox.kind.rule', 'Rule'],
  delete_rule: ['inbox.kind.rule', 'Rule'],
  create_routine: ['inbox.kind.routine', 'Routine change'],
  update_routine: ['inbox.kind.routine', 'Routine change'],
  delete_routine: ['inbox.kind.routine', 'Routine change'],
  run_routine: ['inbox.kind.routine', 'Routine'],
  create_goal: ['inbox.kind.goal', 'Goal'],
  update_goal: ['inbox.kind.goal', 'Goal'],
  create_transaction: ['inbox.kind.transaction', 'Transaction'],
  update_transaction: ['inbox.kind.transaction', 'Transaction'],
  update_transaction_notes: ['inbox.kind.transaction', 'Transaction'],
  link_transfer: ['inbox.kind.transaction', 'Transfer'],
  unlink_transfer: ['inbox.kind.transaction', 'Transfer'],
  create_payee: ['inbox.kind.payee', 'Payee'],
  update_payee: ['inbox.kind.payee', 'Payee'],
  merge_payees: ['inbox.kind.payee', 'Payee'],
  create_category: ['inbox.kind.category', 'Category'],
  create_category_group: ['inbox.kind.category', 'Category'],
  create_recurring_transaction: ['inbox.kind.recurring', 'Recurring'],
  update_recurring_transaction: ['inbox.kind.recurring', 'Recurring'],
  cancel_recurring_transaction: ['inbox.kind.recurring', 'Recurring'],
  create_asset: ['inbox.kind.asset', 'Asset'],
  update_asset: ['inbox.kind.asset', 'Asset'],
  archive_assets: ['inbox.kind.asset', 'Asset'],
  asset_purchase_backfill: ['inbox.kind.asset', 'Asset'],
  create_manual_account: ['inbox.kind.account', 'Account'],
  update_manual_account: ['inbox.kind.account', 'Account'],
}

export function proposalKindLabel(kind: string, t: TFunction): string {
  const entry = PROPOSAL_KIND_LABELS[kind]
  if (entry) return t(entry[0], entry[1])
  return t('inbox.kind.proposal', 'Proposal')
}

export function inboxItemTypeLabel(item: InboxItem, t: TFunction): string {
  if (item.type === 'category_suggestion') {
    return t('inbox.kind.categorySuggestion', 'Suggested category')
  }
  if (item.type === 'reconciliation') {
    return reconciliationKindLabel(reconciliationFromItem(item), t)
  }
  return proposalKindLabel(item.kind, t)
}

export function reconciliationKindLabel(view: ReconciliationView, t: TFunction): string {
  switch (view.expectationKind) {
    case 'transaction':
      return t('inbox.kind.reconciliationTransfer', 'Possible transfer')
    case 'invoice':
      return t('inbox.kind.reconciliationInvoice', 'Possible invoice match')
    case 'recurring':
      return t('inbox.kind.reconciliationRecurring', 'Possible recurring match')
    default:
      return t('inbox.kind.reconciliation', 'Reconciliation')
  }
}

export function proposalPrimaryLabel(
  kind: string,
  affectedCount: number | null,
  t: TFunction,
): string {
  switch (kind) {
    case 'categorize':
      return affectedCount && affectedCount > 0
        ? t('inbox.action.applyCategories', {
            count: affectedCount,
            defaultValue: 'Apply {{count}} categories',
          })
        : t('inbox.action.applyCategoriesGeneric', 'Apply categories')
    case 'create_budget':
    case 'update_budget':
    case 'delete_budget':
      return t('inbox.action.applyBudget', 'Apply budget change')
    case 'create_rule':
    case 'create_payee_rule':
      return t('inbox.action.createRule', 'Create rule')
    case 'update_rule':
    case 'delete_rule':
      return t('inbox.action.applyRule', 'Apply rule change')
    case 'create_routine':
      return t('inbox.action.createRoutine', 'Create routine')
    case 'update_routine':
    case 'delete_routine':
      return t('inbox.action.applyRoutine', 'Apply routine change')
    case 'run_routine':
      return t('inbox.action.runRoutine', 'Run routine')
    default:
      return t('inbox.action.applyChange', 'Apply change')
  }
}

export function createdObjectLink(
  kind: string | null | undefined,
  t: TFunction,
): { href: string; label: string } | null {
  const k = (kind ?? '').toLowerCase()
  if (k.includes('budget')) return { href: '/budgets', label: t('inbox.link.openBudgets', 'Open budgets') }
  if (k.includes('rule')) return { href: '/rules', label: t('inbox.link.openRules', 'Open rules') }
  if (k.includes('routine')) return { href: '/routines', label: t('inbox.link.openRoutines', 'Open routines') }
  if (k.includes('transaction') || k === 'categorize' || k.includes('transfer')) {
    return { href: '/transactions', label: t('inbox.link.openTransactions', 'Open transactions') }
  }
  if (k.includes('goal')) return { href: '/goals', label: t('inbox.link.openGoals', 'Open goals') }
  if (k.includes('asset')) return { href: '/assets', label: t('inbox.link.openAssets', 'Open assets') }
  if (k.includes('payee')) return { href: '/payees', label: t('inbox.link.openPayees', 'Open payees') }
  if (k.includes('category')) return { href: '/categories', label: t('inbox.link.openCategories', 'Open categories') }
  if (k.includes('recurring')) return { href: '/recurring', label: t('inbox.link.openRecurring', 'Open recurring') }
  if (k.includes('account')) return { href: '/accounts', label: t('inbox.link.openAccounts', 'Open accounts') }
  return null
}

// ── Origin links ──────────────────────────────────────────────────────────

export function inboxRoutineHref(item: InboxItem): string | null {
  return item.routine_id ? `/routines/${encodeURIComponent(item.routine_id)}` : null
}

export function inboxRunHref(item: InboxItem): string | null {
  if (!item.routine_id || !item.run_id) return null
  return `/routines/${encodeURIComponent(item.routine_id)}/runs/${encodeURIComponent(item.run_id)}`
}

export function inboxThreadHref(item: InboxItem): string | null {
  return item.conversation_id ? `/assistant?thread=${encodeURIComponent(item.conversation_id)}` : null
}

export function inboxSourceHref(item: InboxItem): string | null {
  if (item.type === 'category_suggestion') return '/transactions'
  if (inboxSourceBucket(item) === 'rules') return '/rules'
  return inboxRoutineHref(item) ?? inboxThreadHref(item)
}

export function inboxOriginRoute(item: InboxItem): { primary: { href: string; label: string } | null; thread: string | null; run: string | null } {
  if (item.source_kind === 'thread' && item.conversation_id) {
    return {
      primary: { href: `/assistant?thread=${encodeURIComponent(item.conversation_id)}`, label: 'thread' },
      thread: `/assistant?thread=${encodeURIComponent(item.conversation_id)}`,
      run: inboxRunHref(item),
    }
  }
  if (item.routine_id) {
    return {
      primary: { href: `/routines/${encodeURIComponent(item.routine_id)}`, label: 'routine' },
      thread: inboxThreadHref(item),
      run: inboxRunHref(item),
    }
  }
  if (item.conversation_id) {
    return {
      primary: { href: `/assistant?thread=${encodeURIComponent(item.conversation_id)}`, label: 'thread' },
      thread: inboxThreadHref(item),
      run: null,
    }
  }
  const rules = inboxSourceHref(item)
  return {
    primary: rules ? { href: rules, label: 'source' } : null,
    thread: null,
    run: null,
  }
}

export function topBarLink(item: InboxItem, t: TFunction): { href: string; label: string } | null {
  if (item.source_kind === 'thread' && item.conversation_id) {
    return {
      href: `/assistant?thread=${encodeURIComponent(item.conversation_id)}`,
      label: t('inbox.link.openThread', 'Open thread'),
    }
  }
  if (item.routine_id) {
    return {
      href: `/routines/${encodeURIComponent(item.routine_id)}`,
      label: t('inbox.link.openRoutine', 'Open routine'),
    }
  }
  if (item.conversation_id) {
    return {
      href: `/assistant?thread=${encodeURIComponent(item.conversation_id)}`,
      label: t('inbox.link.openThread', 'Open thread'),
    }
  }
  if (item.type === 'category_suggestion') {
    return { href: '/transactions', label: t('inbox.link.openTransactions', 'Open transactions') }
  }
  if (inboxSourceBucket(item) === 'rules') {
    return { href: '/rules', label: t('inbox.link.openRules', 'Open rules') }
  }
  return null
}

// ── Time and date ─────────────────────────────────────────────────────────

export function localeFor(language: string | undefined): string {
  if (!language || language === 'en') return 'en-US'
  return language
}

export function formatRelativeTime(
  value: string | null | undefined,
  locale: string,
  t: TFunction,
): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const diff = Date.now() - date.getTime()
  if (diff < 0) return formatShortDate(date, locale)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return t('inbox.time.justNow', 'now')
  if (minutes < 60) return t('inbox.time.minutes', { count: minutes, defaultValue: '{{count}}m' })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('inbox.time.hours', { count: hours, defaultValue: '{{count}}h' })
  const days = Math.floor(hours / 24)
  if (days < 7) return t('inbox.time.days', { count: days, defaultValue: '{{count}}d' })
  return formatShortDate(date, locale)
}

export function formatShortDate(date: Date, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

export function formatDateTime(
  value: string | null | undefined,
  locale: string,
  t: TFunction,
): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  try {
    const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date)
    if (sameDay) return t('inbox.time.today', { time, defaultValue: 'Today, {{time}}' })
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
  } catch {
    return date.toISOString()
  }
}

export function formatDateValue(value: string | null | undefined, locale: string): string | null {
  if (!value) return null
  if (/^\d{4}-\d{2}$/.test(value)) {
    const date = new Date(`${value}-01T00:00:00`)
    if (Number.isNaN(date.getTime())) return value
    try {
      return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date)
    } catch {
      return value
    }
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value)
  if (Number.isNaN(date.getTime())) return value
  try {
    return /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)
      : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
  } catch {
    return value
  }
}

// ── Proposal payload helpers ──────────────────────────────────────────────

export function proposalPayload(item: InboxItem): JsonRecord {
  const raw = asRecord(item.payload)
  const nested = asRecord(raw.proposal)
  return Object.keys(nested).length > 0 ? { ...raw, ...nested } : raw
}

export interface ProposalParts {
  proposed: JsonRecord
  target: JsonRecord
  changes: JsonRecord
  before: JsonRecord
  changeLabels: Record<string, { before?: string | null; after?: string | null }>
}

const PROPOSAL_META_KEYS = new Set([
  'kind', 'title', 'summary', 'proposal', 'reasons', 'reason', 'why', 'evidence',
  'affected', 'affected_count', 'target_category', 'matches', 'preview',
  'transactions', 'history', 'raw', 'proposal_id', 'source', 'source_kind',
])

export function proposalParts(p: JsonRecord): ProposalParts {
  let proposed = asRecord(p.proposed)
  const target = asRecord(p.target)
  const changes = asRecord(p.changes)
  const before = { ...target, ...asRecord(p.before), ...asRecord(p.current), ...asRecord(p.old) }
  const changeLabels = asRecord(p.change_labels) as Record<string, { before?: string | null; after?: string | null }>
  if (
    Object.keys(proposed).length === 0 &&
    Object.keys(target).length === 0 &&
    Object.keys(changes).length === 0
  ) {
    const flat: JsonRecord = {}
    for (const [key, value] of Object.entries(p)) {
      if (!PROPOSAL_META_KEYS.has(key)) flat[key] = value
    }
    proposed = flat
  }
  return { proposed, target, changes, before, changeLabels }
}

export function proposalCurrency(p: JsonRecord, parts?: ProposalParts): string {
  const resolved = parts ?? proposalParts(p)
  return (
    asString(p.currency) ??
    asString(resolved.proposed.currency) ??
    asString(resolved.changes.currency) ??
    asString(resolved.target.currency) ??
    'USD'
  )
}

export interface FormatContext {
  t: TFunction
  lang: string
  locale: string
  currency: string
  categories: Category[]
  accounts: Account[]
  conditionsOp?: string
}

export function isAmountKey(key: string): boolean {
  return /(^|_)(amount|limit|spent|target|expected|balance|total|value|price|cost|income|budget|goal)($|_)/.test(key)
}

function humanizeKey(key: string): string {
  return key.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

const FIELD_FALLBACKS: Record<string, string> = {
  name: 'Name',
  amount: 'Amount',
  currency: 'Currency',
  category_id: 'Category',
  category: 'Category',
  monthly_limit: 'Monthly limit',
  limit: 'Monthly limit',
  limit_amount: 'Monthly limit',
  budget_amount: 'Monthly limit',
  month: 'Month',
  start_month: 'Starts',
  start_date: 'Starts',
  instructions: 'Instructions',
  schedule: 'Runs',
  trigger: 'Trigger',
  approval: 'Approval',
  notify: 'Reports',
  is_active: 'Status',
  active: 'Status',
  priority: 'Priority',
  conditions: 'When',
  conditions_op: 'Match',
  actions: 'Then',
  payee: 'Payee',
  payee_id: 'Payee',
  description: 'Description',
  date: 'Date',
  notes: 'Notes',
  account_id: 'Account',
  type: 'Type',
  status: 'Status',
  is_ignored: 'Ignored',
  exclude_from_pnl: 'Exclude from reports',
  payments: 'Payments',
  day: 'Day',
  time: 'Time',
  weekdays: 'Days',
  every: 'Every',
  at: 'At',
  frequency: 'Frequency',
  rule_id: 'Rule',
  routine_id: 'Routine',
  agent_id: 'Agent',
  color: 'Color',
  is_income: 'Income',
  exclude_from_budget: 'Exclude from budget',
  budget_id: 'Budget',
  goal_id: 'Goal',
  target_amount: 'Target amount',
  target_date: 'Target date',
  current_amount: 'Current amount',
  opened: 'Opened on',
  applies_to: 'Applies to',
}

export function fieldLabel(key: string, t: TFunction): string {
  return t(`inbox.field.${key}`, FIELD_FALLBACKS[key] ?? humanizeKey(key))
}

export function approvalLabel(value: unknown, t: TFunction): string | null {
  if (value === 'ask') return t('inbox.approval.ask', 'Ask me first')
  if (value === 'repeat_merchants') {
    return t('inbox.approval.repeat', 'File repeat merchants automatically')
  }
  if (value === 'apply_all') return t('inbox.approval.all', 'Apply every answer')
  return asString(value)
}

export function triggerLabel(value: unknown, t: TFunction): string | null {
  if (value === 'schedule') return t('inbox.trigger.schedule', 'Schedule')
  if (value === 'manual') return t('inbox.trigger.manual', 'Manual only')
  if (value === 'event' || value === 'transactions_arrived') {
    return t('inbox.trigger.transactionsArrived', 'When transactions arrive')
  }
  if (value === 'budget_80') return t('inbox.trigger.budget80', 'When a budget crosses 80%')
  if (value === 'month_closed') return t('inbox.trigger.monthClosed', 'When the month closes')
  const record = asRecord(value)
  if (Object.keys(record).length > 0) {
    const kind = asString(record.kind)
    if (kind === 'event') {
      const event = asString(record.event)
      if (event === 'budget_80') return t('inbox.trigger.budget80', 'When a budget crosses 80%')
      if (event === 'month_closed') return t('inbox.trigger.monthClosed', 'When the month closes')
      return t('inbox.trigger.transactionsArrived', 'When transactions arrive')
    }
    if (kind === 'schedule') return t('inbox.trigger.schedule', 'Schedule')
    if (kind === 'manual') return t('inbox.trigger.manual', 'Manual only')
  }
  return asString(value)
}

export function isRoutineSchedule(value: unknown): value is RoutineSchedule {
  const record = asRecord(value)
  return typeof record.frequency === 'string' &&
    ['hourly', 'daily', 'weekly', 'monthly', 'once'].includes(record.frequency)
}

export function categoryNameForId(
  value: unknown,
  categories: Category[],
): string | null {
  const direct = nameOf(value)
  if (direct) return direct
  const id = asString(value)
  if (!id) return null
  return categories.find((category) => category.id === id)?.name ?? null
}

export function summarizeRuleActions(
  actions: unknown,
  t: TFunction,
  categories: Category[] = [],
): string {
  if (!Array.isArray(actions)) return actions == null ? '' : String(actions)
  return actions
    .map((entry) => {
      const action = asRecord(entry)
      const op = asString(action.op)
      const value = action.value
      switch (op) {
        case 'set_category': {
          const name = categoryNameForId(value, categories) ?? asString(value) ?? ''
          return t('inbox.rule.action.category', {
            category: name,
            defaultValue: 'Set category to {{category}}',
          })
        }
        case 'set_payee':
          return t('inbox.rule.action.payee', {
            payee: asString(value) ?? '',
            defaultValue: 'Set payee to {{payee}}',
          })
        case 'set_description':
          return t('inbox.rule.action.description', {
            value: asString(value) ?? '',
            defaultValue: 'Set description to {{value}}',
          })
        case 'append_notes':
          return t('inbox.rule.action.notes', {
            value: asString(value) ?? '',
            defaultValue: 'Append notes: {{value}}',
          })
        case 'ignore':
          return t('inbox.rule.action.ignore', 'Ignore transaction')
        case 'hide_from_dashboard':
          return t('inbox.rule.action.hide', 'Hide from dashboard')
        case 'add_to_group':
          return t('inbox.rule.action.group', 'Add to shared group')
        case 'link_to_asset':
          return t('inbox.rule.action.asset', 'Link to holding')
        default:
          return op ? fieldLabel(op, t) : ''
      }
    })
    .filter(Boolean)
    .join('; ')
}

export function formatFieldValue(value: unknown, key: string, ctx: FormatContext): string {
  if (value === null || value === undefined || value === '') {
    return ctx.t('inbox.detail.empty', 'None')
  }
  if (typeof value === 'boolean') {
    return value ? ctx.t('inbox.detail.yes', 'Yes') : ctx.t('inbox.detail.no', 'No')
  }
  if (key === 'schedule') {
    if (isRoutineSchedule(value)) {
      try {
        return describeSchedule(value, ctx.t, ctx.lang)
      } catch {
        return formatFieldValue(value, '', ctx)
      }
    }
    return triggerLabel(value, ctx.t) ?? formatFieldValue(value, '', ctx)
  }
  if (key === 'trigger') return triggerLabel(value, ctx.t) ?? ctx.t('inbox.detail.empty', 'None')
  if (key === 'approval') return approvalLabel(value, ctx.t) ?? String(value)
  if (key === 'conditions' && Array.isArray(value)) {
    try {
      return conditionSummary(value as RuleConditionNode[], ctx.conditionsOp ?? 'and', ctx.t)
    } catch {
      return value.map((entry) => formatFieldValue(entry, '', ctx)).join(', ')
    }
  }
  if (key === 'actions') return summarizeRuleActions(value, ctx.t, ctx.categories)
  if (key === 'notify') {
    if (value === 'new') return ctx.t('inbox.notify.new', 'Only when there is news')
    if (value === 'always') return ctx.t('inbox.notify.always', 'After every run')
    return String(value)
  }
  if (key === 'is_active' || key === 'active') {
    return value
      ? ctx.t('inbox.detail.active', 'Active')
      : ctx.t('inbox.detail.inactive', 'Paused')
  }
  if ((key === 'category_id' || key === 'category') && typeof value === 'string') {
    return categoryNameForId(value, ctx.categories) ?? value
  }
  if ((key === 'account_id' || key === 'account') && typeof value === 'string') {
    const account = ctx.accounts.find((entry) => entry.id === value)
    return account ? getAccountName(account) : value
  }
  if (key === 'conditions_op') {
    if (value === 'or') return ctx.t('inbox.detail.matchAny', 'Any condition')
    if (value === 'and') return ctx.t('inbox.detail.matchAll', 'All conditions')
  }
  if (isAmountKey(key)) {
    const amount = asNumber(value)
    if (amount !== null) return formatCurrency(amount, ctx.currency, ctx.locale)
  }
  if (key === 'date' || key.endsWith('_date') || key === 'start_month' || key === 'month') {
    const formatted = formatDateValue(asString(value), ctx.locale)
    if (formatted) return formatted
  }
  if (Array.isArray(value)) {
    return value.map((entry) => formatFieldValue(entry, '', ctx)).join(', ')
  }
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  const record = asRecord(value)
  if (record.name) return String(record.name)
  if (record.label) return String(record.label)
  return Object.entries(record)
    .map(([nestedKey, nestedValue]) => {
      const label = fieldLabel(nestedKey, ctx.t)
      return `${label}: ${formatFieldValue(nestedValue, nestedKey, ctx)}`
    })
    .join(' · ')
}

export interface DetailRow {
  label: string
  before?: string
  after: string
}

export function buildProposalRows(
  p: JsonRecord,
  ctx: FormatContext & { parts?: ProposalParts },
): DetailRow[] {
  const parts = ctx.parts ?? proposalParts(p)
  const rows: DetailRow[] = []
  const format = (value: unknown, key: string) =>
    formatFieldValue(value, key, { ...ctx, conditionsOp: asString(p.conditions_op) ?? ctx.conditionsOp })

  if (Object.keys(parts.changes).length > 0) {
    for (const [key, rawAfter] of Object.entries(parts.changes)) {
      const pair = asRecord(rawAfter)
      const isPair = 'before' in pair || 'after' in pair
      const afterValue = isPair ? pair.after : rawAfter
      const beforeValue = isPair ? pair.before : parts.before[key]
      const labels = parts.changeLabels[key]
      const after = labels?.after ?? format(afterValue, key)
      const before = labels?.before ?? (beforeValue !== undefined ? format(beforeValue, key) : undefined)
      rows.push({ label: fieldLabel(key, ctx.t), before, after })
    }
    return rows
  }

  if (Object.keys(parts.proposed).length > 0) {
    for (const [key, value] of Object.entries(parts.proposed)) {
      const after = format(value, key)
      const before = key in parts.target ? format(parts.target[key], key) : undefined
      rows.push({ label: fieldLabel(key, ctx.t), before, after })
    }
    return rows
  }

  if (Object.keys(parts.target).length > 0) {
    const skip = new Set(['id', 'created_at', 'updated_at', 'user_id', 'workspace_id'])
    for (const [key, value] of Object.entries(parts.target)) {
      if (skip.has(key)) continue
      rows.push({ label: fieldLabel(key, ctx.t), after: format(value, key) })
    }
  }
  return rows
}

export function payloadReasons(p: JsonRecord): string[] {
  const out: string[] = []
  const push = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) out.push(value)
    else if (Array.isArray(value)) value.forEach(push)
    else if (value && typeof value === 'object') {
      const record = asRecord(value)
      const text = asString(record.text) ?? asString(record.message) ?? asString(record.label) ?? asString(record.title)
      if (text) out.push(text)
    }
  }
  push(p.reasons)
  push(p.reason)
  push(p.why)
  return out
}

export function payloadEvidenceLines(
  p: JsonRecord,
  t: TFunction,
  ctx: FormatContext,
): string[] {
  const evidence = p.evidence
  if (!evidence) return []
  if (Array.isArray(evidence)) {
    return evidence
      .map((entry) => {
        if (typeof entry === 'string') return entry
        const record = asRecord(entry)
        return asString(record.text) ?? asString(record.label) ?? asString(record.description) ??
          Object.entries(record)
            .map(([key, value]) => `${fieldLabel(key, t)}: ${formatFieldValue(value, key, ctx)}`)
            .join(' · ')
      })
      .filter((line): line is string => Boolean(line))
  }
  const record = asRecord(evidence)
  return Object.entries(record).map(
    ([key, value]) => `${fieldLabel(key, t)}: ${formatFieldValue(value, key, ctx)}`,
  )
}

// ── Proposal affected transactions ────────────────────────────────────────

export interface AffectedTransaction {
  id: string | null
  description: string
  date: string | null
  amount: number | null
  currency: string
  type: string
  currentCategory: string | null
  confidence: number | null
  runnerUp: string | null
}

export function proposalAffected(
  p: JsonRecord,
  fallbackCurrency: string,
  categories: Category[] = [],
): AffectedTransaction[] {
  const rawList = p.affected ?? p.transactions ?? p.items
  if (!Array.isArray(rawList)) return []
  return rawList.map((entry, index) => {
    const record = asRecord(entry)
    const rawConfidence = asNumber(record.confidence)
    const confidence = rawConfidence === null
      ? null
      : rawConfidence <= 1
        ? Math.round(rawConfidence * 100)
        : Math.round(rawConfidence)
    const current =
      nameOf(record.current_category) ??
      asString(record.current_category_name) ??
      asString(record.category_name) ??
      categoryNameForId(record.current_category_id, categories) ??
      categoryNameForId(record.category_id, categories) ??
      null
    return {
      id: asString(record.id) ?? asString(record.transaction_id),
      description:
        asString(record.description) ??
        asString(record.name) ??
        asString(record.payee) ??
        `#${index + 1}`,
      date: asString(record.date) ?? asString(record.transaction_date),
      amount: asNumber(record.amount) ?? asNumber(record.current_value),
      currency: asString(record.currency) ?? fallbackCurrency,
      type: asString(record.type) ?? 'debit',
      currentCategory: current,
      confidence,
      runnerUp:
        nameOf(record.runner_up) ??
        nameOf(record.runner_up_category) ??
        asString(record.runner_up_name) ??
        asString(record.runner_up),
    }
  })
}

export function proposalTargetCategoryName(
  p: JsonRecord,
  categories: Category[],
): string | null {
  const parts = proposalParts(p)
  return (
    nameOf(p.target_category) ??
    asString(p.target_category_name) ??
    asString(p.category_name) ??
    asString(parts.proposed.category_name) ??
    asString(parts.proposed.category) ??
    asString(parts.changes.category_name) ??
    asString(parts.target.category_name) ??
    categoryNameForId(parts.proposed.category_id, categories) ??
    categoryNameForId(parts.changes.category_id, categories) ??
    categoryNameForId(parts.target.category_id, categories) ??
    categoryNameForId(p.category_id, categories)
  )
}

export function proposalAffectedCount(p: JsonRecord, affected: AffectedTransaction[]): number | null {
  return asNumber(p.affected_count) ?? (affected.length > 0 ? affected.length : null)
}

// ── Category suggestion payload ───────────────────────────────────────────

export interface CategorySuggestionView {
  transactionId: string
  description: string
  payee: string | null
  date: string | null
  amount: number | null
  type: string
  currency: string
  categoryId: string
  categoryName: string
  confidence: number | null
  runnerUp: string | null
}

export function categorySuggestionFromItem(item: InboxItem): CategorySuggestionView {
  const raw = asRecord(item.payload)
  const suggestion = asRecord(raw.suggestion ?? raw.category_suggestion)
  const transaction = asRecord(raw.transaction)
  const sources = [raw, suggestion, transaction]
  const pickString = (...keys: string[]): string | null => {
    for (const source of sources) {
      for (const key of keys) {
        const value = asString(source[key])
        if (value) return value
      }
    }
    return null
  }
  const pickNumber = (...keys: string[]): number | null => {
    for (const source of sources) {
      for (const key of keys) {
        const value = asNumber(source[key])
        if (value !== null) return value
      }
    }
    return null
  }
  const rawConfidence = pickNumber('confidence')
  const confidence = rawConfidence === null
    ? null
    : rawConfidence <= 1
      ? Math.round(rawConfidence * 100)
      : Math.round(rawConfidence)
  const categoryObject = asRecord(raw.category ?? suggestion.category)
  const transactionId =
    pickString('transaction_id') ??
    asString(transaction.id) ??
    afterPrefix(item.id)
  return {
    transactionId,
    description:
      pickString('description') ??
      pickString('payee') ??
      item.title,
    payee: pickString('payee', 'payee_name'),
    date: pickString('date', 'transaction_date'),
    amount: pickNumber('amount', 'transaction_amount'),
    type: pickString('type') ?? 'debit',
    currency: pickString('currency') ?? 'USD',
    categoryId:
      pickString('category_id', 'suggested_category_id') ??
      asString(categoryObject.id) ??
      '',
    categoryName:
      pickString('category_name', 'suggested_category_name') ??
      asString(categoryObject.name) ??
      nameOf(raw.target_category) ??
      '',
    confidence,
    runnerUp:
      nameOf(raw.runner_up) ??
      nameOf(raw.runner_up_category) ??
      pickString('runner_up_name', 'runner_up'),
  }
}

// ── Reconciliation payload ────────────────────────────────────────────────

export interface ReconciliationCover {
  expectationKind: string | null
  label: string | null
  amount: number | null
}

export interface ReconciliationView {
  id: string
  expectationKind: string
  expectationLabel: string | null
  amount: number | null
  currency: string
  scores: JsonRecord
  transaction: {
    id: string | null
    description: string | null
    date: string | null
    amount: number | null
    currency: string | null
    accountId: string | null
    type: string | null
  } | null
  covers: ReconciliationCover[]
}

export function reconciliationFromItem(item: InboxItem): ReconciliationView {
  const raw = asRecord(item.payload)
  const nested = asRecord(raw.suggestion ?? raw.reconciliation)
  const transactionRecord = asRecord(raw.transaction ?? nested.transaction)
  const scores = asRecord(raw.scores ?? nested.scores)
  const pickString = (...keys: string[]): string | null => {
    for (const source of [raw, nested, transactionRecord]) {
      for (const key of keys) {
        const value = asString(source[key])
        if (value) return value
      }
    }
    return null
  }
  const pickNumber = (...keys: string[]): number | null => {
    for (const source of [raw, nested, transactionRecord]) {
      for (const key of keys) {
        const value = asNumber(source[key])
        if (value !== null) return value
      }
    }
    return null
  }
  const id =
    asString(raw.suggestion_id) ??
    asString(nested.id) ??
    asString(raw.id) ??
    afterPrefix(item.id)
  const expectationKind = pickString('expectation_kind') ?? 'transaction'
  const coversRaw = raw.covers ?? nested.covers
  const covers: ReconciliationCover[] = Array.isArray(coversRaw)
    ? coversRaw.map((entry) => {
        const record = asRecord(entry)
        return {
          expectationKind: asString(record.expectation_kind),
          label: asString(record.label) ?? asString(record.expectation_label),
          amount: asNumber(record.amount),
        }
      })
    : []
  const expectationLabel =
    pickString('expectation_label') ??
    covers.find((cover) => cover.label)?.label ??
    null
  const amount = pickNumber('amount')
  const currency =
    asString(scores.currency) ??
    asString(transactionRecord.currency) ??
    pickString('currency') ??
    'USD'
  const hasTransaction = Object.keys(transactionRecord).length > 0 ||
    Boolean(pickString('transaction_description', 'transaction_date'))
  const transaction = hasTransaction
    ? {
        id: asString(transactionRecord.id) ?? asString(raw.transaction_id),
        description: pickString('transaction_description') ?? asString(transactionRecord.description),
        date: pickString('transaction_date') ?? asString(transactionRecord.date),
        amount: pickNumber('transaction_amount') ?? asNumber(transactionRecord.amount),
        currency: asString(transactionRecord.currency),
        accountId: asString(transactionRecord.account_id) ?? asString(raw.account_id),
        type: asString(transactionRecord.type),
      }
    : null
  if (covers.length === 0 && (expectationKind || expectationLabel)) {
    covers.push({ expectationKind, label: expectationLabel, amount })
  }
  return {
    id,
    expectationKind,
    expectationLabel,
    amount,
    currency,
    scores,
    transaction,
    covers,
  }
}

export interface EvidenceClaim {
  label: string
  good: boolean
}

export function reconciliationClaims(
  view: ReconciliationView,
  ctx: Pick<FormatContext, 't' | 'locale' | 'currency'>,
): EvidenceClaim[] {
  const { t, locale, currency } = ctx
  const { scores } = view
  const claims: EvidenceClaim[] = []
  const payerMatters = view.expectationKind !== 'transaction'
  if (typeof scores.amount_exact === 'boolean') {
    claims.push({
      label: scores.amount_exact
        ? t('inbox.evidence.amountExact', 'Exact amount')
        : t('inbox.evidence.amountOff', {
            expected: formatCurrency(asNumber(scores.amount_expected) ?? 0, currency, locale),
            moved: formatCurrency(asNumber(scores.amount_moved) ?? 0, currency, locale),
            defaultValue: 'Amount is off (expected {{expected}}, moved {{moved}})',
          }),
      good: scores.amount_exact,
    })
  }
  if (payerMatters && typeof scores.same_counterparty === 'boolean') {
    claims.push({
      label: scores.same_counterparty
        ? t('inbox.evidence.knownPayer', 'Known counterparty')
        : t('inbox.evidence.unknownPayer', 'Counterparty not identified'),
      good: scores.same_counterparty,
    })
  }
  if (typeof scores.days_apart === 'number') {
    const days = Math.abs(scores.days_apart)
    claims.push({
      label: days === 0
        ? t('inbox.evidence.sameDay', 'Same day')
        : t('inbox.evidence.daysApart', {
            count: days,
            defaultValue: '{{count}} days apart',
          }),
      good: days <= 3,
    })
  }
  if (typeof scores.description === 'number' && scores.description > 0) {
    claims.push({
      label: t('inbox.evidence.descriptionMatch', 'Description looks alike'),
      good: scores.description >= 0.5,
    })
  }
  return claims
}

// ── Decision titles and policy copy ───────────────────────────────────────

export interface DecisionCopy {
  title: string
  subtitle: string
}

export function proposalDecisionCopy(
  item: InboxItem,
  kind: string,
  p: JsonRecord,
  ctx: FormatContext,
  rows: DetailRow[],
): DecisionCopy {
  const { t } = ctx
  const parts = proposalParts(p)
  const targetCategory = proposalTargetCategoryName(p, ctx.categories)
  const affected = proposalAffected(p, proposalCurrency(p, parts), ctx.categories)
  const affectedCount = proposalAffectedCount(p, affected)
  const title = proposalPrimaryLabel(kind, affectedCount, t)
  let subtitle = ''
  if (kind === 'categorize' && affected.length > 0) {
    const target = targetCategory ?? t('inbox.detail.category', 'category')
    subtitle = affected
      .slice(0, 4)
      .map((entry) => `${entry.description} → ${target}`)
      .join(', ')
    if (affected.length > 4) {
      subtitle += t('inbox.action.moreMappings', {
        count: affected.length - 4,
        defaultValue: ', and {{count}} more',
      })
    }
  } else if (rows.length > 0) {
    subtitle = rows
      .slice(0, 4)
      .map((row) => row.before ? `${row.label}: ${row.before} → ${row.after}` : `${row.label}: ${row.after}`)
      .join(' · ')
  }
  if (!subtitle) subtitle = asString(item.summary) ?? item.title
  return { title, subtitle }
}

export function policyCopy(item: InboxItem, t: TFunction): { note: string; line?: string } {
  if (item.type === 'category_suggestion') {
    return {
      note: t(
        'inbox.policy.categoryNote',
        'Choices are saved as your past decisions. Three same decisions can prompt a rule offer.',
      ),
      line: t('inbox.policy.rulesFirst', 'Rules always run before the assistant.'),
    }
  }
  if (item.type === 'reconciliation') {
    return {
      note: t(
        'inbox.policy.reconciliationNote',
        'Matched by amount, account and date. No agent was used.',
      ),
    }
  }
  if (item.source_kind === 'thread') {
    return {
      note: t(
        'inbox.policy.threadNote',
        'Routine changes apply as the person who applies them. You will own the routine and its future runs.',
      ),
      line: t('inbox.policy.rulesFirst', 'Rules always run before the assistant.'),
    }
  }
  if (item.source_kind === 'external') {
    return {
      note: t(
        'inbox.policy.externalNote',
        'Sent through an external MCP tool. Nothing changes until you decide.',
      ),
      line: t('inbox.policy.noAuto', 'Waiting proposals do not change your data on their own.'),
    }
  }
  if (item.source_kind === 'routine') {
    return {
      note: t(
        'inbox.policy.routineNote',
        'This routine cannot change your data on its own. Proposals wait in Inbox until you decide.',
      ),
      line: t('inbox.policy.rulesFirst', 'Rules always run before the assistant.'),
    }
  }
  return {
    note: t('inbox.policy.proposalNote', 'Nothing changes until you apply it.'),
    line: t('inbox.policy.reviewLater', 'You can come back and decide later.'),
  }
}

export function applyNoteCopy(item: InboxItem, t: TFunction): string {
  if (item.type === 'category_suggestion') {
    return t(
      'inbox.inspector.whenCategory',
      'The choice is saved as your past decision for this merchant.',
    )
  }
  if (item.type === 'reconciliation') {
    return t(
      'inbox.inspector.whenReconciliation',
      'Accepting links this payment to what it matches and updates balances.',
    )
  }
  if (item.kind.includes('routine')) {
    return t(
      'inbox.inspector.whenRoutine',
      'Applying a routine change makes you the owner, because it then runs on your access.',
    )
  }
  if (item.kind.includes('budget')) {
    return t(
      'inbox.inspector.whenBudget',
      'The budget change takes effect when you apply it. You can edit or remove it later in Budgets.',
    )
  }
  if (item.kind.includes('rule')) {
    return t(
      'inbox.inspector.whenRule',
      'The rule starts with the next transaction. Past transactions are not changed.',
    )
  }
  return t(
    'inbox.inspector.whenDefault',
    'Nothing changes until you apply it. You can edit or remove it later.',
  )
}

// ── Proposal data adapters ────────────────────────────────────────────────

const PROPOSAL_CHANGES_KINDS = new Set<ProposalKind>([
  'update_transaction',
  'create_payee',
  'update_payee',
  'merge_payees',
])

export function canUseProposalChanges(kind: string): boolean {
  return PROPOSAL_CHANGES_KINDS.has(kind as ProposalKind)
}

export function proposalDataForChanges(kind: string, p: JsonRecord): ProposalData {
  const parts = proposalParts(p)
  return {
    kind: kind as ProposalKind,
    proposed: parts.proposed,
    target: parts.target,
    changes: parts.changes,
    change_labels: p.change_labels as ProposalData['change_labels'],
    affected: Array.isArray(p.affected) ? (p.affected as ProposalData['affected']) : undefined,
    affected_count: asNumber(p.affected_count) ?? undefined,
    target_category: p.target_category as ProposalData['target_category'],
    derived: p.derived as ProposalData['derived'],
    transfer_pair: p.transfer_pair as ProposalData['transfer_pair'],
    primary_currency: asString(p.primary_currency) ?? undefined,
    transactions_to_reassign: asNumber(p.transactions_to_reassign) ?? undefined,
    documents_deleted: p.documents_deleted as ProposalData['documents_deleted'],
  }
}

