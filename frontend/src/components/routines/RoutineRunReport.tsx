import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Copy,
  FileText,
  Inbox,
  Loader2,
  MessageSquare,
  Repeat,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { agents as agentsApi, inbox } from '@/lib/api'
import type { Agent, AgentRoutine, InboxItem } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { invalidateFinancialQueries } from '@/lib/invalidate-queries'
import { useWorkspace } from '@/contexts/workspace-context'
import { agentLabel } from '@/lib/agent-label'
import { describeTrigger, triggerKind, triggerKindLabel } from '@/lib/routine-schedule'
import { Markdown } from '@/components/agents/markdown'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip } from '@/components/assistant/status-chip'
import { proposalIdFromItem } from '@/components/inbox/helpers'
import { Button } from '@/components/ui/button'
import {
  failureReason,
  formatDurationMs,
  policySummary,
  runStatusChip,
  when,
} from '@/components/routines/format'
import {
  Inspector,
  InspectorCard,
  InspectorKv,
  InspectorLink,
  InspectorNote,
  InspectorSection,
  PaneHead,
  PaneScroll,
  RoutinesShell,
} from '@/components/routines/shell'
import { cn } from '@/lib/utils'

function proposalIconElement(item: InboxItem) {
  const text = `${item.kind} ${item.title}`.toLowerCase()
  const className = 'size-3.5'
  if (text.includes('budget')) return <SlidersHorizontal className={className} aria-hidden="true" />
  if (text.includes('rule')) return <FileText className={className} aria-hidden="true" />
  if (text.includes('routine')) return <Repeat className={className} aria-hidden="true" />
  return <Sparkles className={className} aria-hidden="true" />
}

function isConflictError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const response = (error as { response?: { status?: number } }).response
  return response?.status === 409 || (error as { status?: number }).status === 409
}

function ProposalQuietRow({
  item,
  testId,
  canWrite,
  decided,
  onDecided,
}: {
  item: InboxItem
  testId?: string
  canWrite: boolean
  decided: boolean
  onDecided: () => void
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const waiting = !decided && item.status !== 'applied' && item.status !== 'dismissed'

  const invalidate = () => {
    for (const key of [
      'inbox',
      'agent-routines',
      'agent-conversations',
      'agent-proposals',
      'agent-pending-proposals',
      'notifications',
    ]) {
      void qc.invalidateQueries({ queryKey: [key] })
    }
    invalidateFinancialQueries(qc)
  }

  const mutation = useMutation({
    mutationFn: (action: 'apply' | 'dismiss') => {
      const proposalId = proposalIdFromItem(item)
      return action === 'apply'
        ? inbox.applyProposal(proposalId)
        : inbox.dismissProposal(proposalId)
    },
    onSuccess: (_, action) => {
      onDecided()
      invalidate()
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
        : extractApiError(
            error,
            t('routines.report.decisionFailed', "Couldn't save your decision. Try again."),
          )
      toast.error(message)
      if (conflict) invalidate()
    },
  })

  const applying = mutation.isPending && mutation.variables === 'apply'
  const dismissing = mutation.isPending && mutation.variables === 'dismiss'

  return (
    <article
      data-testid={testId}
      className="flex flex-col gap-2.5 border-b border-border px-3.5 py-3 last:border-b-0 sm:flex-row sm:items-center"
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-muted text-muted-foreground">
        {proposalIconElement(item)}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[13.5px] font-medium leading-snug text-foreground">{item.title}</h3>
        {item.summary ? (
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">{item.summary}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {waiting ? (
          <StatusChip tone="warn" dot>
            {t('routines.inbox.waiting', 'Waiting in Inbox')}
          </StatusChip>
        ) : (
          <StatusChip tone="ok" dot>
            {t('routines.inbox.decided', 'Decided')}
          </StatusChip>
        )}
        {waiting && canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => mutation.mutate('dismiss')}
              disabled={mutation.isPending}
              aria-busy={dismissing || undefined}
            >
              {dismissing ? (
                <>
                  <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  {t('routines.report.dismissing', 'Dismissing…')}
                </>
              ) : (
                t('routines.report.dismiss', 'Dismiss')
              )}
            </Button>
            <Button
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => mutation.mutate('apply')}
              disabled={mutation.isPending}
              aria-busy={applying || undefined}
            >
              {applying ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Check className="size-3.5" aria-hidden="true" />
              )}
              {applying
                ? t('routines.report.applying', 'Applying…')
                : t('routines.report.apply', 'Apply change')}
            </Button>
          </div>
        ) : (
          <Link
            to={`/inbox/${encodeURIComponent(item.id)}`}
            aria-label={t('routines.report.reviewAria', {
              title: item.title,
              defaultValue: 'Review {{title}} in Inbox',
            })}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('routines.inbox.review', 'Review in Inbox')}
            <ArrowRight className="size-3" aria-hidden="true" />
          </Link>
        )}
      </div>
    </article>
  )
}

