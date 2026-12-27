import {
  accounts,
  agents,
  assets,
  budgets,
  categories,
  categoryGroups,
  goals,
  payees,
  recurring,
  rules,
  transactions,
} from '@/lib/api'
import type { ProposalData, ProposalKind } from '@/lib/agent-proposals'

type UndoAction = () => Promise<unknown>

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function hasOwn(target: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key)
}

function oldValues(
  changes: Record<string, unknown>,
  target: Record<string, unknown>,
  allowed: Set<string>,
): Record<string, unknown> | null {
  const keys = Object.keys(changes)
  if (keys.length === 0) return null
  const payload: Record<string, unknown> = {}
  for (const key of keys) {
    if (!allowed.has(key) || !hasOwn(target, key) || target[key] === undefined) return null
    payload[key] = target[key]
  }
  return payload
}

function categorizeGroups(data: ProposalData): Array<[string | null, string[]]> | null {
  const affected = Array.isArray(data.affected) ? data.affected : []
  if (affected.length === 0) return null
  const groups = new Map<string | null, string[]>()
  for (const entry of affected) {
    const item = recordOf(entry)
    const id = nonEmptyString(item.id)
    if (!id || !hasOwn(item, 'current_category_id')) return null
    const current = item.current_category_id
    if (current !== null && !nonEmptyString(current)) return null
    const categoryId = typeof current === 'string' ? current : null
    const ids = groups.get(categoryId) ?? []
    ids.push(id)
    groups.set(categoryId, ids)
  }
  return Array.from(groups.entries())
}

function archiveAssetIds(data: ProposalData): string[] | null {
  const declared = Array.isArray(data.asset_ids)
    ? data.asset_ids.map(nonEmptyString).filter((id): id is string => Boolean(id))
    : []
  if (declared.length > 0) return Array.from(new Set(declared))
  const affected = Array.isArray(data.affected) ? data.affected : []
  const ids = affected
    .map((entry) => nonEmptyString(recordOf(entry).id))
    .filter((id): id is string => Boolean(id))
  return ids.length > 0 ? Array.from(new Set(ids)) : null
}

function unlinkTransferIds(data: ProposalData): string[] | null {
  const legs = Array.isArray(data.legs) ? data.legs : []
  const raw = legs.length > 0
    ? legs.map((leg) => nonEmptyString(recordOf(leg).id))
    : (data.transaction_ids ?? []).map(nonEmptyString)
  if (raw.some((id) => !id)) return null
  const ids = Array.from(new Set(raw as string[]))
  return ids.length === 2 ? ids : null
}

const GOAL_KEYS = new Set([
  'name',
  'target_amount',
  'current_amount',
  'target_date',
  'status',
  'currency',
  'tracking_type',
])

function goalUndo(data: ProposalData): { id: string; payload: Record<string, unknown> } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  const payload = oldValues(changes, target, GOAL_KEYS)
  if (!id || !payload) return null
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'name' || key === 'status' || key === 'currency' || key === 'tracking_type') {
      if (typeof value !== 'string') return null
    } else if (key === 'target_amount' || key === 'current_amount') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
    } else if (key === 'target_date') {
      if (value !== null && typeof value !== 'string') return null
    } else {
      return null
    }
  }
  return { id, payload }
}

function budgetUndo(data: ProposalData): { id: string; amount: number } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  if (!id || !hasOwn(changes, 'amount')) return null
  if (typeof target.amount !== 'number' || !Number.isFinite(target.amount)) return null
  const targetCurrency = nonEmptyString(target.currency)
  const changeCurrency = nonEmptyString(changes.currency)
  if (targetCurrency && changeCurrency && targetCurrency !== changeCurrency) return null
  return { id, amount: target.amount }
}

