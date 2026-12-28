import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { translateApiMessage } from '@/lib/api-error-translations'
import { extractApiError } from '@/lib/api-errors'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date-range-format'
import { formatCurrency } from '@/lib/format'
import { invalidateCategoryQueries } from '@/lib/invalidate-queries'
import { monthLabel } from '@/lib/month-utils'
import { payeeErrorCodeMessage, payeeErrorMessage } from '@/lib/payee-error-message'
import { useOpenPageHandler } from '@/lib/agent-navigation'
import { useDateLocale, useDisplayLocale } from '@/hooks/use-display-locale'
import {
  accounts,
  agents,
  assets,
  budgets,
  categories,
  categoryGroups,
  goals,
  inbox,
  payees,
  recurring,
  rules,
  transactions,
} from '@/lib/api'

import type { ProposalKind, ProposalData, TransferLeg } from '@/lib/agent-proposals'
import type { ConversationProposalResolution, RoutineSchedule } from '@/lib/api'
import { describeSchedule } from '@/lib/routine-schedule'
import { ProposalChanges } from './proposal-changes'
import { ProposalDetailRow } from './proposal-detail-row'
import { canUndoProposal, undoProposal } from './proposal-undo'

interface Props {
  toolCallId: string
  data: ProposalData
  /** Persists the decision when present; falls back to localStorage without it
   *  (Storybook and tests). */
  conversationId?: string
  /** The raw payload behind a disclosure, for who builds agents; hidden
   *  where the chat is for people only (a managed instance). */
  showRaw?: boolean
  /** Called after a successful apply, dismiss or undo so the parent can refresh. */
  onResolved?: (status: 'applied' | 'dismissed' | 'undone', createdRef?: string) => void
  /** When given, a dismissed proposal offers a quiet follow-up prompt. */
  onAskAgain?: (prompt: string) => void
  /** A viewer sees the proposal and its state without the write controls. */
  readOnly?: boolean
}

type ResolutionStatus = 'applied' | 'dismissed' | 'undone'

interface LocalResolution {
  status: ResolutionStatus
  createdRef?: string
}

interface StoredResolution {
  ts: number
  ref?: string
  status?: ResolutionStatus
}

const APPLIED_KEY = 'securo:agent-proposal-applied'
const PROPOSAL_QUERY_KEY = 'agent-proposals'
const PENDING_PROPOSALS_QUERY_KEY = 'agent-pending-proposals'
const FINANCIAL_QUERY_KEYS = [
  'transactions',
  'payees',
  'accounts',
  'recurring-transactions',
  'budgets',
  'rules',
  'goals',
  'dashboard',
  'reports',
  'assets',
  'asset-groups',
  'portfolio-trend',
  'asset-values',
  'asset-trend',
  'agent-routines',
]

function loadStoredResolutions(): Record<string, StoredResolution> {
  try {
    return JSON.parse(localStorage.getItem(APPLIED_KEY) || '{}')
  } catch {
    return {}
  }
}

function loadStoredResolution(toolCallId: string): LocalResolution | null {
  const entry = loadStoredResolutions()[toolCallId]
  if (!entry) return null
  const status =
    entry.status === 'dismissed' || entry.status === 'undone' ? entry.status : 'applied'
  return { status, createdRef: entry.ref }
}

function persistStoredResolution(
  toolCallId: string,
  status: ResolutionStatus,
  ref?: string,
) {
  const all = loadStoredResolutions()
  all[toolCallId] = { ts: Date.now(), status, ref }
  localStorage.setItem(APPLIED_KEY, JSON.stringify(all))
}

function isConflictError(err: unknown): boolean {
  return (err as { response?: { status?: number } } | null)?.response?.status === 409
}

function proposalsQueryKey(conversationId: string) {
  return [PROPOSAL_QUERY_KEY, conversationId] as const
}

function upsertResolution(
  qc: ReturnType<typeof useQueryClient>,
  conversationId: string,
  resolution: ConversationProposalResolution,
) {
  qc.setQueryData<ConversationProposalResolution[]>(
    proposalsQueryKey(conversationId),
    (current) => {
      if (!Array.isArray(current)) return current
      return [
        ...current.filter((item) => item.tool_call_id !== resolution.tool_call_id),
        resolution,
      ]
    },
  )
}

function invalidateProposalResolutionQueries(
  qc: ReturnType<typeof useQueryClient>,
  conversationId?: string,
) {
  if (!conversationId) return
  qc.invalidateQueries({ queryKey: proposalsQueryKey(conversationId) })
  qc.invalidateQueries({ queryKey: [PENDING_PROPOSALS_QUERY_KEY] })
  qc.invalidateQueries({ queryKey: ['agent-conversations'] })
  qc.invalidateQueries({ queryKey: ['inbox'] })
}

class ServerProposalConflictError extends Error {}

class StaleArchiveProposalError extends Error {
  readonly missingCount: number
  readonly updatedCount: number

  constructor(missingIds: string[], updatedCount: number) {
    super('stale archive proposal')
    this.missingCount = missingIds.length
    this.updatedCount = updatedCount
  }
}

const OUTCOME_DEFAULTS: Record<ProposalKind, string> = {
  categorize: 'Transactions recategorized',
  create_category: 'Category created',
  create_budget: 'Budget created',
  create_manual_account: 'Account added',
  create_payee_rule: 'Rule created',
  create_rule: 'Rule created',
  update_rule: 'Rule updated',
  delete_rule: 'Rule deleted',
  create_transaction: 'Transaction added',
  create_recurring_transaction: 'Recurring transaction added',
  update_recurring_transaction: 'Recurring transaction updated',
  cancel_recurring_transaction: 'Recurring transaction canceled',
  create_goal: 'Goal created',
  link_transfer: 'Transfer linked',
  unlink_transfer: 'Transfer unlinked',
  update_goal: 'Goal updated',
  update_budget: 'Budget updated',
  update_manual_account: 'Account updated',
  delete_budget: 'Budget deleted',
  update_transaction: 'Transaction updated',
  update_transaction_notes: 'Notes updated',
  create_payee: 'Payee added',
  update_payee: 'Payee updated',
  merge_payees: 'Payees merged',
  create_category_group: 'Category group created',
  create_asset: 'Asset added',
  update_asset: 'Asset updated',
  archive_assets: 'Assets archived',
  asset_purchase_backfill: 'Purchase history filled in',
  create_routine: 'Routine created',
  update_routine: 'Routine updated',
  delete_routine: 'Routine removed',
  run_routine: 'Routine started',
}

const AMOUNT_FOLLOW_UP_KINDS = new Set<ProposalKind>([
  'create_budget',
  'update_budget',
  'create_transaction',
  'update_transaction',
  'create_recurring_transaction',
  'update_recurring_transaction',
  'create_goal',
  'update_goal',
])

function appliedOutcome(
  kind: ProposalKind,
  data: ProposalData,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  if (kind === 'archive_assets' && data.is_archived === false) {
    return t('agents.proposal.outcome.restore_assets', { defaultValue: 'Assets restored' })
  }
  return t(`agents.proposal.outcome.${kind}`, { defaultValue: OUTCOME_DEFAULTS[kind] })
}

function askAgainLabel(
  kind: ProposalKind,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  return AMOUNT_FOLLOW_UP_KINDS.has(kind)
    ? t('agents.proposal.askAgain.amount', { defaultValue: 'Ask for a different amount' })
    : t('agents.proposal.askAgain.other', { defaultValue: 'Ask for another option' })
}

