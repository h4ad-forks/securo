import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProposalData } from '@/lib/agent-proposals'

const api = vi.hoisted(() => ({
  accounts: { delete: vi.fn(), update: vi.fn() },
  agents: { routines: { remove: vi.fn(), update: vi.fn() } },
  assets: { delete: vi.fn(), update: vi.fn(), archiveBatch: vi.fn() },
  budgets: { delete: vi.fn(), update: vi.fn() },
  categories: { delete: vi.fn() },
  categoryGroups: { delete: vi.fn() },
  goals: { delete: vi.fn(), update: vi.fn() },
  payees: { delete: vi.fn(), update: vi.fn() },
  recurring: { delete: vi.fn(), update: vi.fn() },
  rules: { delete: vi.fn() },
  transactions: {
    delete: vi.fn(),
    update: vi.fn(),
    linkTransfer: vi.fn(),
    unlinkTransfer: vi.fn(),
    bulkCategorize: vi.fn(),
  },
}))

vi.mock('@/lib/api', () => api)

import { canUndoProposal, undoProposal } from './proposal-undo'

function allMocks(value: unknown = api): ReturnType<typeof vi.fn>[] {
  if (typeof value === 'function') return [value as ReturnType<typeof vi.fn>]
  if (!value || typeof value !== 'object') return []
  return Object.values(value).flatMap((child) => allMocks(child))
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('proposal-undo creation kinds', () => {
  it.each<[string, ProposalData, string, ReturnType<typeof vi.fn>]>([
    ['create_category', { kind: 'create_category' }, 'cat-1', api.categories.delete],
    ['create_budget', { kind: 'create_budget' }, 'budget-1', api.budgets.delete],
    ['create_manual_account', { kind: 'create_manual_account' }, 'acc-1', api.accounts.delete],
    ['create_payee_rule', { kind: 'create_payee_rule' }, 'rule-1', api.rules.delete],
    ['create_rule', { kind: 'create_rule' }, 'rule-2', api.rules.delete],
    ['create_transaction', { kind: 'create_transaction' }, 'tx-1', api.transactions.delete],
    [
      'create_recurring_transaction',
      { kind: 'create_recurring_transaction' },
      'rec-1',
      api.recurring.delete,
    ],
    ['create_goal', { kind: 'create_goal' }, 'goal-1', api.goals.delete],
    ['create_payee', { kind: 'create_payee' }, 'payee-1', api.payees.delete],
    [
      'create_category_group',
      { kind: 'create_category_group' },
      'group-1',
      api.categoryGroups.delete,
    ],
    ['create_asset', { kind: 'create_asset' }, 'asset-1', api.assets.delete],
    ['create_routine', { kind: 'create_routine' }, 'routine-1', api.agents.routines.remove],
  ])('undoes %s by deleting the created entity', async (_, data, ref, mock) => {
    expect(canUndoProposal(data, ref)).toBe(true)
    await undoProposal(data, ref)
    expect(mock).toHaveBeenCalledWith(ref)
  })

  it.each<[string, ProposalData]>([
    ['create_category', { kind: 'create_category' }],
    ['create_budget', { kind: 'create_budget' }],
    ['create_rule', { kind: 'create_rule' }],
    ['create_routine', { kind: 'create_routine' }],
  ])('needs a created ref to undo %s', async (_, data) => {
    expect(canUndoProposal(data)).toBe(false)
    expect(canUndoProposal(data, '')).toBe(false)
    await expect(undoProposal(data)).rejects.toThrow('This change cannot be undone')
    expect(allMocks().some((mock) => mock.mock.calls.length > 0)).toBe(false)
  })
})

describe('proposal-undo transfer and asset batch kinds', () => {
  it('unlinks the transfer pair a link_transfer created', async () => {
    const data: ProposalData = { kind: 'link_transfer', transaction_ids: ['tx-1', 'tx-2'] }
    expect(canUndoProposal(data, 'pair-1')).toBe(true)
    await undoProposal(data, 'pair-1')
    expect(api.transactions.unlinkTransfer).toHaveBeenCalledWith('pair-1')
  })

  it('needs the created pair id to undo link_transfer', async () => {
    const data: ProposalData = { kind: 'link_transfer', transaction_ids: ['tx-1', 'tx-2'] }
    expect(canUndoProposal(data)).toBe(false)
    await expect(undoProposal(data)).rejects.toThrow()
  })

  it('relinks the two legs an unlink_transfer separated', async () => {
    const data: ProposalData = {
      kind: 'unlink_transfer',
      transfer_pair_id: 'pair-old',
      legs: [{ id: 'tx-debit' }, { id: 'tx-credit' }],
    }
    expect(canUndoProposal(data)).toBe(true)
    await undoProposal(data, 'pair-old')
    expect(api.transactions.linkTransfer).toHaveBeenCalledWith(['tx-debit', 'tx-credit'])
  })

  it('archives or restores assets with the inverse of the proposal state', async () => {
    const archive: ProposalData = {
      kind: 'archive_assets',
      is_archived: true,
      asset_ids: ['a1', 'a2'],
      affected: [{ id: 'a1' }],
    }
    await undoProposal(archive, '2 updated')
    expect(api.assets.archiveBatch).toHaveBeenLastCalledWith(['a1', 'a2'], false)

    const restore: ProposalData = {
      kind: 'archive_assets',
      is_archived: false,
      affected: [{ id: 'a3' }, { id: 'a4' }],
    }
    await undoProposal(restore, '2 updated')
    expect(api.assets.archiveBatch).toHaveBeenLastCalledWith(['a3', 'a4'], true)
  })
})

describe('proposal-undo categorize', () => {
  it('restores each affected transaction to its previous category, including none', async () => {
    const data: ProposalData = {
      kind: 'categorize',
      target_category: { id: 'cat-new', name: 'Food' },
      affected: [
        { id: 't1', current_category_id: 'cat-old' } as never,
        { id: 't2', current_category_id: null } as never,
        { id: 't3', current_category_id: 'cat-old' } as never,
      ],
    }

    expect(canUndoProposal(data, '3 updated')).toBe(true)
    await undoProposal(data, '3 updated')

    expect(api.transactions.bulkCategorize).toHaveBeenCalledTimes(2)
    expect(api.transactions.bulkCategorize).toHaveBeenCalledWith(['t1', 't3'], 'cat-old')
    expect(api.transactions.bulkCategorize).toHaveBeenCalledWith(['t2'], null)
  })

  it('refuses to undo a categorize preview without previous categories', async () => {
    const data: ProposalData = {
      kind: 'categorize',
      target_category: { id: 'cat-new', name: 'Food' },
      affected: [{ id: 't1' }],
    }
    expect(canUndoProposal(data)).toBe(false)
    await expect(undoProposal(data)).rejects.toThrow()
  })
})

describe('proposal-undo update kinds', () => {
  it('restores transaction notes', async () => {
    const data: ProposalData = {
      kind: 'update_transaction_notes',
      target: { id: 'tx-1', description: 'Lunch', notes: 'with Ana' },
      changes: { notes: 'with Ana #trip' },
    }
    expect(canUndoProposal(data)).toBe(true)
    await undoProposal(data, 'tx-1')
    expect(api.transactions.update).toHaveBeenCalledWith('tx-1', { notes: 'with Ana' })
  })

  it('clears notes when the previous notes were empty', async () => {
    const data: ProposalData = {
      kind: 'update_transaction_notes',
      target: { id: 'tx-1', description: 'Lunch', notes: null },
      changes: { notes: 'new note' },
    }
    await undoProposal(data, 'tx-1')
    expect(api.transactions.update).toHaveBeenCalledWith('tx-1', { notes: null })
  })

  it('restores the previous budget amount in the same currency', async () => {
    const data: ProposalData = {
      kind: 'update_budget',
      target: { id: 'budget-1', amount: 800, currency: 'USD' },
      changes: { amount: 1200, currency: 'USD' },
    }
    expect(canUndoProposal(data)).toBe(true)
    await undoProposal(data, 'budget-1')
    expect(api.budgets.update).toHaveBeenCalledWith('budget-1', { amount: 800 })
  })

  it('refuses to undo a budget update across currencies', async () => {
    const data: ProposalData = {
      kind: 'update_budget',
      target: { id: 'budget-1', amount: 800, currency: 'USD' },
      changes: { amount: 1200, currency: 'BRL' },
    }
    expect(canUndoProposal(data)).toBe(false)
    await expect(undoProposal(data)).rejects.toThrow()
  })

  it('restores the previous goal fields', async () => {
    const data: ProposalData = {
      kind: 'update_goal',
      target: {
        id: 'goal-1',
        name: 'Trip',
        target_amount: 5000,
        current_amount: 2000,
        currency: 'BRL',
        target_date: null,
        status: 'active',
        tracking_type: 'manual',
      },
      changes: { current_amount: 3500, status: 'paused' },
    }
    await undoProposal(data, 'goal-1')
    expect(api.goals.update).toHaveBeenCalledWith('goal-1', {
      current_amount: 2000,
      status: 'active',
    })
  })

  it('restores previous manual account fields through the update payload', async () => {
    const data: ProposalData = {
      kind: 'update_manual_account',
      target: {
        id: 'acc-1',
        name: 'Ubank',
        type: 'savings',
        currency: 'AUD',
        opening_balance: 3272.25,
        opening_balance_date: '2026-11-03',
      },
      changes: { opening_balance: 3400, name: 'Ubank New' },
    }
    await undoProposal(data, 'acc-1')
    expect(api.accounts.update).toHaveBeenCalledWith('acc-1', {
      balance: 3272.25,
      name: 'Ubank',
    })
  })

  it('refuses to undo a manual account date it cannot restore', async () => {
    const data: ProposalData = {
      kind: 'update_manual_account',
      target: { id: 'acc-1', opening_balance: 100, opening_balance_date: null },
      changes: { opening_balance_date: '2026-11-10' },
    }
    expect(canUndoProposal(data)).toBe(false)
  })

  it('restores previous payee fields including documents', async () => {
    const data: ProposalData = {
      kind: 'update_payee',
      target: {
        id: 'payee-1',
        name: 'Bakery',
        type: null,
        is_favorite: false,
        notes: null,
        email: 'old@example.com',
        tax_ids: [{ kind: 'cpf', value: '11144477735' }],
      },
      changes: { name: 'Sun Bakery', is_favorite: true, tax_ids: [] },
    }
    await undoProposal(data, 'payee-1')
    expect(api.payees.update).toHaveBeenCalledWith('payee-1', {
      name: 'Bakery',
      is_favorite: false,
      tax_ids: [{ kind: 'cpf', value: '11144477735' }],
    })
  })

  it('restores changed transaction fields and the old FX stamp', async () => {
    const data: ProposalData = {
      kind: 'update_transaction',
      target: {
        id: 'tx-1',
        description: 'Hotel',
        amount: 100,
        currency: 'USD',
        date: '2026-10-01',
        type: 'debit',
        status: 'posted',
        account_id: 'acc-1',
        category_id: 'cat-1',
        payee_id: null,
        notes: null,
        amount_primary: 500,
        fx_rate_used: 5,
        is_ignored: false,
        exclude_from_pnl: false,
      },
      changes: { amount: 200 },
    }
    expect(canUndoProposal(data)).toBe(true)
    await undoProposal(data, 'tx-1')
    expect(api.transactions.update).toHaveBeenCalledWith('tx-1', {
      amount: 100,
      amount_primary: 500,
      fx_rate_used: 5,
    })
  })

  it('refuses to undo a transaction edit that cascaded to its transfer pair', async () => {
    const data: ProposalData = {
      kind: 'update_transaction',
      target: { id: 'tx-1', description: 'Hotel', notes: null },
      changes: { notes: 'Rent' },
      transfer_pair: { id: 'pair-1', cascades: ['notes'] },
    }
    expect(canUndoProposal(data)).toBe(false)
  })

  it('restores changed recurring transaction fields', async () => {
    const data: ProposalData = {
      kind: 'update_recurring_transaction',
      target: {
        id: 'rec-1',
        description: 'Netflix',
        amount: 55,
        currency: 'USD',
        frequency: 'monthly',
        weekend_adjustment: 'none',
        day_of_month: 10,
        is_active: true,
      },
      changes: { description: 'Netflix HD', amount: 60 },
    }
    await undoProposal(data, 'rec-1')
    expect(api.recurring.update).toHaveBeenCalledWith('rec-1', {
      description: 'Netflix',
      amount: 55,
    })
  })

  it('refuses to undo a recurring edit whose old category is not in the preview', async () => {
    const data: ProposalData = {
      kind: 'update_recurring_transaction',
      target: {
        id: 'rec-1',
        description: 'Netflix',
        amount: 55,
        frequency: 'monthly',
        is_active: true,
      },
      changes: { category_id: 'cat-new' },
    }
    expect(canUndoProposal(data)).toBe(false)
  })

  it('reactivates a deactivated recurring transaction', async () => {
    const data: ProposalData = {
      kind: 'cancel_recurring_transaction',
      mode: 'deactivate',
      target: { id: 'rec-1', description: 'Netflix', is_active: true },
    }
    expect(canUndoProposal(data)).toBe(true)
    await undoProposal(data, 'rec-1')
    expect(api.recurring.update).toHaveBeenCalledWith('rec-1', { is_active: true })
  })

  it('restores changed asset fields, including moving back to the old group', async () => {
    const data: ProposalData = {
      kind: 'update_asset',
      target: {
        id: 'asset-2',
        name: 'CDB 2027',
        type: 'investment',
        currency: 'BRL',
        purchase_price: 100,
        group_id: 'group-old',
      },
      changes: { name: 'CDB 2028', group_id: null },
    }
    await undoProposal(data, 'asset-2')
    expect(api.assets.update).toHaveBeenCalledWith('asset-2', {
      name: 'CDB 2027',
      group_id: 'group-old',
    })
  })

  it('restores changed routine fields', async () => {
    const data: ProposalData = {
      kind: 'update_routine',
      target: {
        id: 'routine-1',
        name: 'Weekly check',
        instructions: 'Check budgets',
        schedule: { frequency: 'daily', time: '09:00' },
        notify: 'new',
        active: true,
      },
      changes: { name: 'Daily check', active: false },
    }
    await undoProposal(data, 'routine-1')
    expect(api.agents.routines.update).toHaveBeenCalledWith('routine-1', {
      name: 'Weekly check',
      active: true,
    })
  })
})

describe('proposal-undo unsupported kinds', () => {
  it.each<[string, ProposalData]>([
    ['merge_payees', { kind: 'merge_payees' }],
    ['delete_budget', { kind: 'delete_budget' }],
    ['delete_rule', { kind: 'delete_rule' }],
    ['delete_routine', { kind: 'delete_routine' }],
    ['run_routine', { kind: 'run_routine' }],
    ['asset_purchase_backfill', { kind: 'asset_purchase_backfill' }],
    ['update_rule', { kind: 'update_rule', target: { id: 'r1', name: 'X' }, changes: { name: 'Y' } }],
    [
      'cancel_recurring_transaction in delete mode',
      {
        kind: 'cancel_recurring_transaction',
        mode: 'delete',
        target: { id: 'rec-1', is_active: true },
      },
    ],
    [
      'update_asset with regenerate_growth',
      {
        kind: 'update_asset',
        target: { id: 'asset-1', name: 'A', type: 'other', currency: 'BRL' },
        changes: { name: 'B' },
        regenerate_growth: true,
      },
    ],
    [
      'update_transaction with apply_to_transfer_pair',
      {
        kind: 'update_transaction',
        target: { id: 'tx-1', category_id: null },
        changes: { category_id: 'cat-1', apply_to_transfer_pair: true },
      },
    ],
    [
      'update_transaction without the old FX stamp',
      {
        kind: 'update_transaction',
        target: {
          id: 'tx-1',
          description: 'Hotel',
          amount: 100,
          currency: 'USD',
          date: '2026-10-01',
          type: 'debit',
          status: 'posted',
          account_id: 'acc-1',
          amount_primary: null,
          fx_rate_used: null,
        },
        changes: { amount: 200 },
      },
    ],
    [
      'update_transaction_notes without old notes',
      {
        kind: 'update_transaction_notes',
        target: { id: 'tx-1', description: 'Hotel' },
        changes: { notes: 'new' },
      },
    ],
  ])('does not offer Undo for %s', async (_, data) => {
    expect(canUndoProposal(data, 'entity-1')).toBe(false)
    await expect(undoProposal(data, 'entity-1')).rejects.toThrow('This change cannot be undone')
    expect(allMocks().some((mock) => mock.mock.calls.length > 0)).toBe(false)
  })
})