function manualAccountUndo(
  data: ProposalData,
): { id: string; payload: Record<string, unknown> } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  const keys = Object.keys(changes)
  if (!id || keys.length === 0) return null
  const payload: Record<string, unknown> = {}
  for (const key of keys) {
    switch (key) {
      case 'name':
        if (typeof target.name !== 'string') return null
        payload.name = target.name
        break
      case 'type':
        if (typeof target.type !== 'string') return null
        payload.type = target.type
        break
      case 'opening_balance':
        if (typeof target.opening_balance !== 'number' || !Number.isFinite(target.opening_balance)) {
          return null
        }
        payload.balance = target.opening_balance
        break
      case 'opening_balance_date': {
        const date = nonEmptyString(target.opening_balance_date)
        if (!date) return null
        payload.balance_date = date
        break
      }
      default:
        return null
    }
  }
  return { id, payload }
}

const PAYEE_KEYS = new Set([
  'name',
  'type',
  'is_favorite',
  'notes',
  'email',
  'phone',
  'address',
  'website',
  'tax_ids',
])
const PAYEE_TEXT_FIELDS = new Set(['notes', 'email', 'phone', 'address', 'website'])

function payeeUndo(data: ProposalData): { id: string; payload: Record<string, unknown> } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  const payload = oldValues(changes, target, PAYEE_KEYS)
  if (!id || !payload) return null
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'name') {
      if (typeof value !== 'string') return null
    } else if (key === 'type') {
      if (!(value === null || typeof value === 'string')) return null
    } else if (key === 'is_favorite') {
      if (typeof value !== 'boolean') return null
    } else if (key === 'tax_ids') {
      if (!Array.isArray(value)) return null
    } else if (PAYEE_TEXT_FIELDS.has(key)) {
      if (!(value === null || typeof value === 'string')) return null
    } else {
      return null
    }
  }
  return { id, payload }
}

function transactionNotesUndo(
  data: ProposalData,
): { id: string; notes: string | null } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  if (!id || !hasOwn(changes, 'notes') || !hasOwn(target, 'notes')) return null
  const notes = target.notes
  if (!(notes === null || typeof notes === 'string')) return null
  return { id, notes }
}

const TRANSACTION_KEYS = new Set([
  'description',
  'amount',
  'date',
  'type',
  'currency',
  'account_id',
  'category_id',
  'payee_id',
  'notes',
  'amount_primary',
  'fx_rate_used',
  'is_ignored',
  'exclude_from_pnl',
  'status',
])
const TRANSACTION_FX_KEYS = [
  'amount',
  'currency',
  'account_id',
  'date',
  'amount_primary',
  'fx_rate_used',
]

function transactionUndo(
  data: ProposalData,
): { id: string; payload: Record<string, unknown> } | null {
  // A transfer edit can reach the other leg, whose old values this preview
  // does not carry, so it cannot be reversed from this payload alone.
  if (data.transfer_pair) return null
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  if (!id || hasOwn(changes, 'apply_to_transfer_pair') || hasOwn(changes, 'clear_fx')) {
    return null
  }
  const payload = oldValues(changes, target, TRANSACTION_KEYS)
  if (!payload) return null
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'description' || key === 'date' || key === 'type' || key === 'currency' || key === 'account_id' || key === 'status') {
      if (typeof value !== 'string') return null
    } else if (key === 'amount' || key === 'amount_primary' || key === 'fx_rate_used') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
    } else if (key === 'is_ignored' || key === 'exclude_from_pnl') {
      if (typeof value !== 'boolean') return null
    } else if (key === 'category_id' || key === 'payee_id' || key === 'notes') {
      if (!(value === null || typeof value === 'string')) return null
    } else {
      return null
    }
  }
  const touchesFx = TRANSACTION_FX_KEYS.some((key) => hasOwn(changes, key))
  if (touchesFx) {
    if (typeof target.amount_primary !== 'number' || !Number.isFinite(target.amount_primary)) {
      return null
    }
    if (typeof target.fx_rate_used !== 'number' || !Number.isFinite(target.fx_rate_used)) {
      return null
    }
    payload.amount_primary = target.amount_primary
    payload.fx_rate_used = target.fx_rate_used
  }
  return { id, payload }
}