function askAgainPrompt(
  kind: ProposalKind,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  return AMOUNT_FOLLOW_UP_KINDS.has(kind)
    ? t('agents.proposal.followUp.amount', { defaultValue: 'Suggest a different amount.' })
    : t('agents.proposal.followUp.other', { defaultValue: 'Suggest a different option.' })
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function createdObjectLink(
  kind: ProposalKind,
  data: ProposalData,
  createdRef: string | undefined,
  t: ReturnType<typeof useTranslation>['t'],
): { href: string; label: string } | null {
  const p = (data.proposed || {}) as Record<string, unknown>
  const tgt = (data.target || {}) as Record<string, unknown>
  const open = (key: string, defaultValue: string) => t(key, { defaultValue })
  switch (kind) {
    case 'create_manual_account':
    case 'update_manual_account': {
      const id = createdRef ?? stringValue(tgt.id)
      return id
        ? {
            href: `/accounts/${encodeURIComponent(id)}`,
            label: open('agents.proposal.openAccount', 'Open account'),
          }
        : {
            href: '/accounts',
            label: open('agents.proposal.openAccounts', 'Open accounts'),
          }
    }
    case 'create_budget':
    case 'update_budget':
    case 'delete_budget':
      return { href: '/budgets', label: open('agents.proposal.openBudget', 'Open budget') }
    case 'categorize':
    case 'create_transaction':
    case 'update_transaction':
    case 'update_transaction_notes':
    case 'link_transfer':
    case 'unlink_transfer':
      return {
        href: '/transactions',
        label: open('agents.proposal.openTransactions', 'Open transactions'),
      }
    case 'create_goal':
    case 'update_goal':
      return { href: '/goals', label: open('agents.proposal.openGoals', 'Open goals') }
    case 'create_rule':
    case 'update_rule':
    case 'delete_rule':
    case 'create_payee_rule':
      return { href: '/rules', label: open('agents.proposal.openRules', 'Open rules') }
    case 'create_payee':
    case 'update_payee':
    case 'merge_payees':
      return { href: '/payees', label: open('agents.proposal.openPayees', 'Open payees') }
    case 'create_category':
    case 'create_category_group':
      return {
        href: '/categories',
        label: open('agents.proposal.openCategories', 'Open categories'),
      }
    case 'create_recurring_transaction':
    case 'update_recurring_transaction':
    case 'cancel_recurring_transaction':
      return {
        href: '/recurring',
        label: open('agents.proposal.openRecurring', 'Open recurring'),
      }
    case 'create_asset':
    case 'update_asset':
    case 'archive_assets':
    case 'asset_purchase_backfill':
      return { href: '/assets', label: open('agents.proposal.openAssets', 'Open assets') }
    case 'create_routine':
    case 'update_routine':
    case 'delete_routine':
    case 'run_routine': {
      const agentId = stringValue(tgt.agent_id) ?? stringValue(p.agent_id)
      if (!agentId) return null
      return {
        href: `/agents/${encodeURIComponent(agentId)}?tab=routines`,
        label: open('agents.proposal.openRoutines', 'Open routines'),
      }
    }
    default:
      return null
  }
}

function formatProposalMonth(month: unknown, dateLocale: string): string {
  const raw = String(month ?? '?')
  const yearMonth = raw.slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return raw
  return monthLabel(yearMonth, dateLocale)
}

function CreatedObjectLink({ href, label }: { href: string; label: string }) {
  const navigate = useNavigate()
  const handler = useOpenPageHandler()
  return (
    <a
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return
        }
        event.preventDefault()
        if (handler) handler(href)
        else navigate(href)
      }}
      className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {label}
      <ArrowRight className="h-3 w-3" aria-hidden />
    </a>
  )
}

function ProposalRawDisclosure({
  data,
  className,
}: {
  data: ProposalData
  className?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className={cn(
          'flex w-full items-center gap-1.5 py-1.5 text-start text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          className,
        )}
      >
        {open ? (
          <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />
        )}
        {t('agents.proposal.showRaw')}
      </button>
      {open && (
        <pre className="overflow-x-auto border-t border-border bg-background/60 px-3 py-2 font-mono text-[11px] leading-snug">
          {safeStringify(data)}
        </pre>
      )}
    </div>
  )
}

