import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  Clock,
  FileText,
  History,
  Inbox,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Shield,
  Trash2,
  Zap,
} from 'lucide-react'
import { agents as agentsApi } from '@/lib/api'
import type { Agent, AgentRoutine, InboxList, InboxItem, RoutineRunSummary } from '@/lib/api'
import { describeTrigger, triggerKind } from '@/lib/routine-schedule'
import { formatClock } from '@/components/assistant/format'
import { StatusChip } from '@/components/assistant/status-chip'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/ui/tooltip'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useNowSeconds } from '@/components/assistant/use-now'
import { RoutineFlow } from '@/components/routines/RoutineFlow'
import { buildRoutineFlowModel, DEFAULT_FLOW_NODE } from '@/components/routines/flow-model'
import { useRoutineMutations } from '@/components/routines/use-routine-actions'
import {
  failureReason,
  formatDurationMs,
  isCategorize,
  isWorking,
  policyLines,
  routineDescription,
  routineStatusChip,
  runStatusChip,
  triggerSourceLabel,
  when,
} from '@/components/routines/format'
import {
  Inspector,
  InspectorAgent,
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

const LANE_CHIP: Record<string, string> = {
  when: 'When',
  do: 'Do',
  then: 'Then',
}

function TriggerIconFor({ routine }: { routine: AgentRoutine }) {
  const kind = triggerKind(routine.trigger)
  const Icon = kind === 'event' ? Zap : kind === 'manual' ? Play : Calendar
  return <Icon className="size-3.5" aria-hidden="true" />
}

function nodeIcon(nodeId: string, kind: string) {
  if (nodeId === 'trigger') return <Zap />
  if (kind === 'rules') return <Shield />
  if (kind === 'agent') return <FileText />
  if (nodeId === 'outcome-inbox') return <Inbox />
  return <Check />
}

export function RoutineDetail({
  rail,
  routine,
  agents,
  inbox,
  waitingByRoutine,
  totalWaiting,
  tz,
  canWrite,
  onRunNow,
  onToggle,
  runNowPendingId,
}: {
  rail: ReactNode
  routine: AgentRoutine
  agents: Agent[]
  inbox: InboxList | undefined
  waitingByRoutine: Record<string, number>
  totalWaiting: number
  tz?: string
  canWrite: boolean
  onRunNow: (routine: AgentRoutine) => void
  onToggle: (routine: AgentRoutine) => void
  runNowPendingId?: string | null
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const navigate = useNavigate()
  const { remove } = useRoutineMutations()
  const [selectedNode, setSelectedNode] = useState<string | null>(DEFAULT_FLOW_NODE)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const agent = agents.find((item) => item.id === routine.agent_id) ?? null
  const working = isWorking(routine)
  const runsQuery = useQuery({
    queryKey: ['agent-routines', 'runs', routine.id],
    queryFn: () => agentsApi.routines.runs(routine.id),
    refetchInterval: (q) => {
      const list = q.state.data ?? []
      const anyWorking = list.some((run) => run.status === 'running' || run.status === 'queued')
      return anyWorking || working ? 4000 : false
    },
  })
  const nowSeconds = useNowSeconds(
    working || (runsQuery.data ?? []).some((run) => run.status === 'running'),
  )

  const kind = routine.kind || 'agent'
  const approval = routine.approval || (isCategorize(routine) ? 'repeat_merchants' : 'ask')
  const trigger = routine.trigger ?? ({ kind: 'schedule' } as const)
  const model = buildRoutineFlowModel(
    {
      kind,
      trigger,
      schedule: routine.schedule ?? null,
      approval,
      agent,
      instructions: routine.instructions,
      active: routine.active,
    },
    t,
    lang,
  )
  const selectedNodeData = selectedNode ? model.nodes.find((node) => node.id === selectedNode)?.data : undefined
  const effectiveSelected = selectedNodeData ? selectedNode : null

  const apiRuns = runsQuery.data ?? []
  const runsList = [...apiRuns]
  const lastRun = routine.last_run
  if (lastRun && (lastRun.status === 'running' || lastRun.status === 'queued') && !runsList.some((run) => run.id === lastRun.id)) {
    runsList.unshift(lastRun)
  }
  const runs = runsList
    .slice()
    .sort((a, b) => {
      const aTime = new Date(a.started_at ?? a.finished_at ?? a.created_at ?? 0).getTime()
      const bTime = new Date(b.started_at ?? b.finished_at ?? b.created_at ?? 0).getTime()
      return bTime - aTime
    })
    .slice(0, 6)

  const weekAgo = nowSeconds * 1000 - 7 * 86_400_000
  const weekRuns = [...apiRuns, ...(routine.last_run && !apiRuns.some((r) => r.id === routine.last_run?.id) ? [routine.last_run] : [])].filter(
    (run) => {
      const stamp = run.finished_at ?? run.started_at ?? run.created_at
      return !!stamp && new Date(stamp).getTime() >= weekAgo
    },
  )
  const waitingItems: InboxItem[] = (inbox?.items ?? []).filter((item) => item.routine_id === routine.id)
  const waitingCount = waitingByRoutine[routine.id] ?? waitingItems.length
  const status = routineStatusChip(routine, t)

  const workingElapsed =
    routine.last_run?.status === 'running' && routine.last_run.started_at
      ? formatClock(Math.max(0, (nowSeconds * 1000 - new Date(routine.last_run.started_at).getTime()) / 1000))
      : null

  const ownerLabel = routine.mine ? t('routines.owner.you', 'You') : t('routines.owner.member', 'Workspace member')
  const nextRunLabel = !routine.active
    ? t('routines.nextRunPaused', 'Next run: none while paused')
    : triggerKind(routine.trigger) === 'schedule' && routine.next_run_at
      ? when(routine.next_run_at, lang, tz)
      : triggerKind(routine.trigger) === 'event'
        ? t('routines.afterNextEvent', 'After the next event')
        : t('routines.runsOnDemand', 'Runs on demand')

  const openReport = (run: RoutineRunSummary) => `/routines/${routine.id}/runs/${run.id}`

  return (
    <>
      <RoutinesShell
        rail={rail}
        center={
          <>
      <PaneHead
        crumbs={[
          { label: t('routines.title', 'Routines'), to: '/routines' },
          { label: routine.name },
        ]}
        actions={
          <>
            <StatusChip
              tone={status.tone}
              dot={!status.spinning}
              spinning={status.spinning}
              className="me-1 hidden sm:inline-flex"
              data-testid="routine-detail-status"
            >
              {working && workingElapsed ? `${status.label} · ${workingElapsed}` : status.label}
            </StatusChip>
            {routine.can_manage ? (
              !routine.active ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  onClick={() => onToggle(routine)}
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  {t('routines.resumeRoutine', 'Resume routine')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  disabled={working || runNowPendingId === routine.id}
                  onClick={() => onRunNow(routine)}
                >
                  {working ? (
                    <Clock className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="size-3.5" aria-hidden="true" />
                  )}
                  {working ? t('routines.status.running', 'Working') : t('routines.runNow', 'Run now')}
                </Button>
              )
            ) : null}
            {canWrite && routine.can_manage ? (
              <Button size="sm" variant="outline" className="h-8 gap-1.5 px-2.5 text-xs" asChild>
                <Link to={`/routines/${routine.id}/edit`}>
                  <Pencil className="size-3.5" aria-hidden="true" />
                  {t('routines.edit', 'Edit')}
                </Link>
              </Button>
            ) : null}
            {routine.can_manage ? (
              <DropdownMenu>
                <Hint label={t('routines.moreAria', 'More routine actions')}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground"
                      aria-label={t('routines.moreAria', 'More routine actions')}
                    >
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                </Hint>
                <DropdownMenuContent align="end" sideOffset={6} className="w-48">
                  <DropdownMenuItem
                    onClick={() => onToggle(routine)}
                    className="flex items-center gap-2"
                  >
                    {routine.active ? (
                      <Pause className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Play className="size-3.5" aria-hidden="true" />
                    )}
                    {routine.active ? t('routines.pauseRoutine', 'Pause routine') : t('routines.resumeRoutine', 'Resume routine')}
                  </DropdownMenuItem>
                  {canWrite ? (
                    <DropdownMenuItem asChild className="flex items-center gap-2">
                      <Link to={`/routines/${routine.id}/edit`}>
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t('routines.edit', 'Edit')}
                      </Link>
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem asChild className="flex items-center gap-2">
                    <Link to="/inbox">
                      <Inbox className="size-3.5" aria-hidden="true" />
                      {t('routines.openInbox', 'Open Inbox')}
                    </Link>
                  </DropdownMenuItem>
                  {canWrite ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setConfirmRemove(true)}
                        className="flex items-center gap-2"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        {t('routines.remove', 'Remove')}
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />
      <PaneScroll innerClassName="max-w-[960px]">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[24px] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground">
              {routine.name}
            </h1>
            <p className="mt-1 max-w-[620px] text-[13px] leading-relaxed text-muted-foreground">
              {!routine.active
                ? t('routines.detailPausedSub', 'This routine is paused. It will not run until you switch it on.')
                : routineDescription(routine, t)}
            </p>
          </div>
          <div className="flex shrink-0 items-center pt-1">
            <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md border border-border bg-card px-2 text-[11.5px] font-medium text-foreground">
              <TriggerIconFor routine={routine} />
              {describeTrigger(routine.trigger, routine.schedule, t, lang)}
            </span>
          </div>
        </div>

        <RoutineFlow
          model={model}
          selectedId={effectiveSelected}
          onSelect={setSelectedNode}
          hint={tz ? t('routines.flow.workspaceTime', 'Workspace time, {{tz}}', { tz }) : undefined}
          headerRight={
            <StatusChip tone={status.tone} dot={!status.spinning} spinning={status.spinning}>
              {status.label}
            </StatusChip>
          }
          legendHint={t('routines.flow.detailHint', 'Click a node to see its settings')}
        />

        <section aria-labelledby="routine-recent-runs" id="recent-runs">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <History className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <h2 id="routine-recent-runs" className="text-[13.5px] font-semibold tracking-[-0.01em]">
              {t('routines.recentRuns', 'Recent runs')}
            </h2>
            <span className="text-[12px] text-muted-foreground">
              {apiRuns.length > 0 ? `· ${t('routines.lastCount', 'last {{count}}', { count: Math.min(apiRuns.length, 6) })}` : ''}
            </span>
          </div>
          <div className="divide-y divide-border overflow-hidden rounded-[14px] border border-border bg-card">
            {runs.length === 0 ? (
              <p className="px-3.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
                {t('routines.noRunsYet', 'No runs yet. Press Run now to try this routine.')}
              </p>
            ) : (
              runs.map((run) => {
                const chip = runStatusChip(run, t)
                const runWorking = run.status === 'running' || run.status === 'queued'
                const elapsed =
                  run.status === 'running' && run.started_at
                    ? formatClock(Math.max(0, (nowSeconds * 1000 - new Date(run.started_at).getTime()) / 1000))
                    : null
                const iconTone =
                  run.status === 'failed'
                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : run.status === 'reported'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : run.status === 'running' || run.status === 'queued'
                        ? 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                const RunIcon =
                  run.status === 'failed' ? AlertCircle : run.status === 'reported' ? Check : run.status === 'silent' ? History : Clock
                return (
                  <article
                    key={run.id}
                    data-testid={`routine-run-${run.id}`}
                    className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center"
                  >
                    <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg border', iconTone)}>
                      <RunIcon className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] font-medium leading-snug text-foreground">
                        <span className="truncate">
                          {when(run.started_at ?? run.finished_at ?? run.created_at, lang, tz)}
                        </span>
                        <span className="text-muted-foreground/60" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-normal text-muted-foreground">{triggerSourceLabel(run.trigger, t)}</span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
                        {run.status === 'running' || run.status === 'queued'
                          ? t('routines.runWorking', 'Working on this run')
                          : run.status === 'failed'
                            ? failureReason(run, t)
                            : run.status === 'reported'
                              ? run.report_title || t('routines.status.reported', 'Reported')
                              : run.status === 'silent'
                                ? t('routines.runSilent', 'Nothing new in this run')
                                : run.report_title || ''}
                        {run.duration_ms != null ? ` · ${formatDurationMs(run.duration_ms)}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {run.proposal_count > 0 ? (
                        <Link
                          to="/inbox"
                          aria-label={t('routines.waitingInInboxAria', {
                            count: run.proposal_count,
                            name: routine.name,
                            defaultValue: '{{count}} waiting in Inbox from {{name}}',
                          })}
                          className="inline-flex h-[22px] items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 text-[11px] font-medium text-amber-800 hover:brightness-105 dark:text-amber-300"
                        >
                          <Inbox className="size-3" aria-hidden="true" />
                          {t('routines.waitingTag', { count: run.proposal_count, defaultValue: '{{count}} waiting' })}
                        </Link>
                      ) : null}
                      {chip ? (
                        <StatusChip tone={chip.tone} dot={!chip.spinning} spinning={chip.spinning}>
                          {runWorking && elapsed ? `${chip.label} · ${elapsed}` : chip.label}
                        </StatusChip>
                      ) : null}
                      {!runWorking ? (
                        <Link
                          to={openReport(run)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-primary hover:bg-muted"
                        >
                          {run.status === 'failed'
                            ? t('routines.viewRun', 'View run')
                            : t('routines.viewReport', 'View report')}
                          <ArrowRight className="size-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </article>
                )
              })
            )}
          </div>
        </section>
      </PaneScroll>
          </>
        }
        inspector={
      <Inspector label={t('routines.detailInspectorAria', 'Routine details')} testId="routine-detail-inspector">
        <InspectorCard>
          {selectedNodeData ? (
            <InspectorSection label={t('routines.selectedStep', 'Selected step')}>
              <div className="flex items-start gap-2.5 px-0.5 pb-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-muted text-muted-foreground">
                  {nodeIcon(selectedNodeData.stepKey, selectedNodeData.kind)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold leading-snug text-foreground">{selectedNodeData.title}</div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                    {t(`routines.lane.${selectedNodeData.lane}`, LANE_CHIP[selectedNodeData.lane] ?? '')}
                  </div>
                </div>
              </div>
              {selectedNodeData.kind === 'trigger' ? (
                <>
                  <InspectorKv label={t('routines.triggerLabel', 'Trigger')}>
                    {describeTrigger(routine.trigger, routine.schedule, t, lang)}
                  </InspectorKv>
                  <InspectorKv label={t('routines.nextRun', 'Next run')}>{nextRunLabel}</InspectorKv>
                  {selectedNodeData.subtitle ? (
                    <InspectorNote className="mt-1.5">{selectedNodeData.subtitle}</InspectorNote>
                  ) : null}
                </>
              ) : selectedNodeData.kind === 'rules' ? (
                <>
                  <InspectorNote>
                    {t(
                      'routines.flow.rulesInspector',
                      'Your active rules file what they match before the assistant reads anything. Only unmatched transactions reach the assistant.',
                    )}
                  </InspectorNote>
                  <div className="mt-1.5">
                    <InspectorLink to="/rules" icon={<Shield />}>
                      {t('routines.openRules', 'Rules')}
                    </InspectorLink>
                  </div>
                </>
              ) : selectedNodeData.kind === 'agent' ? (
                <>
                  <InspectorAgent
                    agent={agent}
                    sub={
                      agent?.model
                        ? agent.model
                        : agent?.provider
                          ? agent.provider
                          : t('routines.agentDefaultSub', 'Workspace agent')
                    }
                  />
                  {agent ? (
                    <div className="mt-1">
                      <InspectorLink to={`/agents/${agent.id}`} icon={<FileText />}>
                        {t('routines.openAgent', 'Open agent')}
                      </InspectorLink>
                    </div>
                  ) : null}
                  {selectedNodeData.subtitle ? (
                    <InspectorNote className="mt-1.5">{selectedNodeData.subtitle}</InspectorNote>
                  ) : null}
                </>
              ) : (
                <>
                  <InspectorNote>{selectedNodeData.subtitle}</InspectorNote>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <InspectorLink to="/inbox" icon={<Inbox />} right={waitingCount > 0 ? waitingCount : undefined}>
                      {t('routines.openInbox', 'Open Inbox')}
                    </InspectorLink>
                  </div>
                </>
              )}
            </InspectorSection>
          ) : null}

          <InspectorSection label={t('routines.thisRoutine', 'This routine')}>
            <InspectorAgent
              agent={agent}
              sub={
                agent
                  ? agent.is_default
                    ? t('routines.agentDefault', 'Default agent')
                    : agent.model || agent.provider || undefined
                  : t('routines.unknownAgent', 'Agent')
              }
              tag={agent?.is_default ? <span className="text-[10.5px] font-medium text-primary">{t('routines.defaultTag', 'Default')}</span> : undefined}
            />
            <div className="mt-2">
              <InspectorKv label={t('routines.triggerLabel', 'Trigger')}>
                {describeTrigger(routine.trigger, routine.schedule, t, lang)}
              </InspectorKv>
              <InspectorKv label={t('routines.nextRun', 'Next run')}>{nextRunLabel}</InspectorKv>
              <InspectorKv label={t('routines.lastRun', 'Last run')}>
                {routine.last_run ? (
                  <Link to={openReport(routine.last_run)} className="text-primary hover:underline">
                    {when(routine.last_run.finished_at ?? routine.last_run.started_at ?? routine.last_run.created_at, lang, tz)}
                  </Link>
                ) : (
                  t('routines.neverRanShort', 'Never')
                )}
              </InspectorKv>
              <InspectorKv label={t('routines.ownerLabel', 'Owner')}>{ownerLabel}</InspectorKv>
            </div>
          </InspectorSection>

          <InspectorSection label={t('routines.whatItMayChange', 'What it may change')}>
            {policyLines({ kind: routine.kind, approval: routine.approval }, t).map((line) => (
              <InspectorNote key={line} className="mb-1 last:mb-0">
                {line}
              </InspectorNote>
            ))}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {canWrite && routine.can_manage ? (
                <Link
                  to={`/routines/${routine.id}/edit`}
                  className="text-[12px] font-medium text-primary hover:underline"
                >
                  {t('routines.editPolicy', 'Edit policy')}
                </Link>
              ) : null}
            </div>
          </InspectorSection>

          <InspectorSection
            label={t('routines.waitingInInbox', 'Waiting in Inbox')}
            right={
              waitingCount > 0 ? (
                <span className="inline-flex h-5 items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 text-[10.5px] font-medium tabular-nums text-amber-800 dark:text-amber-300">
                  {waitingCount}
                </span>
              ) : null
            }
          >
            {waitingItems.length > 0 ? (
              <div className="mb-1 space-y-0.5">
                {waitingItems.slice(0, 3).map((item) => (
                  <Link
                    key={item.id}
                    to={`/inbox/${encodeURIComponent(item.id)}`}
                    className="flex items-center gap-2 rounded-lg px-0.5 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  >
                    <Inbox className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{item.title}</span>
                    <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            ) : waitingCount > 0 ? (
              <InspectorNote className="pb-1.5">
                {t('routines.waitingCountNote', '{{count}} item waiting for your decision.', { count: waitingCount })}
              </InspectorNote>
            ) : (
              <InspectorNote className="pb-1.5">
                {isCategorize(routine)
                  ? t('routines.waitingNoneCategorize', 'Nothing waiting. New or unsure merchants will appear here.')
                  : t('routines.waitingNoneAgent', 'Nothing waiting. Proposals from this routine will appear here.')}
              </InspectorNote>
            )}
            {isCategorize(routine) ? (
              <InspectorNote>
                {t(
                  'routines.waitingApplyingNote',
                  'Applying a category remembers the choice for the same merchant next time.',
                )}
              </InspectorNote>
            ) : null}
            <div className="mt-1.5">
              <InspectorLink to="/inbox" icon={<Inbox />} right={totalWaiting > 0 ? totalWaiting : undefined}>
                {t('routines.openInbox', 'Open Inbox')}
              </InspectorLink>
            </div>
          </InspectorSection>

          <InspectorSection label={t('routines.stats.thisWeek', 'This week')}>
            <div className="space-y-1 px-0.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t('routines.stats.runs', 'Runs')}</span>
                <span className="tabular-nums text-muted-foreground">{weekRuns.length}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t('routines.stats.reports', 'Reports')}</span>
                <span className="tabular-nums text-muted-foreground">
                  {weekRuns.filter((run) => run.status === 'reported').length}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t('routines.stats.failed', 'Failed')}</span>
                <span className="tabular-nums text-muted-foreground">
                  {weekRuns.filter((run) => run.status === 'failed').length}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{t('routines.waitingInInbox', 'Waiting in Inbox')}</span>
                <span className="tabular-nums text-muted-foreground">{waitingCount}</span>
              </div>
            </div>
          </InspectorSection>

          <InspectorSection label={t('routines.routineActions', 'Routine')}>
            {canWrite && routine.can_manage ? (
              <InspectorLink to={`/routines/${routine.id}/edit`} icon={<Pencil />}>
                {t('routines.editRoutine', 'Edit routine')}
              </InspectorLink>
            ) : null}
            <InspectorLink to="#recent-runs" icon={<History />}>
              {t('routines.openRunHistory', 'Open run history')}
            </InspectorLink>
            {routine.can_manage ? (
              <InspectorLink
                onClick={() => onToggle(routine)}
                icon={routine.active ? <Pause /> : <Play />}
              >
                {routine.active
                  ? t('routines.pauseRoutine', 'Pause routine')
                  : t('routines.resumeRoutine', 'Resume routine')}
              </InspectorLink>
            ) : null}
          </InspectorSection>
        </InspectorCard>
        <p className="px-1.5 pt-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
          {t(
            'routines.detailFootnote',
            'Runs while nobody is watching. Proposals wait in Inbox; nothing else changes on its own.',
          )}
        </p>
      </Inspector>
        }
      />

      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {t('routines.removeTitle', { name: routine.name, defaultValue: 'Remove {{name}}?' })}
            </DialogTitle>
            <DialogDescription>
              {t('routines.removeHint', 'It stops running. Its past reports go with it.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRemove(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(routine, {
                  onSuccess: () => {
                    setConfirmRemove(false)
                    navigate('/routines')
                  },
                })
              }}
            >
              {t('routines.remove', 'Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