export function RoutineRunReport({
  rail,
  routine,
  agents,
  runId,
  totalWaiting,
  tz,
}: {
  rail: ReactNode
  routine: AgentRoutine | null
  agents: Agent[]
  runId: string
  totalWaiting: number
  tz?: string
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const { canWrite } = useWorkspace()
  const [decidedIds, setDecidedIds] = useState<Set<string>>(() => new Set())
  const { data: run, isLoading, isError, refetch } = useQuery({
    queryKey: ['agent-routines', 'run', runId],
    queryFn: () => agentsApi.routines.run(runId),
    refetchInterval: (q) =>
      q.state.data && (q.state.data.status === 'running' || q.state.data.status === 'queued') ? 4000 : false,
  })
  const agent = routine ? agents.find((item) => item.id === routine.agent_id) ?? null : null
  const agentName = agent ? agentLabel(agent, t) : t('routines.unknownAgent', 'Agent')
  const chip = run ? runStatusChip(run, t) : null
  const triggerText = routine
    ? describeTrigger(routine.trigger, routine.schedule, t, lang)
    : t('routines.trigger.schedule', 'Schedule')
  const triggerKindText = routine ? triggerKindLabel(routine.trigger, t) : t('routines.trigger.kindSchedule', 'Schedule')
  const duration = run ? formatDurationMs(run.duration_ms) : ''
  const startedAt = run ? when(run.started_at ?? run.created_at, lang, tz) : ''
  const proposals = run?.proposals ?? []
  const reportTitle = run?.report_title || routine?.name || t('routines.report.titleFallback', 'Run report')
  const runDateLabel = run ? when(run.started_at ?? run.finished_at ?? run.created_at, lang, tz) : ''
  const removeProposal = (run?.proposals?.length ?? 0) > 0
  const waitingProposalCount = proposals.filter((item) =>
    !decidedIds.has(item.id) && item.status !== 'applied' && item.status !== 'dismissed',
  ).length

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast.success(t('routines.report.linkCopied', 'Link copied'))
    } catch {
      toast.error(t('routines.report.copyFailed', "Couldn't copy the link"))
    }
  }

  if (isLoading) {
    return (
      <RoutinesShell
        rail={rail}
        center={
          <>
            <PaneHead
              crumbs={[
                { label: t('routines.title', 'Routines'), to: '/routines' },
                { label: routine?.name ?? t('routines.report.titleFallback', 'Run report') },
                { label: t('routines.report.runCrumb', 'Run') },
              ]}
            />
            <PaneScroll>
              <p className="text-[13px] text-muted-foreground">{t('common.loading', 'Loading…')}</p>
            </PaneScroll>
          </>
        }
        inspector={<Inspector label={t('routines.report.inspectorAria', 'Run details')} />}
      />
    )
  }

  if (isError || !run) {
    return (
      <RoutinesShell
        rail={rail}
        center={
          <>
            <PaneHead
              crumbs={[
                { label: t('routines.title', 'Routines'), to: '/routines' },
                { label: routine?.name ?? t('routines.report.titleFallback', 'Run report') },
                { label: t('routines.report.runCrumb', 'Run') },
              ]}
            />
            <PaneScroll>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-[12.5px] text-muted-foreground">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {t('routines.report.missing', "This report can't be read anymore.")}
                </span>
                <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => refetch()}>
                  {t('routines.retry', 'Try again')}
                </Button>
              </div>
            </PaneScroll>
          </>
        }
        inspector={<Inspector label={t('routines.report.inspectorAria', 'Run details')} />}
      />
    )
  }

  return (
    <RoutinesShell
      rail={rail}
      center={
        <>
      <PaneHead
        crumbs={[
          { label: t('routines.title', 'Routines'), to: '/routines' },
          { label: routine?.name ?? t('routines.report.titleFallback', 'Run report'), to: routine ? `/routines/${routine.id}` : undefined },
          { label: t('routines.report.runOn', 'Run · {{date}}', { date: runDateLabel || startedAt }) },
        ]}
        actions={
          <>
            {routine ? (
              <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs" asChild>
                <Link to={`/routines/${routine.id}`}>{t('routines.report.openRoutine', 'Open routine')}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      <PaneScroll innerClassName="max-w-[812px]">
        <article aria-labelledby="report-title" className="flex min-w-0 flex-col gap-5">
          <header className="flex min-w-0 flex-col gap-2">
            <div className="flex min-h-[26px] flex-wrap items-center gap-2">
              <AgentMark agent={agent} size="sm" />
              <span className="text-[13px] font-medium text-foreground">{agentName}</span>
              {chip ? (
                <StatusChip tone={chip.tone} dot={!chip.spinning} spinning={chip.spinning}>
                  {chip.label}
                </StatusChip>
              ) : null}
              <span className="text-[12px] tabular-nums text-muted-foreground">
                {[startedAt, duration].filter(Boolean).join(' · ')}
              </span>
            </div>
            <h1
              id="report-title"
              className="max-w-[720px] text-[26px] font-semibold leading-[1.2] tracking-[-0.032em] text-foreground"
            >
              {reportTitle}
            </h1>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              {routine
                ? [
                    routine.name,
                    triggerText,
                    routine.mine
                      ? t('routines.report.sentToYou', 'Report sent to you')
                      : t('routines.report.sentToOwner', 'Report sent to the routine owner'),
                  ].join(' · ')
                : t('routines.report.reported', 'Reported')}
            </p>
          </header>

          {run.report ? (
            <section aria-label={t('routines.report.summaryAria', 'Report summary')}>
              <Markdown className="max-w-[740px] text-[14px] leading-[1.65] text-foreground">{run.report}</Markdown>
            </section>
          ) : (
            <p className="flex max-w-[740px] items-start gap-2 rounded-xl border border-dashed border-border px-3.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
              {run.status === 'running' || run.status === 'queued' ? (
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              ) : run.status === 'failed' ? (
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              ) : (
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {run.status === 'running' || run.status === 'queued'
                  ? t('routines.report.workingNote', 'This run is still working. The report will appear here when it ends.')
                  : run.status === 'failed'
                    ? failureReason(run, t)
                    : run.status === 'silent'
                      ? t('routines.report.silentNote', 'Nothing new came up in this run.')
                      : t('routines.report.noReport', 'This run left no report.')}
              </span>
            </p>
          )}

          <section aria-labelledby="report-proposals-title" className="flex min-w-0 flex-col">
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              <h2 id="report-proposals-title" className="text-[13.5px] font-semibold tracking-[-0.01em]">
                {removeProposal
                  ? t('routines.report.proposalsCount', {
                      count: proposals.length,
                      defaultValue: '{{count}} proposals from this run',
                    })
                  : t('routines.report.proposalsTitle', 'Proposals from this run')}
              </h2>
              {removeProposal ? (
                <span className="ms-auto text-[12px] text-muted-foreground">
                  {waitingProposalCount > 0
                    ? t('routines.inbox.waiting', 'Waiting in Inbox')
                    : t('routines.inbox.decided', 'Decided')}
                </span>
              ) : null}
            </div>
            {removeProposal ? (
              <>
                <div className="overflow-hidden rounded-[14px] border border-border bg-card">
                  {proposals.map((item) => (
                    <ProposalQuietRow
                      key={item.id}
                      item={item}
                      testId={`report-proposal-${item.id}`}
                      canWrite={canWrite}
                      decided={decidedIds.has(item.id)}
                      onDecided={() => setDecidedIds((previous) => new Set(previous).add(item.id))}
                    />
                  ))}
                </div>
                <p className="mt-2.5 flex items-center gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
                  <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {t(
                      'routines.report.nothingChanged',
                      'Nothing changed by itself. Proposals wait in Inbox until you decide.',
                    )}
                  </span>
                </p>
              </>
            ) : (
              <p className="flex items-center gap-2.5 rounded-xl border border-dashed border-border px-3.5 py-2.5 text-[12.5px] leading-relaxed text-muted-foreground">
                <Shield className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('routines.report.noProposals', 'No proposals from this run · nothing needed a decision.')}
                </span>
              </p>
            )}
          </section>

          <footer className="mt-1 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">
                {t('routines.report.askAboutRun', 'Ask about this run')}
              </div>
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                {t('routines.report.retention', 'Runs are kept for 30 days')}
              </div>
            </div>
            <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => void copyLink()}>
              <Copy className="size-3.5" aria-hidden="true" />
              {t('routines.report.copyLink', 'Copy link')}
            </Button>
          </footer>
        </article>
      </PaneScroll>
        </>
      }
      inspector={
      <Inspector label={t('routines.report.inspectorAria', 'Run details')} testId="run-report-inspector">
        <InspectorCard>
          <InspectorSection label={t('routines.report.thisRun', 'This run')}>
            <InspectorKv label={t('routines.report.fields.routine', 'Routine')}>
              {routine ? (
                <Link to={`/routines/${routine.id}`} className="text-primary hover:underline">
                  {routine.name}
                </Link>
              ) : (
                t('routines.unknownRoutine', 'Routine')
              )}
            </InspectorKv>
            <InspectorKv label={t('routines.report.fields.agent', 'Agent')}>
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <AgentMark agent={agent} size="xs" />
                <span className="truncate">{agentName}</span>
              </span>
            </InspectorKv>
            <InspectorKv label={t('routines.report.fields.trigger', 'Trigger')}>
              {triggerKindText} · {triggerText}
            </InspectorKv>
            <InspectorKv label={t('routines.report.fields.started', 'Started')}>{startedAt || t('routines.notRecorded', 'Not recorded')}</InspectorKv>
            {duration ? (
              <InspectorKv label={t('routines.report.fields.duration', 'Duration')}>{duration}</InspectorKv>
            ) : null}
            {agent?.model ? (
              <InspectorKv label={t('routines.report.fields.model', 'Model')}>
                <span className="font-mono text-[11.5px]">{agent.model}</span>
              </InspectorKv>
            ) : null}
          </InspectorSection>

          <InspectorSection label={t('routines.report.proposalsFromRun', 'Proposals from this run')}>
            {removeProposal ? (
              <div className="space-y-2 pb-1">
                {proposals.map((item) => {
                  const waiting = !decidedIds.has(item.id) && item.status !== 'applied' && item.status !== 'dismissed'
                  return (
                    <Link
                      key={item.id}
                      to={`/inbox/${encodeURIComponent(item.id)}`}
                      className="block rounded-lg px-0.5 py-0.5 transition-colors hover:bg-muted/50"
                    >
                      <div className="text-[12.5px] font-medium leading-snug text-foreground">{item.title}</div>
                      {waiting ? (
                        <div className="mt-0.5 inline-flex items-center gap-1.5 text-[11.5px] text-amber-800 dark:text-amber-300">
                          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                          {t('routines.inbox.waiting', 'Waiting in Inbox')}
                        </div>
                      ) : (
                        <div className="mt-0.5 inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                          {t('routines.inbox.decided', 'Decided')}
                        </div>
                      )}
                    </Link>
                  )
                })}
              </div>
            ) : (
              <InspectorNote className="pb-1.5">
                {t('routines.report.noneProposals', 'None · nothing needed a decision')}
              </InspectorNote>
            )}
            <InspectorLink to="/inbox" icon={<Inbox />} right={totalWaiting > 0 ? totalWaiting : undefined}>
              {totalWaiting > 0
                ? t('routines.report.openInboxWaiting', 'Open Inbox · {{count}} waiting', { count: totalWaiting })
                : t('routines.openInbox', 'Open Inbox')}
            </InspectorLink>
          </InspectorSection>

          <InspectorSection label={t('routines.report.fields.routine', 'Routine')}>
            {routine ? (
              <InspectorLink to={`/routines/${routine.id}`} icon={<Repeat />}>
                {t('routines.report.openRoutine', 'Open routine')}
              </InspectorLink>
            ) : null}
            <InspectorKv label={t('routines.report.fields.trigger', 'Trigger')}>
              {triggerKindText} · {triggerText}
            </InspectorKv>
            <InspectorKv label={t('routines.nextRun', 'Next run')}>
              {!routine
                ? t('routines.notScheduled', 'Not scheduled')
                : !routine.active
                  ? t('routines.status.paused', 'Paused')
                  : triggerKind(routine.trigger) === 'schedule' && routine.next_run_at
                    ? when(routine.next_run_at, lang, tz)
                    : triggerKind(routine.trigger) === 'event'
                      ? t('routines.afterNextEvent', 'After the next event')
                      : t('routines.runsOnDemand', 'Runs on demand')}
            </InspectorKv>
            {routine ? (
              <div
                className={cn(
                  'mt-2 flex items-start gap-2 rounded-[10px] border border-border bg-background px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground',
                )}
              >
                <Shield className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{policySummary(routine, t)}</span>
              </div>
            ) : null}
            {run.conversation_id ? (
              <div className="mt-2">
                <Button variant="outline" size="sm" className="h-8 w-full gap-1.5 px-2.5 text-xs" asChild>
                  <Link to={`/assistant?thread=${encodeURIComponent(run.conversation_id)}`}>
                    <MessageSquare className="size-3.5" aria-hidden="true" />
                    {t('routines.askAboutThis', 'Ask about this')}
                  </Link>
                </Button>
              </div>
            ) : null}
          </InspectorSection>
        </InspectorCard>
      </Inspector>
      }
    />
  )
}