export function ProposalCard({
  toolCallId,
  data,
  conversationId,
  showRaw = true,
  onResolved,
  onAskAgain,
  readOnly = false,
}: Props) {
  const { t } = useTranslation()
  const dateLocale = useDateLocale()
  const displayLocale = useDisplayLocale()
  const qc = useQueryClient()
  const [localResolution, setLocalResolution] = useState<LocalResolution | null>(null)
  const [staleMessage, setStaleMessage] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [dismissError, setDismissError] = useState<string | null>(null)
  const [undoError, setUndoError] = useState<string | null>(null)
  const migratedRef = useRef<string | null>(null)
  const storedResolution = useMemo(() => loadStoredResolution(toolCallId), [toolCallId])

  const resolutionsQuery = useQuery({
    queryKey: [PROPOSAL_QUERY_KEY, conversationId],
    queryFn: () => agents.proposals.list(conversationId!),
    enabled: Boolean(conversationId),
  })

  const serverResolution = useMemo<LocalResolution | null>(() => {
    if (!conversationId) return null
    const item = resolutionsQuery.data?.find((entry) => entry.tool_call_id === toolCallId)
    if (!item) return null
    return { status: item.status, createdRef: item.created_ref ?? undefined }
  }, [conversationId, resolutionsQuery.data, toolCallId])

  // Older threads stored their decisions only in localStorage. When the
  // server has no row for this proposal yet, keep showing the old decision
  // and copy it up so another browser cannot apply the proposal twice.
  useEffect(() => {
    if (!conversationId || readOnly || migratedRef.current === toolCallId) return
    if (!resolutionsQuery.isSuccess || serverResolution) return
    const legacy = storedResolution
    if (!legacy || legacy.status === 'undone') return
    migratedRef.current = toolCallId
    void (async () => {
      try {
        const result =
          legacy.status === 'applied'
            ? await agents.proposals.markApplied(conversationId, toolCallId, legacy.createdRef ?? null)
            : await agents.proposals.dismiss(conversationId, toolCallId)
        upsertResolution(qc, conversationId, result)
        invalidateProposalResolutionQueries(qc, conversationId)
      } catch {
        // Keep the local fallback visible; if another tab resolved it first,
        // refresh so the server decision wins on the next render.
        qc.invalidateQueries({ queryKey: proposalsQueryKey(conversationId) })
      }
    })()
  }, [conversationId, readOnly, resolutionsQuery.isSuccess, serverResolution, storedResolution, toolCallId, qc])

  const resolution = localResolution ?? serverResolution ?? storedResolution

  const pendingQuery = useQuery({
    queryKey: [PENDING_PROPOSALS_QUERY_KEY],
    queryFn: () => agents.proposals.pending(),
    enabled: Boolean(conversationId) && !resolution,
    staleTime: 15_000,
  })
  const proposalId = useMemo(() => {
    if (!conversationId) return null
    const match = pendingQuery.data?.find(
      (item) => item.conversation_id === conversationId && item.tool_call_id === toolCallId,
    )
    return match?.proposal_id ?? null
  }, [conversationId, pendingQuery.data, toolCallId])

  const apply = useMutation({
    mutationFn: async (): Promise<{
      status: ResolutionStatus
      createdRef?: string
      persistWarning?: string
      skipped?: boolean
      overrideLocal?: boolean
    }> => {
      if (conversationId) {
        // Check the server once more before mutating: another tab or member
        // may have decided this proposal since the card rendered.
        try {
          const latest = await agents.proposals.list(conversationId)
          qc.setQueryData(proposalsQueryKey(conversationId), latest)
          const existing = latest.find((item) => item.tool_call_id === toolCallId)
          if (existing) {
            return {
              status: existing.status,
              createdRef: existing.created_ref ?? undefined,
              skipped: true,
            }
          }
        } catch {
          // A failed preflight must not block an apply the server can still check.
        }
      }
      if (proposalId) {
        try {
          const decision = await inbox.applyProposal(proposalId)
          const status: ResolutionStatus =
            decision.status === 'dismissed'
              ? 'dismissed'
              : decision.status === 'undone'
                ? 'undone'
                : 'applied'
          return { status, createdRef: decision.applied_ref ?? undefined }
        } catch (err) {
          if (isConflictError(err)) throw new ServerProposalConflictError('proposal conflict')
          throw err
        }
      }
      const ref = await applyProposal(data)
      const createdRef = typeof ref === 'string' && ref ? ref : undefined
      if (!conversationId) return { status: 'applied', createdRef }
      try {
        const result = await agents.proposals.markApplied(
          conversationId,
          toolCallId,
          createdRef ?? null,
        )
        return {
          status: result.status,
          createdRef: result.created_ref ?? createdRef,
        }
      } catch (err) {
        // The financial change went through. Do not invite a duplicate retry;
        // keep it applied and say that its decision marker was not recorded.
        let warning =
          payeeErrorMessage(err, t) ??
          extractApiError(
            err,
            t('agents.proposal.persistFailed', {
              defaultValue: "Applied, but couldn't save the decision.",
            }),
          )
        let overrideLocal = false
        if (isConflictError(err)) {
          try {
            const latest = await agents.proposals.list(conversationId)
            qc.setQueryData(proposalsQueryKey(conversationId), latest)
          } catch {
            // The conflict warning below still tells the person what happened.
          }
          warning = t('agents.proposal.conflictApplied', {
            defaultValue: 'Change applied, but another decision was already recorded for this proposal.',
          })
          overrideLocal = true
        }
        return { status: 'applied', createdRef, persistWarning: warning, overrideLocal }
      }
    },
    onSuccess: (outcome) => {
      setStaleMessage(null)
      setApplyError(null)
      setDismissError(null)
      if (!conversationId) {
        persistStoredResolution(toolCallId, outcome.status, outcome.createdRef)
        setLocalResolution({ status: outcome.status, createdRef: outcome.createdRef })
      } else if (outcome.overrideLocal) {
        setLocalResolution({ status: outcome.status, createdRef: outcome.createdRef })
        if (outcome.status === 'applied') {
          upsertResolution(qc, conversationId, {
            tool_call_id: toolCallId,
            status: 'applied',
            created_ref: outcome.createdRef ?? null,
            resolved_at: new Date().toISOString(),
            resolved_by: null,
          })
        }
        invalidateProposalResolutionQueries(qc, conversationId)
      } else {
        if (outcome.status === 'applied') {
          upsertResolution(qc, conversationId, {
            tool_call_id: toolCallId,
            status: 'applied',
            created_ref: outcome.createdRef ?? null,
            resolved_at: new Date().toISOString(),
            resolved_by: null,
          })
        }
        invalidateProposalResolutionQueries(qc, conversationId)
        setLocalResolution({ status: outcome.status, createdRef: outcome.createdRef })
      }
      if (outcome.status === 'applied' && !outcome.skipped) {
        toast.success(t('agents.proposal.appliedToast', { defaultValue: 'Change applied' }))
        // Invalidate the broad surface that proposals may have changed.
        invalidateCategoryQueries(qc)
        FINANCIAL_QUERY_KEYS.forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      }
      if (outcome.persistWarning) toast.error(outcome.persistWarning)
      onResolved?.(outcome.status, outcome.createdRef)
    },
    onError: (err: unknown) => {
      if (err instanceof StaleArchiveProposalError) {
        const msg =
          err.updatedCount > 0
            ? t('agents.proposal.staleTargetsPartial', {
                updated: err.updatedCount,
                missing: err.missingCount,
                count: err.missingCount,
              })
            : t('agents.proposal.staleTargets', { count: err.missingCount })
        setStaleMessage(msg)
        toast.error(msg)
        if (err.updatedCount > 0) {
          ;[
            'dashboard',
            'reports',
            'assets',
            'asset-groups',
            'portfolio-trend',
            'asset-values',
            'asset-trend',
          ].forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
        }
        return
      }
      if (err instanceof ServerProposalConflictError) {
        const message = t('inbox.error.conflict', {
          defaultValue: 'This proposal changed since it was prepared. The queue was refreshed.',
        })
        setApplyError(message)
        setStaleMessage(message)
        toast.error(message)
        if (conversationId) {
          invalidateProposalResolutionQueries(qc, conversationId)
          qc.invalidateQueries({ queryKey: ['agent-conv-messages', conversationId] })
        }
        return
      }
      const message =
        payeeErrorMessage(err, t) ?? extractApiError(err, t('agents.proposal.applyFailed'))
      setApplyError(message)
      toast.error(message)
    },
  })

  const dismiss = useMutation({
    mutationFn: async (): Promise<LocalResolution> => {
      if (!conversationId) return { status: 'dismissed' }
      if (proposalId) {
        try {
          const decision = await inbox.dismissProposal(proposalId)
          const status: ResolutionStatus =
            decision.status === 'applied'
              ? 'applied'
              : decision.status === 'undone'
                ? 'undone'
                : 'dismissed'
          return { status, createdRef: decision.applied_ref ?? undefined }
        } catch (err) {
          if (!isConflictError(err)) throw err
          const list = await agents.proposals.list(conversationId)
          qc.setQueryData(proposalsQueryKey(conversationId), list)
          const existing = list.find((item) => item.tool_call_id === toolCallId)
          if (existing) {
            return {
              status: existing.status,
              createdRef: existing.created_ref ?? undefined,
            }
          }
          throw new ServerProposalConflictError('proposal conflict')
        }
      }
      try {
        const result = await agents.proposals.dismiss(conversationId, toolCallId)
        return {
          status: result.status,
          createdRef: result.created_ref ?? undefined,
        }
      } catch (err) {
        if (isConflictError(err)) {
          const list = await agents.proposals.list(conversationId)
          qc.setQueryData(proposalsQueryKey(conversationId), list)
          const existing = list.find((item) => item.tool_call_id === toolCallId)
          if (existing) {
            return {
              status: existing.status,
              createdRef: existing.created_ref ?? undefined,
            }
          }
        }
        throw err
      }
    },
    onSuccess: (outcome) => {
      setDismissError(null)
      setApplyError(null)
      if (!conversationId) {
        persistStoredResolution(toolCallId, outcome.status, outcome.createdRef)
        setLocalResolution(outcome)
      } else {
        if (outcome.status === 'dismissed') {
          upsertResolution(qc, conversationId, {
            tool_call_id: toolCallId,
            status: 'dismissed',
            created_ref: outcome.createdRef ?? null,
            resolved_at: new Date().toISOString(),
            resolved_by: null,
          })
        }
        invalidateProposalResolutionQueries(qc, conversationId)
        setLocalResolution(outcome)
      }
      onResolved?.(outcome.status, outcome.createdRef)
    },
    onError: (err: unknown) => {
      const message =
        err instanceof ServerProposalConflictError
          ? t('inbox.error.conflict', {
              defaultValue: 'This proposal changed since it was prepared. The queue was refreshed.',
            })
          : payeeErrorMessage(err, t) ??
            extractApiError(
              err,
              t('agents.proposal.dismissFailed', {
                defaultValue: "Couldn't dismiss this proposal",
              }),
            )
      if (err instanceof ServerProposalConflictError && conversationId) {
        invalidateProposalResolutionQueries(qc, conversationId)
      }
      setDismissError(message)
      toast.error(message)
    },
  })

  const undo = useMutation({
    mutationFn: async (
      createdRef?: string,
    ): Promise<{
      status: ResolutionStatus
      createdRef?: string
      persistWarning?: string
      skipped?: boolean
      overrideLocal?: boolean
    }> => {
      if (conversationId) {
        try {
          const latest = await agents.proposals.list(conversationId)
          qc.setQueryData(proposalsQueryKey(conversationId), latest)
          const existing = latest.find((item) => item.tool_call_id === toolCallId)
          if (existing && existing.status !== 'applied') {
            return {
              status: existing.status,
              createdRef: existing.created_ref ?? createdRef,
              skipped: true,
            }
          }
        } catch {
          // A failed preflight must not block a reversal the server can check.
        }
      }
      await undoProposal(data, createdRef)
      if (!conversationId) return { status: 'undone', createdRef }
      try {
        const result = await agents.proposals.markUndone(conversationId, toolCallId)
        return {
          status: result.status,
          createdRef: result.created_ref ?? createdRef,
        }
      } catch (err) {
        let warning =
          payeeErrorMessage(err, t) ??
          extractApiError(
            err,
            t('agents.proposal.undoPersistFailed', {
              defaultValue: "Reversed, but couldn't save the decision.",
            }),
          )
        let overrideLocal = false
        if (isConflictError(err)) {
          try {
            const latest = await agents.proposals.list(conversationId)
            qc.setQueryData(proposalsQueryKey(conversationId), latest)
          } catch {
            // Still report the reversal with a warning.
          }
          warning = t('agents.proposal.conflictUndone', {
            defaultValue: 'Change reversed, but another decision was already recorded for this proposal.',
          })
          overrideLocal = true
        }
        return { status: 'undone', createdRef, persistWarning: warning, overrideLocal }
      }
    },
    onSuccess: (outcome) => {
      setUndoError(null)
      if (!conversationId) {
        persistStoredResolution(toolCallId, outcome.status, outcome.createdRef)
        setLocalResolution({ status: outcome.status, createdRef: outcome.createdRef })
      } else if (outcome.overrideLocal) {
        setLocalResolution({ status: outcome.status, createdRef: outcome.createdRef })
        if (outcome.status === 'undone') {
          upsertResolution(qc, conversationId, {
            tool_call_id: toolCallId,
            status: 'undone',
            created_ref: outcome.createdRef ?? null,
            resolved_at: new Date().toISOString(),
            resolved_by: null,
          })
        }
        invalidateProposalResolutionQueries(qc, conversationId)
      } else {
        if (outcome.status === 'undone') {
          upsertResolution(qc, conversationId, {
            tool_call_id: toolCallId,
            status: 'undone',
            created_ref: outcome.createdRef ?? null,
            resolved_at: new Date().toISOString(),
            resolved_by: null,
          })
        }
        invalidateProposalResolutionQueries(qc, conversationId)
        setLocalResolution({ status: outcome.status, createdRef: outcome.createdRef })
      }
      if (outcome.status === 'undone' && !outcome.skipped) {
        toast.success(
          t('agents.proposal.undoneToast', { defaultValue: 'Change undone' }),
        )
        invalidateCategoryQueries(qc)
        FINANCIAL_QUERY_KEYS.forEach((key) => qc.invalidateQueries({ queryKey: [key] }))
      }
      if (outcome.persistWarning) toast.error(outcome.persistWarning)
      onResolved?.(outcome.status, outcome.createdRef)
    },
    onError: (err: unknown) => {
      const message =
        payeeErrorMessage(err, t) ??
        extractApiError(
          err,
          t('agents.proposal.undoFailed', {
            defaultValue: "Couldn't undo this change",
          }),
        )
      setUndoError(message)
      toast.error(message)
    },
  })

  // Backend already short-circuits with {error: "..."} on bad input. A null
  // conversion is one too large to store, which the save refuses; the note says so.
  const error = data.error || (data.derived?.amount_primary === null ? data.derived.note : undefined)
  if (error) {
    return (
      <div
        role="alert"
        className="flex items-center gap-2 rounded-xl border border-rose-300/60 bg-rose-50/60 px-3 py-2 text-sm text-rose-800 dark:border-rose-400/30 dark:bg-rose-950/25 dark:text-rose-200"
      >
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 break-words">
          {payeeErrorCodeMessage(error, t) ?? translateApiMessage(error)}
        </span>
      </div>
    )
  }

  if (!data.kind) return null

  const kind = data.kind
  const summary = renderSummary(kind, data, t, dateLocale, displayLocale)
  const isStale = !resolution && staleMessage !== null
  const resolutionLoading =
    Boolean(conversationId) &&
    (resolutionsQuery.isLoading || pendingQuery.isLoading) &&
    !resolution

  if (resolutionLoading) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="overflow-hidden rounded-2xl border border-amber-300/70 bg-card/85 text-sm shadow-[0_10px_30px_-24px_rgba(0,0,0,0.5)] backdrop-blur-md dark:border-amber-400/30"
      >
        <div className="flex items-start gap-3 p-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-300">
            <Sparkles className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold text-foreground">{kindTitle(kind, t)}</div>
            <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
              {summary}
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2
                className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
              {t('agents.proposal.checking', { defaultValue: 'Checking this proposal…' })}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (resolution?.status === 'applied') {
    const outcome = appliedOutcome(kind, data, t)
    const link = createdObjectLink(kind, data, resolution.createdRef, t)
    const undoable = !readOnly && canUndoProposal(data, resolution.createdRef)
    return (
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-emerald-300/50 bg-emerald-50/60 px-3 py-2.5 text-[13px] dark:border-emerald-400/30 dark:bg-emerald-950/20">
          <Check
            className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-foreground">{outcome}</span>
            <span className="text-muted-foreground">{' · '}</span>
            <span className="text-muted-foreground">{summary}</span>
          </span>
          <span className="inline-flex items-center rounded-md border border-emerald-300/60 bg-emerald-100/70 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-900/40 dark:text-emerald-200">
            {t('agents.proposal.appliedStatus', { defaultValue: 'Applied' })}
          </span>
          {link && <CreatedObjectLink href={link.href} label={link.label} />}
          {undoable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => undo.mutate(resolution.createdRef)}
              disabled={undo.isPending}
              aria-busy={undo.isPending || undefined}
            >
              {undo.isPending ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                  {t('agents.proposal.undoing', { defaultValue: 'Undoing…' })}
                </>
              ) : (
                <>
                  <Undo2 className="h-3.5 w-3.5" aria-hidden />
                  {t('agents.proposal.undo', { defaultValue: 'Undo' })}
                </>
              )}
            </Button>
          )}
        </div>
        {undoError && (
          <div
            role="alert"
            className="mt-1.5 flex items-start gap-2 rounded-lg border border-rose-300/60 bg-rose-50/70 px-2.5 py-2 text-xs text-rose-800 dark:border-rose-400/30 dark:bg-rose-950/30 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{undoError}</span>
          </div>
        )}
        {showRaw && <ProposalRawDisclosure data={data} className="px-1 pt-1.5" />}
      </div>
    )
  }

  if (resolution?.status === 'undone') {
    return (
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card/70 px-3 py-2.5 text-[13px]">
          <Undo2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-foreground">
              {t('agents.proposal.undone', { defaultValue: 'Undone' })}
            </span>
            <span className="text-muted-foreground">{' · '}</span>
            <span className="text-muted-foreground">
              {t('agents.proposal.undoneDetail', { defaultValue: 'Changes reversed' })}
            </span>
          </span>
        </div>
        {showRaw && <ProposalRawDisclosure data={data} className="px-1 pt-1.5" />}
      </div>
    )
  }

  if (resolution?.status === 'dismissed') {
    return (
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card/70 px-3 py-2.5 text-[13px]">
          <X className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-foreground">
              {t('agents.proposal.dismissed', { defaultValue: 'Dismissed' })}
            </span>
            <span className="text-muted-foreground">{' · '}</span>
            <span className="text-muted-foreground">
              {t('agents.proposal.dismissedDetail', { defaultValue: 'No changes made' })}
            </span>
          </span>
        </div>
        {onAskAgain && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onAskAgain(askAgainPrompt(kind, t))}
              className="inline-flex h-7 items-center rounded-lg border border-border bg-transparent px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {askAgainLabel(kind, t)}
            </button>
          </div>
        )}
        {showRaw && <ProposalRawDisclosure data={data} className="px-1 pt-1.5" />}
      </div>
    )
  }

  const budgetProposal = (data.proposed || {}) as Record<string, unknown>
  const activeError = applyError ?? dismissError

  return (
    <section
      aria-label={t('agents.proposal.ariaLabel', {
        title: kindTitle(kind, t),
        defaultValue: 'Proposal: {{title}}',
      })}
      className={cn(
        'overflow-hidden rounded-2xl border bg-card/85 text-sm shadow-[0_10px_30px_-24px_rgba(0,0,0,0.5)] backdrop-blur-md',
        isStale
          ? 'border-rose-300/60 dark:border-rose-400/30'
          : 'border-amber-300/70 dark:border-amber-400/30',
      )}
    >
      <div className="flex items-start gap-3 px-4 pt-4">
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
            isStale
              ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/30 dark:bg-rose-950/35 dark:text-rose-300'
              : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-300',
          )}
        >
          {isStale ? (
            <AlertCircle className="h-4 w-4" aria-hidden />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[13.5px] font-semibold text-foreground">
              {kindTitle(kind, t)}
            </h3>
            {isStale ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-rose-300/60 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 dark:border-rose-400/30 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertCircle className="h-3 w-3" aria-hidden />
                {t('agents.proposal.stale')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-300/60 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-200">
                <Clock className="h-3 w-3" aria-hidden />
                {t('agents.proposal.waiting', { defaultValue: 'Waiting for you' })}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{summary}</p>
        </div>
      </div>

      <div className="space-y-2.5 px-4 pb-4 pt-3">
        {kind === 'create_budget' && (
          <dl className="rounded-[10px] border border-border bg-background/60 px-3">
            <ProposalDetailRow
              label={t('agents.proposal.detail.category', { defaultValue: 'Category' })}
              value={String(budgetProposal.category_name ?? budgetProposal.category_id ?? '?')}
            />
            <ProposalDetailRow
              label={t('agents.proposal.detail.monthlyLimit', {
                defaultValue: 'Monthly limit',
              })}
              value={fmt(budgetProposal.amount, budgetProposal.currency)}
            />
            <ProposalDetailRow
              label={t('agents.proposal.detail.starts', { defaultValue: 'Starts' })}
              value={formatProposalMonth(budgetProposal.month, dateLocale)}
            />
            <ProposalDetailRow
              label={t('agents.proposal.detail.repeats', { defaultValue: 'Repeats' })}
              value={
                budgetProposal.is_recurring === true
                  ? t('agents.proposal.detail.everyMonth', { defaultValue: 'Every month' })
                  : t('agents.proposal.detail.oneMonth', { defaultValue: 'One month only' })
              }
            />
          </dl>
        )}

        <SplitPreview proposed={data.proposed} />
        <ProposalChanges data={data} />

        {isStale && staleMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-300/60 bg-rose-50/70 px-2.5 py-2 text-xs text-rose-800 dark:border-rose-400/30 dark:bg-rose-950/30 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{staleMessage}</span>
          </div>
        )}

        {!isStale && activeError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-300/60 bg-rose-50/70 px-2.5 py-2 text-xs text-rose-800 dark:border-rose-400/30 dark:bg-rose-950/30 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{activeError}</span>
          </div>
        )}

        {!isStale && (
          readOnly ? (
            <p
              className="px-1 pt-0.5 text-[11.5px] leading-snug text-muted-foreground"
              data-testid="proposal-read-only"
            >
              {t('agents.proposal.readOnlyNotice', {
                defaultValue: 'View only. Ask an editor to apply or dismiss this proposal.',
              })}
            </p>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
              {kind === 'create_budget' && (
                <span className="me-auto text-[11.5px] text-muted-foreground">
                  {t('agents.proposal.createBudget.note', {
                    defaultValue: 'You can edit or remove it later in Budgets.',
                  })}
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => dismiss.mutate()}
                disabled={apply.isPending || dismiss.isPending}
                aria-busy={dismiss.isPending || undefined}
              >
                {dismiss.isPending ? (
                  <>
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                    {t('agents.proposal.dismissing', { defaultValue: 'Dismissing…' })}
                  </>
                ) : (
                  t('agents.proposal.dismiss', { defaultValue: 'Dismiss' })
                )}
              </Button>
              <Button
                size="sm"
                onClick={() => apply.mutate()}
                disabled={apply.isPending || dismiss.isPending}
                aria-busy={apply.isPending || undefined}
              >
                {apply.isPending ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                ) : (
                  <Check className="h-3.5 w-3.5" aria-hidden />
                )}
                {apply.isPending
                  ? t('agents.proposal.applying', { defaultValue: 'Applying…' })
                  : t('agents.proposal.applyChange', { defaultValue: 'Apply change' })}
              </Button>
            </div>
          )
        )}
      </div>

      {showRaw && (
        <ProposalRawDisclosure
          data={data}
          className="border-t border-border/70 px-4"
        />
      )}
    </section>
  )
}

