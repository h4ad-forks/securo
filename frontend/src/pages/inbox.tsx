import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CircleCheck,
  Clock,
  Info,
  Loader2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  accounts as accountsApi,
  categories as categoriesApi,
  categoryFallback,
  categoryGroups as categoryGroupsApi,
  inbox as inboxApi,
  reconciliation as reconciliationApi,
  type InboxItem,
  type ProposalDecision,
} from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { invalidateFinancialQueries } from '@/lib/invalidate-queries'
import { useWorkspace } from '@/contexts/workspace-context'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/assistant/status-chip'
import { cn } from '@/lib/utils'
import {
  asNumber,
  asString,
  buildProposalRows,
  categorySuggestionFromItem,
  createdObjectLink,
  formatDateTime,
  inboxAgentColor,
  inboxAgentName,
  inboxItemTypeLabel,
  inboxSourceLabel,
  localeFor,
  proposalAffected,
  proposalAffectedCount,
  proposalCurrency,
  proposalDecisionCopy,
  proposalIdFromItem,
  proposalParts,
  proposalPayload,
  proposalPrimaryLabel,
  reconciliationFromItem,
  reconciliationIdFromItem,
  safeDecode,
  type FormatContext,
} from '@/components/inbox/helpers'
import { AgentBadge, JsonDisclosure, OffNotice, QuietRow } from '@/components/inbox/primitives'
import { InboxRail } from '@/components/inbox/inbox-rail'
import { ProposalWorkbench } from '@/components/inbox/proposal-workbench'
import { CategorySuggestionWorkbench } from '@/components/inbox/category-suggestion-workbench'
import { ReconciliationWorkbench } from '@/components/inbox/reconciliation-workbench'
import { InboxInspector } from '@/components/inbox/inbox-inspector'
import { DecisionBar } from '@/components/inbox/decision-bar'

type ResolvedAction = 'applied' | 'dismissed' | 'accepted' | 'rejected' | 'declined'

interface ResolvedState {
  item: InboxItem
  action: ResolvedAction
  decision: ProposalDecision | null
}

function isConflictError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const response = (error as { response?: { status?: number } }).response
  return response?.status === 409 || (error as { status?: number }).status === 409
}