const RECURRING_KEYS = new Set([
  'description',
  'amount',
  'frequency',
  'weekend_adjustment',
  'day_of_month',
  'is_active',
])

function recurringUpdateUndo(
  data: ProposalData,
): { id: string; payload: Record<string, unknown> } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  const payload = oldValues(changes, target, RECURRING_KEYS)
  if (!id || !payload) return null
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'description' || key === 'frequency' || key === 'weekend_adjustment') {
      if (typeof value !== 'string') return null
    } else if (key === 'amount') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
    } else if (key === 'day_of_month') {
      if (!(value === null || typeof value === 'number')) return null
    } else if (key === 'is_active') {
      if (typeof value !== 'boolean') return null
    } else {
      return null
    }
  }
  return { id, payload }
}

function cancelRecurringUndo(
  data: ProposalData,
): { id: string; payload: Record<string, unknown> } | null {
  if (data.mode === 'delete') return null
  const target = recordOf(data.target)
  const id = nonEmptyString(target.id)
  if (!id || typeof target.is_active !== 'boolean') return null
  return { id, payload: { is_active: target.is_active } }
}

const ASSET_KEYS = new Set([
  'name',
  'type',
  'currency',
  'units',
  'purchase_price',
  'sell_price',
  'growth_type',
  'growth_rate',
  'growth_frequency',
  'purchase_date',
  'sell_date',
  'growth_start_date',
  'group_id',
])
const ASSET_TEXT_FIELDS = new Set(['name', 'type', 'currency', 'growth_type', 'growth_frequency'])
const ASSET_DATE_FIELDS = new Set(['purchase_date', 'sell_date', 'growth_start_date'])
const ASSET_NUMBER_FIELDS = new Set(['units', 'purchase_price', 'sell_price', 'growth_rate'])

function assetUpdateUndo(
  data: ProposalData,
): { id: string; payload: Record<string, unknown> } | null {
  // Regenerating growth history cannot be undone from the proposal payload.
  if (data.regenerate_growth) return null
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  const payload = oldValues(changes, target, ASSET_KEYS)
  if (!id || !payload) return null
  for (const [key, value] of Object.entries(payload)) {
    if (ASSET_TEXT_FIELDS.has(key)) {
      if (typeof value !== 'string') return null
    } else if (ASSET_DATE_FIELDS.has(key)) {
      if (!(value === null || typeof value === 'string')) return null
    } else if (ASSET_NUMBER_FIELDS.has(key)) {
      if (!(value === null || typeof value === 'number')) return null
    } else if (key === 'group_id') {
      if (!(value === null || typeof value === 'string')) return null
    } else {
      return null
    }
  }
  return { id, payload }
}

const ROUTINE_KEYS = new Set(['name', 'instructions', 'schedule', 'notify', 'active'])

function routineUpdateUndo(
  data: ProposalData,
): { id: string; payload: Record<string, unknown> } | null {
  const target = recordOf(data.target)
  const changes = recordOf(data.changes)
  const id = nonEmptyString(target.id)
  const payload = oldValues(changes, target, ROUTINE_KEYS)
  if (!id || !payload) return null
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'name' || key === 'instructions' || key === 'notify') {
      if (typeof value !== 'string') return null
    } else if (key === 'active') {
      if (typeof value !== 'boolean') return null
    } else if (key === 'schedule') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    } else {
      return null
    }
  }
  return { id, payload }
}