function kindTitle(kind: ProposalKind, t: ReturnType<typeof useTranslation>['t']): string {
  if (kind === 'create_rule') return t('rules.newRule')
  if (kind === 'update_rule') return t('rules.editRule')
  if (kind === 'delete_rule') return t('rules.confirmDeleteTitle')
  if (kind === 'create_manual_account') return t('accounts.addManual')
  if (kind === 'update_manual_account') return t('accounts.editAccount')
  if (kind === 'create_payee') return t('payees.add')
  if (kind === 'update_payee') return t('payees.edit')
  if (kind === 'merge_payees') return t('payees.mergeTitle')
  return t(`agents.proposal.kind.${kind}`)
}

function assetTypeLabel(
  assetType: unknown,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  const raw = String(assetType ?? 'other')
  const suffix = raw
    .replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
    .replace(/^./, (c) => c.toUpperCase())
  return t(`assets.type${suffix}`, { defaultValue: raw })
}

function formatAssetMoney(
  amount: unknown,
  currency: unknown,
  displayLocale: string,
): string {
  if (amount == null) return '?'
  const n = typeof amount === 'number' ? amount : Number(amount)
  if (!Number.isFinite(n)) return '?'
  const c = typeof currency === 'string' && currency ? currency : 'BRL'
  return formatCurrency(n, c, displayLocale)
}