export default function InboxPage() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const workspace = useWorkspace()
  const { canWrite } = workspace
  const { agentsEnabled, isKnown: flagsKnown } = useFeatureFlags()
  const { itemId: routeItemId } = useParams<{ itemId?: string }>()
  const [searchParams] = useSearchParams()
  const sourceParam = searchParams.get('source') ?? undefined
  const queryItemId = searchParams.get('item') ?? undefined
  const rawSelectedId = routeItemId ?? queryItemId ?? null
  const selectedId = rawSelectedId ? safeDecode(rawSelectedId) : null
  const workspaceName = workspace.current?.name ?? t('inbox.workspaceFallback', 'Workspace')
  const lang = i18n.resolvedLanguage ?? i18n.language
  const locale = localeFor(lang)

  const [searchText, setSearchText] = useState('')
  const [categoryChoices, setCategoryChoices] = useState<Record<string, string>>({})
  const [resolved, setResolved] = useState<ResolvedState | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const inboxQuery = useQuery({
    queryKey: ['inbox'],
    queryFn: () => (sourceParam ? inboxApi.list({ source: sourceParam }) : inboxApi.list()),
    staleTime: 0,
  })

  const items = inboxQuery.data?.items ?? []
  const waiting = asNumber(inboxQuery.data?.waiting) ?? items.length

  const selectedResolved = selectedId && resolved?.item.id === selectedId ? resolved : null
  const selectedItem = selectedResolved
    ? null
    : selectedId
      ? items.find((item) => item.id === selectedId) ?? null
      : items[0] ?? null
  const activeItem = selectedResolved?.item ?? selectedItem
  const isEmptyState = items.length === 0 && !selectedResolved
  const isStaleSelection = Boolean(selectedId) && !activeItem && !isEmptyState

  const needAuxData = Boolean(activeItem)
  const { data: categoryList = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi?.list?.() ?? Promise.resolve([]),
    enabled: needAuxData,
  })
  const { data: groupList = [] } = useQuery({
    queryKey: ['categoryGroups'],
    queryFn: () => categoryGroupsApi?.list?.() ?? Promise.resolve([]),
    enabled: needAuxData,
  })
  const { data: accountList = [] } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi?.list?.() ?? Promise.resolve([]),
    enabled: needAuxData,
  })

  const inboxHref = (id?: string | null) => {
    const base = id ? `/inbox/${encodeURIComponent(id)}` : '/inbox'
    return sourceParam ? `${base}?source=${encodeURIComponent(sourceParam)}` : base
  }

  const selectItem = (item: InboxItem) => {
    setErrorMessage(null)
    navigate(inboxHref(item.id))
  }

  const invalidateAfterDecision = () => {
    for (const key of [
      'inbox',
      'agent-routines',
      'agent-conversations',
      'notifications',
      'agent-proposals',
      'agent-pending-proposals',
      'category-suggestions',
      'category-fallback',
      'reconciliation-suggestions',
      'reconciliation-history',
      'rules',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
    invalidateFinancialQueries(queryClient)
  }

  const proposalMutation = useMutation({
    mutationFn: async ({ item, action }: { item: InboxItem; action: 'apply' | 'dismiss' }) => {
      const proposalId = proposalIdFromItem(item)
      const decision = action === 'apply'
        ? await inboxApi.applyProposal(proposalId)
        : await inboxApi.dismissProposal(proposalId)
      return { decision, action }
    },
    onSuccess: ({ decision, action }, variables) => {
      setErrorMessage(null)
      setResolved({
        item: variables.item,
        action: action === 'apply' ? 'applied' : 'dismissed',
        decision,
      })
      invalidateAfterDecision()
      toast.success(
        action === 'apply'
          ? t('inbox.toast.applied', 'Change applied')
          : t('inbox.toast.dismissed', 'Dismissed'),
      )
    },
    onError: (error) => {
      const conflict = isConflictError(error)
      const message = conflict
        ? t('inbox.error.conflict', 'This proposal changed since it was prepared. The queue was refreshed.')
        : extractApiError(error, t('inbox.error.decision', "Couldn't save your decision. Try again."))
      setErrorMessage(message)
      toast.error(message)
      if (conflict) {
        void queryClient.invalidateQueries({ queryKey: ['agent-conversations'] })
        void queryClient.invalidateQueries({ queryKey: ['inbox'] })
        void inboxQuery.refetch()
      }
    },
  })

  interface CategoryActionVariables {
    action: 'decide' | 'reject'
    decisions?: { transaction_id: string; category_id: string }[]
    rejectIds?: string[]
    item?: InboxItem
  }

  const categoryMutation = useMutation({
    mutationFn: async (variables: CategoryActionVariables) => {
      if (variables.action === 'reject') {
        const result = await categoryFallback.reject(variables.rejectIds ?? [])
        return { result, action: variables.action }
      }
      const result = await categoryFallback.decide(variables.decisions ?? [])
      return { result, action: variables.action }
    },
    onSuccess: ({ result, action }, variables) => {
      setErrorMessage(null)
      if (variables.item) {
        setResolved({
          item: variables.item,
          action: action === 'decide' ? 'accepted' : 'rejected',
          decision: null,
        })
      }
      invalidateAfterDecision()
      if (action === 'decide') {
        const changed = 'changed' in result ? result.changed : 1
        toast.success(
          t('inbox.toast.categoryApplied', {
            count: changed,
            defaultValue: 'Category applied',
          }),
        )
      } else {
        toast.success(t('inbox.toast.rejected', 'Suggestion rejected'))
      }
    },
    onError: (error) => {
      const message = extractApiError(
        error,
        t('inbox.error.category', "Couldn't apply the category suggestion. Try again."),
      )
      setErrorMessage(message)
      toast.error(message)
    },
  })

  const batchCategoryMutation = useMutation({
    mutationFn: ({
      decisions,
    }: {
      decisions: { transaction_id: string; category_id: string }[]
      item?: InboxItem
    }) => categoryFallback.decide(decisions),
    onSuccess: (result, variables) => {
      setErrorMessage(null)
      if (variables.item) {
        setResolved({ item: variables.item, action: 'accepted', decision: null })
      }
      invalidateAfterDecision()
      toast.success(
        t('inbox.toast.categoriesApplied', {
          count: result.changed,
          defaultValue: 'Applied {{count}} categories',
        }),
      )
    },
    onError: (error) => {
      const message = extractApiError(
        error,
        t('inbox.error.categories', "Couldn't apply the category suggestions. Try again."),
      )
      setErrorMessage(message)
      toast.error(message)
    },
  })

  const reconciliationMutation = useMutation({
    mutationFn: async ({ item, action }: { item: InboxItem; action: 'accept' | 'decline' }) => {
      const id = reconciliationIdFromItem(item)
      return action === 'accept' ? reconciliationApi.accept(id) : reconciliationApi.decline(id)
    },
    onSuccess: (_result, variables) => {
      setErrorMessage(null)
      setResolved({
        item: variables.item,
        action: variables.action === 'accept' ? 'accepted' : 'declined',
        decision: null,
      })
      invalidateAfterDecision()
      toast.success(
        variables.action === 'accept'
          ? t('inbox.toast.matchAccepted', 'Match accepted')
          : t('inbox.toast.matchDeclined', 'Match declined'),
      )
    },
    onError: (error) => {
      const message = extractApiError(
        error,
        t('inbox.error.reconciliation', "Couldn't save your decision on this match. Try again."),
      )
      setErrorMessage(message)
      toast.error(message)
    },
  })

  if (inboxQuery.isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">{t('inbox.loading', 'Loading Inbox…')}</span>
      </div>
    )
  }

  if (inboxQuery.isError && !inboxQuery.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          >
            <TriangleAlert className="size-5" />
          </span>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            {t('inbox.error.title', "Couldn't load Inbox.")}
          </h1>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            {extractApiError(
              inboxQuery.error,
              t('inbox.error.description', 'Check your connection and try again.'),
            )}
          </p>
          <Button type="button" variant="outline" size="sm" className="h-8 px-3" onClick={() => void inboxQuery.refetch()}>
            {t('inbox.error.retry', 'Retry')}
          </Button>
        </div>
      </div>
    )
  }

  const agentsOff = flagsKnown && !agentsEnabled
  const activeProposalKind = activeItem?.type === 'proposal'
    ? asString(proposalPayload(activeItem).kind) ?? activeItem.kind
    : ''

  const proposalState = activeItem?.type === 'proposal'
    ? (() => {
        const p = proposalPayload(activeItem)
        const kind = asString(p.kind) ?? activeItem.kind
        const parts = proposalParts(p)
        const currency = proposalCurrency(p, parts)
        const ctx: FormatContext = {
          t,
          lang,
          locale,
          currency,
          categories: categoryList,
          accounts: accountList,
          conditionsOp: asString(p.conditions_op) ?? 'and',
        }
        const rows = buildProposalRows(p, { ...ctx, parts })
        const affected = proposalAffected(p, currency, categoryList)
        const affectedCount = proposalAffectedCount(p, affected)
        return {
          p,
          kind,
          rows,
          copy: proposalDecisionCopy(activeItem, kind, p, ctx, rows),
          primaryLabel: proposalPrimaryLabel(kind, affectedCount, t),
        }
      })()
    : null

  const activeCategoryView = activeItem?.type === 'category_suggestion'
    ? categorySuggestionFromItem(activeItem)
    : null
  const activeCategoryChoice = activeItem
    ? categoryChoices[activeItem.id] ?? activeCategoryView?.categoryId ?? ''
    : ''
  const categorySiblings = items.filter((item) => item.type === 'category_suggestion')
  const activeReconciliation = activeItem?.type === 'reconciliation'
    ? reconciliationFromItem(activeItem)
    : null

  const acceptCategory = () => {
    if (!activeItem || !activeCategoryView || !activeCategoryChoice) return
    categoryMutation.mutate({
      action: 'decide',
      decisions: [{ transaction_id: activeCategoryView.transactionId, category_id: activeCategoryChoice }],
      item: activeItem,
    })
  }
  const rejectCategory = () => {
    if (!activeItem || !activeCategoryView) return
    categoryMutation.mutate({
      action: 'reject',
      rejectIds: [activeCategoryView.transactionId],
      item: activeItem,
    })
  }
  const acceptAllCategories = () => {
    if (!activeItem) return
    const decisions = categorySiblings
      .map((sibling) => {
        const view = categorySuggestionFromItem(sibling)
        const categoryId = sibling.id === activeItem.id
          ? activeCategoryChoice || view.categoryId
          : view.categoryId
        return { transaction_id: view.transactionId, category_id: categoryId }
      })
      .filter((decision) => decision.transaction_id && decision.category_id)
    if (decisions.length === 0) return
    batchCategoryMutation.mutate({ decisions, item: activeItem })
  }

  const resolvedChipLabel = (action: ResolvedAction) => {
    switch (action) {
      case 'applied':
        return t('inbox.resolved.applied', 'Applied')
      case 'dismissed':
        return t('inbox.resolved.dismissed', 'Dismissed')
      case 'accepted':
        return t('inbox.resolved.accepted', 'Accepted')
      case 'rejected':
        return t('inbox.resolved.rejected', 'Rejected')
      case 'declined':
        return t('inbox.resolved.declined', 'Declined')
    }
  }

  const resolvedIsPositive = selectedResolved
    ? selectedResolved.action === 'applied' || selectedResolved.action === 'accepted'
    : false
  const resolvedKind = selectedResolved
    ? selectedResolved.decision?.applied_kind ??
      (selectedResolved.item.type === 'proposal'
        ? asString(proposalPayload(selectedResolved.item).kind) ?? selectedResolved.item.kind
        : selectedResolved.item.kind)
    : null
  const resolvedLink = selectedResolved && resolvedIsPositive
    ? selectedResolved.item.type === 'category_suggestion'
      ? { href: '/transactions', label: t('inbox.link.openTransactions', 'Open transactions') }
      : selectedResolved.item.type === 'reconciliation'
        ? null
        : createdObjectLink(resolvedKind, t)
    : null
  const resolvedDetail = selectedResolved
    ? selectedResolved.action === 'dismissed' || selectedResolved.action === 'rejected' || selectedResolved.action === 'declined'
      ? t('inbox.resolved.nothingChanged', 'Nothing changed.')
      : selectedResolved.item.type === 'category_suggestion'
        ? t('inbox.resolved.categoryDetail', 'The transaction was filed under the chosen category.')
        : selectedResolved.item.type === 'reconciliation'
          ? t('inbox.resolved.reconciliationDetail', 'The payment was linked to what it matches.')
          : t('inbox.resolved.appliedDetail', 'The change was applied and is ready to use.')
    : ''

  const originInfo = (() => {
    if (!activeItem) return null
    const agentName =
      inboxAgentName(activeItem) ??
      (activeItem.source_kind === 'thread'
        ? t('inbox.source.assistant', 'Assistant')
        : asString(activeItem.source) ?? inboxSourceLabel(activeItem, t))
    let label = asString(activeItem.source) ?? inboxSourceLabel(activeItem, t)
    let href: string | null = null
    if (activeItem.source_kind === 'thread' && activeItem.conversation_id) {
      href = `/assistant?thread=${encodeURIComponent(activeItem.conversation_id)}`
      label = asString(activeItem.source) ?? t('inbox.origin.aThread', 'a thread')
    } else if (activeItem.routine_id) {
      href = `/routines/${encodeURIComponent(activeItem.routine_id)}`
    } else if (activeItem.conversation_id) {
      href = `/assistant?thread=${encodeURIComponent(activeItem.conversation_id)}`
    } else if (activeItem.source_kind === 'rules') {
      href = '/rules'
    } else if (activeItem.type === 'category_suggestion') {
      href = '/transactions'
    }
    return { agentName, color: inboxAgentColor(activeItem), label, href }
  })()

  const selectedTypeChip = activeItem ? inboxItemTypeLabel(activeItem, t) : ''
  const resolvedCreated = selectedResolved
    ? formatDateTime(selectedResolved.item.created_at, locale, t)
    : ''
  const activeCreated = activeItem
    ? formatDateTime(activeItem.created_at, locale, t)
    : ''
  const countEntries = Object.entries(inboxQuery.data?.counts ?? {}).filter(
    ([, value]) => typeof value === 'number' && value > 0,
  )
  const countLabel = (key: string) => {
    switch (key) {
      case 'all':
        return t('inbox.counts.all', 'All waiting')
      case 'proposal':
        return t('inbox.counts.proposal', 'Proposals')
      case 'category_suggestion':
        return t('inbox.counts.categorySuggestion', 'Suggested categories')
      case 'reconciliation':
        return t('inbox.counts.reconciliation', 'Matches')
      default:
        return key.replace(/_/g, ' ')
    }
  }

  return (
    <div
      className={cn(
        'flex min-h-dvh flex-col bg-background text-foreground lg:grid lg:h-dvh lg:overflow-hidden',
        activeItem
          ? 'lg:grid-cols-[304px_minmax(0,1fr)_308px]'
          : 'lg:grid-cols-[304px_minmax(0,1fr)]',
      )}
    >
      <InboxRail
        items={items}
        waiting={waiting}
        selectedItemId={activeItem?.id ?? null}
        onSelect={selectItem}
        search={searchText}
        onSearchChange={setSearchText}
        workspaceName={workspaceName}
        className={activeItem ? 'hidden lg:flex' : 'flex'}
      />

      <main className="flex min-w-0 flex-col bg-background lg:h-dvh lg:min-h-0">
        <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur lg:px-5">
          {activeItem && (
            <Link
              to={inboxHref(null)}
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {t('inbox.backToQueue', 'Queue')}
            </Link>
          )}
          <nav
            aria-label={t('inbox.breadcrumb', 'Breadcrumb')}
            className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-muted-foreground"
          >
            <Link
              to={inboxHref(null)}
              className="shrink-0 rounded-sm font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('inbox.breadcrumbRoot', 'Inbox')}
            </Link>
            {activeItem && (
              <>
                <span aria-hidden="true" className="text-muted-foreground/60">/</span>
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {activeItem.title}
                </span>
              </>
            )}
          </nav>
        </header>

        {selectedResolved ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 pt-6 md:px-6 lg:px-7 lg:pt-7 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
              <div className="mx-auto flex w-full max-w-[900px] flex-col gap-[18px]">
                <div>
                  <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
                    {originInfo && (
                      <>
                        <AgentBadge name={originInfo.agentName} color={originInfo.color} />
                        <span>{t('inbox.origin.from', 'From')}</span>
                        {originInfo.href ? (
                          <Link
                            to={originInfo.href}
                            className="truncate font-medium text-muted-foreground hover:text-foreground"
                          >
                            {originInfo.label}
                          </Link>
                        ) : (
                          <span className="truncate font-medium text-muted-foreground">{originInfo.label}</span>
                        )}
                      </>
                    )}
                    {resolvedCreated && (
                      <>
                        {originInfo && (
                          <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                        )}
                        <span>{resolvedCreated}</span>
                      </>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2.5">
                    <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.03em] text-foreground">
                      {selectedResolved.item.title}
                    </h1>
                    <StatusChip
                      tone={resolvedIsPositive ? 'ok' : 'neutral'}
                      icon={resolvedIsPositive ? <CircleCheck /> : <X />}
                    >
                      {resolvedChipLabel(selectedResolved.action)}
                    </StatusChip>
                    {selectedTypeChip && (
                      <StatusChip tone="neutral" dot>
                        {selectedTypeChip}
                      </StatusChip>
                    )}
                  </div>
                  {selectedResolved.item.summary && (
                    <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
                      {selectedResolved.item.summary}
                    </p>
                  )}
                </div>

                <QuietRow
                  icon={resolvedIsPositive ? <CircleCheck /> : <Info />}
                  title={resolvedChipLabel(selectedResolved.action)}
                >
                  {resolvedDetail}
                </QuietRow>

                <JsonDisclosure value={selectedResolved.item.payload} />
              </div>
            </div>
            <div
              role="status"
              className={cn(
                'sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t px-4 py-3 backdrop-blur lg:px-5',
                resolvedIsPositive
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : 'border-border bg-card/95',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-md border',
                  resolvedIsPositive
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    : 'border-border bg-muted text-muted-foreground',
                )}
              >
                {resolvedIsPositive ? <CircleCheck className="size-3.5" /> : <X className="size-3.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium text-foreground">
                  {t('inbox.resolved.nothingToDecide', 'Nothing to decide')}
                </div>
                <div className="text-[11.5px] text-muted-foreground">{resolvedDetail}</div>
              </div>
              {resolvedLink && (
                <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 px-3 text-xs">
                  <Link to={resolvedLink.href}>
                    {resolvedLink.label}
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              )}
            </div>
          </>
        ) : activeItem ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 pt-6 md:px-6 lg:px-7 lg:pt-7 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
              <div className="mx-auto flex w-full max-w-[900px] flex-col gap-[18px]">
                {agentsOff && (
                  <OffNotice>
                    {t(
                      'inbox.off.withRules',
                      'Agent proposals and routines are off on this server. Rules suggestions still wait here.',
                    )}
                  </OffNotice>
                )}

                <div>
                  {originInfo && (
                    <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
                      <AgentBadge name={originInfo.agentName} color={originInfo.color} />
                      <span>{t('inbox.origin.from', 'From')}</span>
                      {originInfo.href ? (
                        <Link
                          to={originInfo.href}
                          className="truncate font-medium text-muted-foreground hover:text-foreground"
                        >
                          {originInfo.label}
                        </Link>
                      ) : (
                        <span className="truncate font-medium text-muted-foreground">{originInfo.label}</span>
                      )}
                      {activeCreated && (
                        <>
                          <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                          <span className="shrink-0">{activeCreated}</span>
                        </>
                      )}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2.5">
                    <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.03em] text-foreground">
                      {activeItem.title}
                    </h1>
                    <StatusChip tone="warn" icon={<Clock />}>
                      {t('inbox.status.waiting', 'Waiting for you')}
                    </StatusChip>
                    <StatusChip tone="neutral" dot>
                      {selectedTypeChip}
                    </StatusChip>
                  </div>
                  {activeItem.summary && (
                    <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
                      {activeItem.summary}
                    </p>
                  )}
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-[12.5px] leading-relaxed text-rose-700 dark:text-rose-300"
                  >
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {activeItem.type === 'proposal' && (
                  <ProposalWorkbench
                    item={activeItem}
                    categories={categoryList}
                    accounts={accountList}
                  />
                )}

                {activeItem.type === 'category_suggestion' && activeCategoryView && (
                  <CategorySuggestionWorkbench
                    item={activeItem}
                    categories={categoryList}
                    groups={groupList}
                    chosenCategoryId={activeCategoryChoice}
                    onChoose={(categoryId) =>
                      setCategoryChoices((current) => ({
                        ...current,
                        [activeItem.id]: categoryId,
                      }))
                    }
                    canEdit={canWrite}
                    siblingCount={categorySiblings.length}
                    onAcceptAll={acceptAllCategories}
                    acceptingAll={batchCategoryMutation.isPending}
                  />
                )}

                {activeItem.type === 'reconciliation' && (
                  <ReconciliationWorkbench item={activeItem} accounts={accountList} />
                )}
              </div>
            </div>

            {activeItem.type === 'proposal' && (
              <DecisionBar
                ariaLabel={t('inbox.decision.proposal', 'Decision for this proposal')}
                title={proposalState?.copy.title ?? proposalPrimaryLabel(activeProposalKind, null, t)}
                subtitle={proposalState?.copy.subtitle ?? activeItem.summary}
                secondaryLabel={t('inbox.action.dismiss', 'Dismiss')}
                primaryLabel={proposalState?.primaryLabel ?? t('inbox.action.applyChange', 'Apply change')}
                primaryIcon={<Check className="size-3.5" aria-hidden="true" />}
                onSecondary={() => proposalMutation.mutate({ item: activeItem, action: 'dismiss' })}
                onPrimary={() => proposalMutation.mutate({ item: activeItem, action: 'apply' })}
                pending={proposalMutation.isPending}
                readOnly={!canWrite}
              />
            )}

            {activeItem.type === 'category_suggestion' && activeCategoryView && (
              <DecisionBar
                ariaLabel={t('inbox.decision.category', 'Decision for this transaction')}
                title={t('inbox.action.acceptCategory', 'Accept category')}
                subtitle={t('inbox.decision.categorySubtitle', {
                  description: activeCategoryView.description,
                  category:
                    categoryList.find((category) => category.id === activeCategoryChoice)?.name ??
                    activeCategoryView.categoryName,
                  defaultValue: '{{description}} → {{category}}',
                })}
                secondaryLabel={t('inbox.action.reject', 'Reject')}
                primaryLabel={t('inbox.action.acceptCategory', 'Accept category')}
                primaryIcon={<Check className="size-3.5" aria-hidden="true" />}
                onSecondary={rejectCategory}
                onPrimary={acceptCategory}
                primaryDisabled={!activeCategoryChoice}
                pending={categoryMutation.isPending}
                readOnly={!canWrite}
              />
            )}

            {activeItem.type === 'reconciliation' && activeReconciliation && (
              <DecisionBar
                ariaLabel={t('inbox.decision.reconciliation', 'Decision for this match')}
                title={t('inbox.action.accept', 'Accept')}
                subtitle={t('inbox.decision.matchSubtitle', {
                  from:
                    activeReconciliation.transaction?.description ??
                    activeReconciliation.expectationLabel ??
                    activeItem.title,
                  to: activeReconciliation.expectationLabel ?? activeItem.title,
                  defaultValue: '{{from}} → {{to}}',
                })}
                secondaryLabel={t('inbox.action.decline', 'Decline')}
                primaryLabel={t('inbox.action.accept', 'Accept')}
                primaryIcon={<Check className="size-3.5" aria-hidden="true" />}
                onSecondary={() =>
                  reconciliationMutation.mutate({ item: activeItem, action: 'decline' })
                }
                onPrimary={() =>
                  reconciliationMutation.mutate({ item: activeItem, action: 'accept' })
                }
                pending={reconciliationMutation.isPending}
                readOnly={!canWrite}
              />
            )}
          </>
        ) : isStaleSelection ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 pt-6 md:px-6 lg:px-7 lg:pt-7">
            <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4">
              <div>
                <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.03em] text-foreground">
                  {t('inbox.stale.title', 'This item is no longer waiting.')}
                </h1>
                <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-muted-foreground">
                  {t('inbox.stale.subtitle', 'It may have been decided already. Pick another item from the queue.')}
                </p>
              </div>
              <Button asChild variant="outline" size="sm" className="h-8 w-fit px-3 text-xs">
                <Link to={inboxHref(null)}>{t('inbox.stale.back', 'Back to Inbox')}</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 pt-6 md:px-6 lg:px-7 lg:pt-7 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
            <div className="mx-auto flex w-full max-w-[900px] flex-col gap-[18px]">
              {agentsOff && (
                <OffNotice>
                  {t('inbox.off.quiet', 'Agent proposals and routines are off on this server.')}
                </OffNotice>
              )}

              <div>
                <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.03em] text-foreground">
                  {t('inbox.empty.title', "You're all caught up.")}
                </h1>
                <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-muted-foreground">
                  {t('inbox.empty.subtitle', 'No proposals are waiting for you.')}
                </p>
              </div>

              <section
                aria-label={t('inbox.empty.today', 'Today')}
                className="overflow-hidden rounded-2xl border border-border bg-card"
              >
                <div className="border-b border-border px-4 py-3">
                  <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
                    {t('inbox.empty.today', 'Today')}
                  </h2>
                </div>
                <div className="divide-y divide-border">
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span
                      aria-hidden="true"
                      className="grid size-5 shrink-0 place-items-center rounded-md bg-primary/10 text-primary [&>svg]:size-3"
                    >
                      <Info />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-foreground">
                        {t('inbox.empty.waitingTitle', 'Waiting')}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                        {t('inbox.empty.waitingLine', {
                          count: waiting,
                          defaultValue: '{{count}} waiting for your decision',
                        })}
                      </div>
                    </div>
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums text-foreground">
                      {waiting}
                    </span>
                  </div>
                  {countEntries.map(([key, value]) => (
                    <div key={key} className="flex items-center gap-3 px-4 py-3">
                      <span
                        aria-hidden="true"
                        className="grid size-5 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground [&>svg]:size-3"
                      >
                        <Clock />
                      </span>
                      <div className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
                        {countLabel(key)}
                      </div>
                      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-foreground">
                        {value}
                      </span>
                    </div>
                  ))}
                  {countEntries.length === 0 && (
                    <div className="px-4 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
                      {t('inbox.empty.nothing', 'Nothing needs a decision right now.')}
                    </div>
                  )}
                </div>
              </section>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] text-muted-foreground">
                <span>{t('inbox.empty.reportsNote', 'Reports stay in your notifications.')}</span>
                <Link
                  to="/routines"
                  className="font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('inbox.empty.openRoutines', 'Open routines')}
                </Link>
                <Link
                  to="/notifications"
                  className="font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('inbox.empty.viewNotifications', 'View notifications')}
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>

      {activeItem && (
        <aside
          aria-label={t('inbox.inspector.label', 'Origin and policy')}
          className="flex min-h-0 flex-col border-t border-border bg-card lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-t-0 lg:border-s [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]"
        >
          <div className="p-2.5 pb-6">
            <InboxInspector
              item={activeItem}
              allItems={items}
              categories={categoryList}
              accounts={accountList}
              onSelectItem={selectItem}
            />
          </div>
        </aside>
      )}
    </div>
  )
}