function resolveUndo(data: ProposalData, createdRef?: string): UndoAction | null {
  const kind: ProposalKind | undefined = data.kind
  if (!kind) return null
  const ref = nonEmptyString(createdRef)
  switch (kind) {
    case 'create_category':
      return ref ? async () => { await categories.delete(ref) } : null
    case 'create_budget':
      return ref ? async () => { await budgets.delete(ref) } : null
    case 'create_manual_account':
      return ref ? async () => { await accounts.delete(ref) } : null
    case 'create_payee_rule':
    case 'create_rule':
      return ref ? async () => { await rules.delete(ref) } : null
    case 'create_transaction':
      return ref ? async () => { await transactions.delete(ref) } : null
    case 'create_recurring_transaction':
      return ref ? async () => { await recurring.delete(ref) } : null
    case 'create_goal':
      return ref ? async () => { await goals.delete(ref) } : null
    case 'create_payee':
      return ref ? async () => { await payees.delete(ref) } : null
    case 'create_category_group':
      return ref ? async () => { await categoryGroups.delete(ref) } : null
    case 'create_asset':
      return ref ? async () => { await assets.delete(ref) } : null
    case 'create_routine':
      return ref ? async () => { await agents.routines.remove(ref) } : null
    case 'link_transfer':
      return ref ? async () => { await transactions.unlinkTransfer(ref) } : null
    case 'unlink_transfer': {
      const ids = unlinkTransferIds(data)
      return ids ? async () => { await transactions.linkTransfer(ids) } : null
    }
    case 'archive_assets': {
      const ids = archiveAssetIds(data)
      if (!ids) return null
      const archived = data.is_archived ?? true
      return async () => { await assets.archiveBatch(ids, !archived) }
    }
    case 'categorize': {
      const groups = categorizeGroups(data)
      if (!groups) return null
      return async () => {
        for (const [categoryId, ids] of groups) {
          await transactions.bulkCategorize(ids, categoryId)
        }
      }
    }
    case 'update_transaction_notes': {
      const plan = transactionNotesUndo(data)
      return plan
        ? async () => { await transactions.update(plan.id, { notes: plan.notes }) }
        : null
    }
    case 'update_budget': {
      const plan = budgetUndo(data)
      return plan
        ? async () => { await budgets.update(plan.id, { amount: plan.amount }) }
        : null
    }
    case 'update_goal': {
      const plan = goalUndo(data)
      return plan
        ? async () => {
            await goals.update(plan.id, plan.payload as Parameters<typeof goals.update>[1])
          }
        : null
    }
    case 'update_manual_account': {
      const plan = manualAccountUndo(data)
      return plan
        ? async () => {
            await accounts.update(plan.id, plan.payload as Parameters<typeof accounts.update>[1])
          }
        : null
    }
    case 'update_payee': {
      const plan = payeeUndo(data)
      return plan
        ? async () => {
            await payees.update(plan.id, plan.payload as Parameters<typeof payees.update>[1])
          }
        : null
    }
    case 'update_transaction': {
      const plan = transactionUndo(data)
      return plan
        ? async () => {
            await transactions.update(
              plan.id,
              plan.payload as Parameters<typeof transactions.update>[1],
            )
          }
        : null
    }
    case 'update_recurring_transaction': {
      const plan = recurringUpdateUndo(data)
      return plan
        ? async () => {
            await recurring.update(plan.id, plan.payload as Parameters<typeof recurring.update>[1])
          }
        : null
    }
    case 'cancel_recurring_transaction': {
      const plan = cancelRecurringUndo(data)
      return plan
        ? async () => {
            await recurring.update(plan.id, plan.payload as Parameters<typeof recurring.update>[1])
          }
        : null
    }
    case 'update_asset': {
      const plan = assetUpdateUndo(data)
      return plan
        ? async () => {
            await assets.update(plan.id, plan.payload as Parameters<typeof assets.update>[1])
          }
        : null
    }
    case 'update_routine': {
      const plan = routineUpdateUndo(data)
      return plan
        ? async () => {
            await agents.routines.update(
              plan.id,
              plan.payload as Parameters<typeof agents.routines.update>[1],
            )
          }
        : null
    }
    default:
      return null
  }
}

/** Whether the change can be reversed safely from the proposal payload. */
export function canUndoProposal(data: ProposalData, createdRef?: string): boolean {
  return resolveUndo(data, createdRef) !== null
}

/** Reverse an applied proposal with the same APIs its Apply used. */
export async function undoProposal(data: ProposalData, createdRef?: string): Promise<void> {
  const action = resolveUndo(data, createdRef)
  if (!action) throw new Error('This change cannot be undone')
  await action()
}