function assetFieldLabel(
  field: string,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  switch (field) {
    case 'name':
      return t('assets.name')
    case 'type':
      return t('assets.type')
    case 'currency':
      return t('assets.currency')
    case 'units':
      return t('assets.quantity')
    case 'purchase_date':
      return t('assets.purchaseDate')
    case 'purchase_price':
      return t('assets.purchasePrice')
    case 'sell_date':
      return t('assets.sellDate')
    case 'sell_price':
      return t('assets.sellPrice')
    case 'growth_type':
      return t('assets.growthType')
    case 'growth_rate':
      return t('assets.growthRate')
    case 'growth_frequency':
      return t('assets.growthFrequency')
    case 'growth_start_date':
      return t('assets.growthStartDate')
    case 'group_id':
      return t('assets.wallet')
    default:
      return field
  }
}

function formatChangeEntries(
  changes: Record<string, unknown>,
  target: Record<string, unknown>,
  changeLabels: ProposalData['change_labels'],
  t: ReturnType<typeof useTranslation>['t'],
  dateLocale: string,
  displayLocale: string,
  moneyFields: Set<string>,
  dateFields: Set<string>,
): string {
  const beforeCurrency = target.currency
  const afterCurrency = changes.currency ?? target.currency
  return Object.entries(changes)
    .map(([k, v]) => {
      const fieldLabel = assetFieldLabel(k, t)
      const labelPair = changeLabels?.[k]
      if (labelPair) {
        return `${fieldLabel}: ${String(labelPair.before ?? '∅')} → ${String(labelPair.after ?? '∅')}`
      }
      const rawBefore = target[k]
      const formatVal = (val: unknown, currency: unknown) => {
        if (val == null) return '∅'
        if (moneyFields.has(k)) return formatAssetMoney(val, currency, displayLocale)
        if (dateFields.has(k)) return formatDate(String(val), dateLocale)
        return String(val)
      }
      return `${fieldLabel}: ${formatVal(rawBefore, beforeCurrency)} → ${formatVal(v, afterCurrency)}`
    })
    .join(', ')
}

function accountTypeLabel(
  accountType: unknown,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  const type = String(accountType ?? '')
  return t(`accounts.type${type.charAt(0).toUpperCase()}${type.slice(1)}`)
}

function manualAccountFieldLabel(
  field: string,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  if (field === 'name') return t('accounts.accountName')
  if (field === 'type') return t('accounts.accountType')
  if (field === 'opening_balance') return t('accounts.openingBalanceDescription')
  if (field === 'opening_balance_date') return t('accounts.balanceDate')
  return field
}

function manualAccountChangeValue(
  field: string,
  value: unknown,
  currency: unknown,
  dateLocale: string,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  if (value == null) return '∅'
  if (field === 'opening_balance') return fmt(value, currency)
  if (field === 'opening_balance_date') return formatDate(String(value), dateLocale)
  if (field === 'type') return accountTypeLabel(value, t)
  return String(value)
}

function renderSummary(
  kind: ProposalKind,
  d: ProposalData,
  t: ReturnType<typeof useTranslation>['t'],
  dateLocale: string,
  displayLocale: string,
): string {
  const p = (d.proposed || {}) as Record<string, unknown>
  const tgt = (d.target || {}) as Record<string, unknown>
  switch (kind) {
    case 'categorize':
      return t('agents.proposal.summary.categorize', {
        count: d.affected_count ?? d.affected?.length ?? 0,
        category: d.target_category?.name ?? '?',
      })
    case 'create_category':
      return t('agents.proposal.summary.createCategory', {
        name: String(p.name ?? '?'),
      }) + (p.is_income === true ? ` · ${t('categories.isIncomeBadge')}` : '')
        + (d.name_collision ? `, ${t('agents.proposal.collision', { name: d.name_collision.name })}` : '')
    case 'create_budget':
      return t('agents.proposal.summary.createBudget', {
        category: String((p.category_name as string) ?? p.category_id ?? '?'),
        amount: fmt(p.amount, p.currency),
        month: formatProposalMonth(p.month, dateLocale),
      })
    case 'create_manual_account': {
      const balanceDate = p.opening_balance_date
        ? ` · ${t('agents.proposal.summary.manualAccountDate', {
            label: t('accounts.balanceDate'),
            date: formatDate(String(p.opening_balance_date), dateLocale),
          })}`
        : ''
      return t('agents.proposal.summary.createManualAccount', {
        name: String(p.name ?? '?'),
        type: accountTypeLabel(p.type, t),
        currentBalance: t('agents.proposal.summary.manualAccountMoney', {
          label: t('accounts.currentBalance'),
          amount: fmt(p.current_balance ?? p.opening_balance, p.currency),
        }),
        openingBalance: t('agents.proposal.summary.manualAccountMoney', {
          label: t('accounts.openingBalanceDescription'),
          amount: fmt(p.opening_balance, p.currency),
        }),
        balanceDate,
      })
        + (d.name_collision ? `. ${t('agents.proposal.collision', { name: d.name_collision.name })}` : '')
    }
    case 'create_payee_rule':
      return t('agents.proposal.summary.createPayeeRule', {
        pattern: String(p.match_pattern ?? '?'),
        category: String((p.category_name as string) ?? p.category_id ?? '?'),
      })
    case 'create_rule':
      return `“${String(p.name ?? '?')}”`
    case 'update_rule': {
      const changes = (d.changes || {}) as Record<string, unknown>
      return `${String(tgt.name ?? '?')} → ${Object.keys(changes).join(', ')}`
    }
    case 'delete_rule':
      return `“${String(tgt.name ?? '?')}”`
    case 'create_transaction':
      return t('agents.proposal.summary.createTransaction', {
        description: String(p.description ?? '?'),
        amount: fmt(p.amount, p.currency),
        type: String(p.type ?? '?'),
        date: String(p.date ?? ''),
        account: String((p.account_name as string) ?? '?'),
      }) + splitSummary(p as Record<string, unknown>, fmt)
    case 'create_recurring_transaction':
      return t('agents.proposal.summary.createRecurring', {
        description: String(p.description ?? '?'),
        amount: fmt(p.amount, p.currency),
        frequency: String(p.frequency ?? '?'),
        day: p.day_of_month ? `${p.day_of_month}` : '?',
        account: String((p.account_name as string) ?? '?'),
      }) + splitSummary(p as Record<string, unknown>, fmt)
    case 'update_recurring_transaction': {
      const changes = (d.changes || {}) as Record<string, unknown>
      const lines = Object.entries(changes).map(([k, v]) => {
        const before = tgt[k]
        return `${k}: ${String(before ?? '∅')} → ${String(v ?? '∅')}`
      })
      return t('agents.proposal.summary.updateRecurring', {
        description: String(tgt.description ?? '?'),
        changes: lines.join(', ') || t('agents.proposal.notSet', { defaultValue: 'Not set' }),
      })
    }
    case 'cancel_recurring_transaction':
      return t(d.mode === 'delete' ? 'agents.proposal.summary.deleteRecurring' : 'agents.proposal.summary.deactivateRecurring', {
        description: String(tgt.description ?? '?'),
      })
    case 'update_routine': {
      const c = (d.changes || {}) as Record<string, unknown>
      const parts: string[] = []
      if (c.active === false) parts.push(t('agents.proposal.routineChange.pause'))
      if (c.active === true) parts.push(t('agents.proposal.routineChange.resume'))
      if (c.name) parts.push(t('agents.proposal.routineChange.name', { name: String(c.name) }))
      if (c.schedule) parts.push(describeSchedule(c.schedule as RoutineSchedule, t, dateLocale))
      if (c.notify) parts.push(t(`agents.routines.notify.${String(c.notify)}`))
      if (c.instructions) parts.push(t('agents.proposal.routineChange.instructions', { instructions: String(c.instructions) }))
      return t('agents.proposal.summary.updateRoutine', { name: String(tgt.name ?? '?'), changes: parts.join('; ') })
    }
    case 'delete_routine':
      return t('agents.proposal.summary.deleteRoutine', { name: String(tgt.name ?? '?') })
    case 'run_routine':
      return t('agents.proposal.summary.runRoutine', { name: String(tgt.name ?? '?') })
    case 'create_routine':
      return t('agents.proposal.summary.createRoutine', {
        name: String(p.name ?? '?'),
        when: p.schedule
          ? describeSchedule(p.schedule as RoutineSchedule, t, dateLocale)
          : t('agents.proposal.notSet', { defaultValue: 'Not set' }),
        instructions: String(p.instructions ?? ''),
      })
    case 'create_goal':
      return t('agents.proposal.summary.createGoal', {
        name: String(p.name ?? '?'),
        target: fmt(p.target_amount, p.currency),
        deadline: p.deadline
          ? String(p.deadline)
          : t('agents.proposal.notSet', { defaultValue: 'Not set' }),
      })
    case 'link_transfer':
    case 'unlink_transfer': {
      const legs = d.legs || []
      // Debit first: money leaves that account and lands in the credit one.
      const from = legs.find((l) => l.type === 'debit') ?? legs[0]
      const to = legs.find((l) => l !== from)
      return t(
        kind === 'link_transfer' ? 'agents.proposal.summary.linkTransfer' : 'agents.proposal.summary.unlinkTransfer',
        { from: legLabel(from, dateLocale), to: legLabel(to, dateLocale) },
      )
    }
    case 'update_goal': {
      const changes = (d.changes || {}) as Record<string, unknown>
      const lines = Object.entries(changes).map(([k, v]) => {
        const before = tgt[k]
        return `${k}: ${String(before ?? '∅')} → ${String(v ?? '∅')}`
      })
      return t('agents.proposal.summary.updateGoal', {
        name: String(tgt.name ?? '?'),
        changes: lines.join(', ') || t('agents.proposal.notSet', { defaultValue: 'Not set' }),
      })
    }
    case 'update_budget': {
      const changes = (d.changes || {}) as Record<string, unknown>
      return t('agents.proposal.summary.updateBudget', {
        category: String((tgt.category_name as string) ?? tgt.category_id ?? '?'),
        month: String(tgt.month ?? '?'),
        before: fmt(tgt.amount, tgt.currency),
        after: fmt(changes.amount, tgt.currency),
      })
    }
    case 'update_manual_account': {
      const changes = (d.changes || {}) as Record<string, unknown>
      const changedFields = Object.entries(changes).map(([field, value]) => (
        t('agents.proposal.summary.manualAccountChange', {
          field: manualAccountFieldLabel(field, t),
          before: manualAccountChangeValue(field, tgt[field], tgt.currency, dateLocale, t),
          after: manualAccountChangeValue(field, value, tgt.currency, dateLocale, t),
        })
      ))
      return t('agents.proposal.summary.updateManualAccount', {
        name: String(tgt.name ?? '?'),
        currentBalance: t('agents.proposal.summary.manualAccountMoney', {
          label: t('accounts.currentBalance'),
          amount: fmt(tgt.current_balance, tgt.currency),
        }),
        changes: changedFields.join('. ') || t('agents.proposal.summary.manualAccountNoChanges'),
      })
        + (d.name_collision ? `. ${t('agents.proposal.collision', { name: d.name_collision.name })}` : '')
    }
    case 'delete_budget':
      return t(tgt.is_recurring ? 'agents.proposal.summary.deleteRecurringBudget' : 'agents.proposal.summary.deleteBudget', {
        category: String((tgt.category_name as string) ?? tgt.category_id ?? '?'),
        amount: fmt(tgt.amount, tgt.currency),
        month: String(tgt.month ?? '?'),
      })
    case 'update_transaction_notes': {
      const changes = (d.changes || {}) as Record<string, unknown>
      return t('agents.proposal.summary.updateTransactionNotes', {
        description: String(tgt.description ?? '?'),
        before: String(tgt.notes || '∅'),
        after: String(changes.notes || '∅'),
      })
    }
    // ProposalChanges lists what changes below the name.
    case 'update_transaction':
      return String(tgt.description ?? '?')
    case 'create_payee':
      return String(p.name ?? '?')
    case 'update_payee':
      return String(tgt.name ?? '?')
    case 'merge_payees':
      return `${(d.sources ?? []).map((source) => source.name).join(', ') || '?'} → ${String(tgt.name ?? '?')}`
    case 'create_category_group':
      return t('agents.proposal.summary.createCategoryGroup', {
        name: String(p.name ?? '?'),
      }) + (d.name_collision ? `, ${t('agents.proposal.collision', { name: d.name_collision.name })}` : '')
    case 'create_asset': {
      const val = p.current_value ?? p.purchase_price
      return t('agents.proposal.summary.createAsset', {
        name: String(p.name ?? '?'),
        type: assetTypeLabel(p.type, t),
        amount: val != null
          ? formatAssetMoney(val, p.currency, displayLocale)
          : t('agents.proposal.notSet', { defaultValue: 'Not set' }),
      }) + (d.name_collision ? `, ${t('agents.proposal.collision', { name: d.name_collision.name })}` : '')
    }
    case 'update_asset': {
      const changes = (d.changes || {}) as Record<string, unknown>
      const formattedChanges = formatChangeEntries(
        changes,
        tgt,
        d.change_labels,
        t,
        dateLocale,
        displayLocale,
        new Set(['purchase_price', 'sell_price']),
        new Set(['purchase_date', 'sell_date', 'growth_start_date']),
      )
      const parts = [
        ...(formattedChanges ? [formattedChanges] : []),
        ...(d.regenerate_growth ? [t('agents.proposal.summary.regenerateGrowth')] : []),
      ]
      return t('agents.proposal.summary.updateAsset', {
        name: String(tgt.name ?? '?'),
        changes: parts.join(', ') || t('agents.proposal.notSet', { defaultValue: 'Not set' }),
      })
    }
    case 'archive_assets': {
      const items = d.affected ?? []
      const count = d.affected_count ?? items.length
      const names = items.map((a) => a.name ?? a.id).join(', ') || '?'
      return t(
        d.is_archived === false
          ? 'agents.proposal.summary.unarchiveAssets'
          : 'agents.proposal.summary.archiveAssets',
        { count, names },
      )
    }
    case 'asset_purchase_backfill': {
      const changes = (d.changes || {}) as Record<string, unknown>
      const parts: string[] = []
      if (changes.purchase_price !== undefined || changes.purchase_date !== undefined) {
        parts.push(
          t('agents.proposal.summary.assetBackfillPurchase', {
            amount: formatAssetMoney(
              changes.purchase_price ?? tgt.purchase_price,
              tgt.currency,
              displayLocale,
            ),
            date: changes.purchase_date
              ? formatDate(String(changes.purchase_date), dateLocale)
              : tgt.purchase_date
                ? formatDate(String(tgt.purchase_date), dateLocale)
                : t('agents.proposal.notSet', { defaultValue: 'Not set' }),
          }),
        )
      }
      const entries = d.value_entries ?? d.values ?? []
      if (entries.length > 0) {
        parts.push(t('agents.proposal.summary.assetBackfillValues', { count: entries.length }))
      }
      return t('agents.proposal.summary.assetPurchaseBackfill', {
        name: String(tgt.name ?? '?'),
        details: parts.join(' · ') || t('agents.proposal.notSet', { defaultValue: 'Not set' }),
      })
    }
    default:
      return ''
  }
}

function legLabel(leg: TransferLeg | undefined, dateLocale: string): string {
  if (!leg) return '?'
  const parts = [String(leg.account_name ?? leg.description ?? '?'), fmt(leg.amount, leg.currency)]
  if (leg.date) parts.push(`(${formatDate(leg.date, dateLocale)})`)
  return parts.join(' ')
}

function fmt(amount: unknown, currency: unknown): string {
  if (amount == null) return '?'
  const n = typeof amount === 'number' ? amount : Number(amount) || 0
  const c = typeof currency === 'string' ? currency : 'BRL'
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: c }).format(n)
  } catch {
    return `${c} ${n.toFixed(2)}`
  }
}

/** " · Food 120.00, Home 80.00" for a proposal split across categories,
 * so the user sees where the money goes before Apply. */
function splitSummary(p: Record<string, unknown>, format: typeof fmt): string {
  const block = p.category_lines as { lines?: Array<Record<string, unknown>> } | undefined
  if (!block?.lines?.length) return ''
  return ' · ' + block.lines
    .map((line) => `${String(line.category_name ?? '?')} ${format(line.amount, p.currency)}`)
    .join(', ')
}

/** The parts a proposal validated, in the shape the API takes, or undefined. */
function categoryLinesPayload(p: Record<string, unknown>) {
  const block = p.category_lines as { share_type?: string; lines?: Array<Record<string, unknown>> } | undefined
  if (!block || !Array.isArray(block.lines) || block.lines.length < 2) return undefined
  const percent = block.share_type === 'percent'
  return {
    share_type: percent ? 'percent' : 'exact',
    lines: block.lines.map((line) => (
      percent
        ? { category_id: String(line.category_id), share_pct: Number(line.share_pct) }
        : { category_id: String(line.category_id), amount: Number(line.amount) }
    )),
  }
}

function safeStringify(o: unknown): string {
  try {
    return JSON.stringify(o, null, 2)
  } catch {
    return String(o)
  }
}

function SplitPreview({ proposed }: { proposed?: Record<string, unknown> }) {
  const p = proposed || {}
  const splits = p.splits as { share_type?: string; items?: Array<Record<string, unknown>> } | undefined
  if (!splits || !Array.isArray(splits.items) || splits.items.length === 0) return null
  const groupName = (p.group_name as string) || ''
  const currency = typeof p.currency === 'string' ? p.currency : 'BRL'
  const shareType = splits.share_type || 'equal'
  return (
    <div className="mt-1.5 text-[12px] border rounded px-2 py-1.5 bg-background/40">
      <div className="text-muted-foreground mb-1">
        {groupName ? `${groupName} · ` : ''}{shareType}
      </div>
      <ul className="space-y-0.5">
        {splits.items.map((s, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span>{String(s.member_name ?? s.member_id ?? '?')}</span>
            <span className="tabular-nums">
              {fmt(s.share_amount, currency)}
              {s.share_pct != null ? ` (${Number(s.share_pct)}%)` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// The preview found the name taken; creating it anyway would make a duplicate.
function rejectNameCollision(data: ProposalData): void {
  if (data.name_collision) throw new Error(`The name is already used by ${data.name_collision.name}`)
}

// Each kind maps to one Securo endpoint already exposed via lib/api.ts.
// Returns a string ref (id of the new entity) when available, kept as the
// created-object link target and in the stored resolution.
async function applyProposal(data: ProposalData): Promise<string | void> {
  const p = (data.proposed || {}) as Record<string, unknown>
  switch (data.kind) {
    case 'categorize': {
      const ids = (data.affected || []).map((a) => a.id)
      const res = await transactions.bulkCategorize(ids, data.target_category!.id)
      return `${res.updated} updated`
    }
    case 'create_category': {
      rejectNameCollision(data)
      const c = await categories.create({
        name: String(p.name),
        group_id: (p.group_id as string) || undefined,
        icon: (p.icon as string) || undefined,
        color: (p.color as string) || undefined,
        is_income: p.is_income === true,
      })
      return c.id
    }
    case 'create_budget': {
      const b = await budgets.create({
        category_id: String(p.category_id),
        amount: Number(p.amount),
        month: String(p.month),
        // A budget proposed for every month is created for every month.
        is_recurring: p.is_recurring === true,
      })
      return b.id
    }
    case 'create_manual_account': {
      const account = await accounts.create({
        name: String(p.name),
        type: String(p.type),
        currency: String(p.currency),
        balance: Number(p.opening_balance),
        balance_date: (p.opening_balance_date as string) || undefined,
      })
      return account.id
    }
    case 'create_payee_rule': {
      const r = await rules.create({
        name: `Rule: ${String(p.match_pattern).slice(0, 60)}`,
        conditions_op: 'and',
        conditions: [
          { field: 'description', op: 'contains', value: String(p.match_pattern) },
        ],
        actions: [{ op: 'set_category', value: String(p.category_id) }],
        priority: 10,
        is_active: true,
      })
      return r.id
    }
    case 'create_rule': {
      const r = await rules.create(p as unknown as Parameters<typeof rules.create>[0])
      return r.id
    }
    case 'update_rule': {
      const id = String((data.target as Record<string, unknown>).id)
      await rules.update(id, (data.changes || {}) as Parameters<typeof rules.update>[1])
      return id
    }
    case 'delete_rule': {
      const id = String((data.target as Record<string, unknown>).id)
      await rules.delete(id)
      return id
    }
    case 'create_transaction': {
      // If the proposal includes group splits, translate the agent's
      // {member_id, share_amount, share_pct} preview into the API's
      // {group_member_id, share_amount, share_pct} schema. The backend
      // service re-runs the math in `equal` mode so passing the per-
      // member amounts back is not required, but we keep them so an
      // exact/percent split round-trips identically to the preview.
      const splitsBlock = p.splits as { share_type?: string; items?: Array<Record<string, unknown>> } | undefined
      const splitsPayload = splitsBlock && Array.isArray(splitsBlock.items) && splitsBlock.items.length > 0
        ? {
            share_type: String(splitsBlock.share_type || 'equal'),
            splits: splitsBlock.items.map((it) => ({
              group_member_id: String(it.member_id),
              ...(it.share_amount != null ? { share_amount: Number(it.share_amount) } : {}),
              ...(it.share_pct != null ? { share_pct: Number(it.share_pct) } : {}),
            })),
          }
        : undefined
      const linesPayload = categoryLinesPayload(p)
      const t = await transactions.create({
        description: String(p.description),
        amount: Number(p.amount),
        currency: (p.currency as string) || undefined,
        type: (p.type as string) || undefined,
        date: (p.date as string) || undefined,
        account_id: (p.account_id as string) || undefined,
        category_id: (p.category_id as string) || undefined,
        notes: (p.notes as string) || undefined,
        ...(splitsPayload ? { splits: splitsPayload } : {}),
        ...(linesPayload ? { category_lines: linesPayload, category_id: undefined } : {}),
      } as Parameters<typeof transactions.create>[0])
      return t.id
    }
    case 'create_recurring_transaction': {
      const rt = await recurring.create({
        description: String(p.description),
        amount: Number(p.amount),
        currency: (p.currency as string) || undefined,
        type: (p.type as string) || undefined,
        frequency: (p.frequency as string) || undefined,
        day_of_month: (p.day_of_month as number) ?? undefined,
        start_date: (p.start_date as string) || undefined,
        end_date: (p.end_date as string) || undefined,
        account_id: (p.account_id as string) || undefined,
        category_id: (p.category_id as string) || undefined,
        // Every occurrence of the bill starts with these parts.
        ...(categoryLinesPayload(p) ? { category_lines: categoryLinesPayload(p), category_id: undefined } : {}),
      } as Parameters<typeof recurring.create>[0])
      return rt.id
    }
    case 'update_recurring_transaction': {
      const id = String((data.target as Record<string, unknown>).id)
      await recurring.update(id, (data.changes || {}) as Parameters<typeof recurring.update>[1])
      return id
    }
    case 'cancel_recurring_transaction': {
      const id = String((data.target as Record<string, unknown>).id)
      if (data.mode === 'delete') {
        await recurring.delete(id)
      } else {
        await recurring.update(id, { is_active: false } as Parameters<typeof recurring.update>[1])
      }
      return id
    }
    case 'update_routine': {
      const id = String((data.target as Record<string, unknown>).id)
      await agents.routines.update(id, (data.changes || {}) as Parameters<typeof agents.routines.update>[1])
      return id
    }
    case 'delete_routine': {
      const id = String((data.target as Record<string, unknown>).id)
      await agents.routines.remove(id)
      return id
    }
    case 'run_routine': {
      const id = String((data.target as Record<string, unknown>).id)
      await agents.routines.runNow(id)
      return id
    }
    case 'create_routine': {
      const agentId = String(p.agent_id ?? '')
      if (!agentId) throw new Error('no agent')
      const r = await agents.routines.create(agentId, {
        name: String(p.name),
        instructions: String(p.instructions),
        schedule: p.schedule as RoutineSchedule,
        notify: (p.notify as 'new' | 'always') || 'new',
      })
      return r.id
    }
    case 'create_goal': {
      const g = await goals.create({
        name: String(p.name),
        target_amount: Number(p.target_amount),
        currency: (p.currency as string) || undefined,
        deadline: (p.deadline as string) || undefined,
        initial_amount: (p.initial_amount as number) ?? undefined,
        icon: (p.icon as string) || undefined,
        color: (p.color as string) || undefined,
      } as Parameters<typeof goals.create>[0])
      return g.id
    }
    case 'link_transfer': {
      const res = await transactions.linkTransfer(data.transaction_ids || [])
      return res.transfer_pair_id
    }
    case 'unlink_transfer': {
      const pairId = String(data.transfer_pair_id)
      await transactions.unlinkTransfer(pairId)
      return pairId
    }
    case 'update_goal': {
      const id = String((data.target as Record<string, unknown>).id)
      await goals.update(id, (data.changes || {}) as Parameters<typeof goals.update>[1])
      return id
    }
    case 'update_budget': {
      // Only the amount goes out, the same edit the budgets page makes.
      const id = String((data.target as Record<string, unknown>).id)
      await budgets.update(id, { amount: Number((data.changes as Record<string, unknown>).amount) })
      return id
    }
    case 'update_manual_account': {
      const id = String((data.target as Record<string, unknown>).id)
      const c = (data.changes || {}) as Record<string, unknown>
      const payload: Record<string, unknown> = {}
      if (c.opening_balance !== undefined) payload.balance = Number(c.opening_balance)
      if (c.opening_balance_date !== undefined) payload.balance_date = c.opening_balance_date as string
      if (typeof c.name === 'string') payload.name = c.name
      if (typeof c.type === 'string') payload.type = c.type
      await accounts.update(
        id,
        payload as Parameters<typeof accounts.update>[1],
      )
      return id
    }
    case 'delete_budget': {
      const id = String((data.target as Record<string, unknown>).id)
      await budgets.delete(id)
      return id
    }
    case 'update_transaction_notes': {
      // Only `notes` goes out, so the edit cannot reach amount, date or account.
      const id = String((data.target as Record<string, unknown>).id)
      const notes = (data.changes as Record<string, unknown> | undefined)?.notes
      await transactions.update(id, { notes: typeof notes === 'string' ? notes : null })
      return id
    }
    case 'update_transaction': {
      const id = String((data.target as Record<string, unknown>).id)
      await transactions.update(id, (data.changes || {}) as Parameters<typeof transactions.update>[1])
      return id
    }
    case 'create_payee': {
      const payee = await payees.create({ ...p, name: String(p.name) })
      return payee.id
    }
    case 'update_payee': {
      const id = String((data.target as Record<string, unknown>).id)
      await payees.update(id, (data.changes || {}) as Parameters<typeof payees.update>[1])
      return id
    }
    case 'merge_payees': {
      const id = String((data.target as Record<string, unknown>).id)
      await payees.merge(id, (data.sources ?? []).map((source) => source.id))
      return id
    }
    case 'create_category_group': {
      rejectNameCollision(data)
      const g = await categoryGroups.create({
        name: String(p.name),
        icon: (p.icon as string) || undefined,
        color: (p.color as string) || undefined,
      })
      return g.id
    }
    case 'create_asset': {
      const payload: Record<string, unknown> = { ...p }
      delete payload.group_name
      const created = await assets.create(payload as Parameters<typeof assets.create>[0])
      return created.id
    }
    case 'update_asset': {
      const id = String((data.target as Record<string, unknown>).id)
      const raw: Record<string, unknown> = { ...((data.changes || {}) as Record<string, unknown>) }
      const valueEntry = raw.value_entry as { amount: number; date: string } | undefined
      delete raw.value_entry
      delete raw.group_name
      if (Object.keys(raw).length > 0 || data.regenerate_growth) {
        await assets.update(
          id,
          raw as Parameters<typeof assets.update>[1],
          data.regenerate_growth ? { regenerateGrowth: true } : undefined,
        )
      }
      if (valueEntry) {
        await assets.addValue(id, {
          amount: Number(valueEntry.amount),
          date: String(valueEntry.date),
        })
      }
      return id
    }
    case 'archive_assets': {
      const ids = data.asset_ids?.length
        ? data.asset_ids
        : (data.affected ?? []).map((a) => a.id)
      const targetArchived = data.is_archived ?? true
      const result = await assets.archiveBatch(ids, targetArchived)
      const missingIds = Array.from(
        new Set([...(data.missing_ids ?? []), ...(result.missing_ids ?? [])]),
      )
      if (missingIds.length > 0) {
        throw new StaleArchiveProposalError(missingIds, result.updated_count)
      }
      return `${result.updated_count} updated`
    }
    case 'asset_purchase_backfill': {
      const id = String((data.target as Record<string, unknown>).id)
      const raw: Record<string, unknown> = { ...((data.changes || {}) as Record<string, unknown>) }
      const entries = data.value_entries ?? data.values ?? []
      await assets.backfill(id, {
        ...(raw.purchase_date !== undefined ? { purchase_date: String(raw.purchase_date) } : {}),
        ...(raw.purchase_price !== undefined ? { purchase_price: Number(raw.purchase_price) } : {}),
        values: entries.map((entry) => ({
          date: String(entry.date),
          amount: Number(entry.amount),
        })),
      })
      return id
    }
  }
}
