import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Gauge,
  Inbox,
  Pencil,
  Play,
  Plus,
  Repeat,
  Sparkles,
  Zap,
} from 'lucide-react'
import type { Agent, AgentRoutine, InboxList } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { describeTrigger, eventLabel, triggerEvent, triggerKind } from '@/lib/routine-schedule'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip } from '@/components/assistant/status-chip'
import { useNowSeconds } from '@/components/assistant/use-now'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Hint } from '@/components/ui/tooltip'
import { Tag } from '@/components/agents/management/primitives'
import { cn } from '@/lib/utils'
import { ROUTINE_TEMPLATES, type RoutineTemplate, type TemplateIconKey } from '@/components/routines/templates'
import {
  failureReason,
  isCategorize,
  relativeUpcoming,
  routineDescription,
  runStatusChip,
  when,
  whenDate,
  whenTime,
} from '@/components/routines/format'
import {
  Inspector,
  InspectorCard,
  InspectorLink,
  InspectorNote,
  InspectorPolicy,
  InspectorSection,
  PaneHead,
  PaneScroll,
  RoutinesShell,
} from '@/components/routines/shell'

const TEMPLATE_ICONS: Record<TemplateIconKey, typeof Zap> = {
  zap: Zap,
  calendar: Calendar,
  repeat: Repeat,
  gauge: Gauge,
  plus: Plus,
}

function templateCopy(tpl: RoutineTemplate, t: ReturnType<typeof useTranslation>['t'], short = false) {
  return {
    name: t(tpl.nameKey, tpl.name),
    sub: short ? t(tpl.shortSubKey, tpl.shortSub) : t(tpl.subKey, tpl.sub),
  }
}

export function TemplateLink({
  tpl,
  agentId,
  compact = false,
}: {
  tpl: RoutineTemplate
  agentId?: string | null
  compact?: boolean
}) {
  const { t } = useTranslation()
  const copy = templateCopy(tpl, t, compact)
  const Icon = TEMPLATE_ICONS[tpl.icon]
  const href = `/routines/new?template=${tpl.key}${agentId ? `&agent=${encodeURIComponent(agentId)}` : ''}`
  return (
    <Link
      to={href}
      className={cn(
        'flex min-w-0 items-center gap-2.5 px-3.5 py-2.5 text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        tpl.key === 'categorize' ? 'rounded-[14px]' : '',
      )}
    >
      <span
        className={cn(
          'grid size-7 shrink-0 place-items-center rounded-lg border',
          tpl.key === 'categorize'
            ? 'border-transparent bg-accent text-primary'
            : 'border-border bg-muted text-muted-foreground',
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-snug">{copy.name}</span>
        <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-muted-foreground">{copy.sub}</span>
      </span>
      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  )
}

function AgentInline({ agent, t }: { agent: Agent | undefined; t: ReturnType<typeof useTranslation>['t'] }) {
  if (!agent) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <span className="grid size-[18px] shrink-0 place-items-center rounded-[5px] bg-muted text-muted-foreground">
          <Sparkles className="size-3" aria-hidden="true" />
        </span>
        <span className="truncate">{t('routines.unknownAgent', 'Agent')}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
      <AgentMark agent={agent} size="xs" />
      <span className="truncate font-medium">{agentLabel(agent, t)}</span>
    </span>
  )
}

function TriggerIcon({ routine }: { routine: AgentRoutine }) {
  const kind = triggerKind(routine.trigger)
  const Icon = kind === 'event' ? Zap : kind === 'manual' ? Play : Calendar
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
}

function WaitingBadge({ count, routineName }: { count: number; routineName: string }) {
  const { t } = useTranslation()
  if (count <= 0) {
    return <span className="text-[11.5px] text-muted-foreground">{t('routines.nothingWaiting', 'Nothing waiting')}</span>
  }
  return (
    <Link
      to="/inbox"
      aria-label={t('routines.waitingInInboxAria', {
        count,
        name: routineName,
        defaultValue: '{{count}} waiting in Inbox from {{name}}',
      })}
      className="inline-flex h-[22px] items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 text-[11.5px] font-medium text-amber-800 transition-colors hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-300"
    >
      <Inbox className="size-3" aria-hidden="true" />
      {t('routines.waitingCount', { count, defaultValue: '{{count}} waiting' })}
    </Link>
  )
}

function Stat({
  dot,
  label,
  value,
  note,
  noteTone,
  valueTo,
}: {
  dot: 'ok' | 'run' | 'warn' | 'neutral'
  label: string
  value: number | string
  note?: string
  noteTone?: 'warn' | 'ok' | 'danger'
  valueTo?: string
}) {
  const dotClass =
    dot === 'ok'
      ? 'bg-emerald-500'
      : dot === 'run'
        ? 'bg-sky-500'
        : dot === 'warn'
          ? 'bg-amber-500'
          : 'bg-muted-foreground/70'
  const valueNode = valueTo ? (
    <Link to={valueTo} className="transition-colors hover:text-primary">
      {value}
    </Link>
  ) : (
    value
  )
  return (
    <div className="min-w-0 border-s border-border px-3.5 first:border-s-0 first:ps-0">
      <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <span className={cn('size-1.5 shrink-0 rounded-full', dotClass)} aria-hidden="true" />
        {label}
      </div>
      <div className="mt-0.5 text-[20px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-foreground">
        {valueNode}
      </div>
      {note ? (
        <div
          className={cn(
            'mt-0.5 truncate text-[11.5px]',
            noteTone === 'warn'
              ? 'text-amber-700 dark:text-amber-300'
              : noteTone === 'ok'
                ? 'text-emerald-700 dark:text-emerald-300'
                : noteTone === 'danger'
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-muted-foreground',
          )}
        >
          {note}
        </div>
      ) : null}
    </div>
  )
}

export interface RoutineOverviewProps {
  rail: ReactNode
  workspaceName: string
  routines: AgentRoutine[]
  allRoutines: AgentRoutine[]
  agents: Agent[]
  inbox: InboxList | undefined
  waitingByRoutine: Record<string, number>
  totalWaiting: number
  agentFilterId?: string | null
  agentFilterName?: string | null
  tz?: string
  canWrite: boolean
  onRunNow: (routine: AgentRoutine) => void
  onToggle: (routine: AgentRoutine) => void
  runNowPendingId?: string | null
  togglePendingId?: string | null
}

export function RoutineOverview({
  rail,
  workspaceName,
  routines,
  allRoutines,
  agents,
  inbox,
  waitingByRoutine,
  totalWaiting,
  agentFilterId,
  agentFilterName,
  tz,
  canWrite,
  onRunNow,
  onToggle,
  runNowPendingId,
  togglePendingId,
}: RoutineOverviewProps) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const nowMs = useNowSeconds(false)
  const agentsById = new Map(agents.map((agent) => [agent.id, agent]))
  const activeRoutines = routines.filter((routine) => routine.active)
  const pausedRoutines = routines.filter((routine) => !routine.active)
  const attentionRoutines = routines.filter(
    (routine) => !routine.active || routine.last_run?.status === 'failed',
  )
  const scheduledUpcoming = activeRoutines
    .filter((routine) => triggerKind(routine.trigger) === 'schedule' && routine.next_run_at)
    .sort((a, b) => new Date(a.next_run_at!).getTime() - new Date(b.next_run_at!).getTime())
    .slice(0, 3)

  const weekAgo = nowMs - 7 * 86_400_000
  const weekRuns = allRoutines
    .map((routine) => routine.last_run)
    .filter((run): run is NonNullable<AgentRoutine['last_run']> => {
      if (!run) return false
      const stamp = run.finished_at ?? run.created_at
      return !!stamp && new Date(stamp).getTime() >= weekAgo
    })
  const reportedThisWeek = weekRuns.filter((run) => run.status === 'reported').length
  const silentThisWeek = weekRuns.filter((run) => run.status === 'silent').length
  const failedThisWeek = weekRuns.filter((run) => run.status === 'failed').length
  const pausedFailed = pausedRoutines.find((routine) => routine.last_run?.status === 'failed')
  const inboxItems = inbox?.items ?? []
  const threadWaiting = inboxItems.filter((item) => item.source_kind === 'thread').length
  const rulesWaiting = inboxItems.filter(
    (item) => item.source_kind === 'rules' || item.source_kind === 'reconciliation',
  ).length
  const routineWaitingRows = routines
    .map((routine) => ({ routine, count: waitingByRoutine[routine.id] ?? 0 }))
    .filter((row) => row.count > 0)
  const empty = routines.length === 0
  const categorizeRoutine = allRoutines.find((routine) => isCategorize(routine))

  const newHref = `/routines/new${agentFilterId ? `?agent=${encodeURIComponent(agentFilterId)}` : ''}`
  const defaultAgent = agents.find((agent) => agent.is_default) ?? agents[0]
  const assistantHref = defaultAgent
    ? `/assistant/new?agent=${encodeURIComponent(defaultAgent.id)}`
    : '/assistant/new'

  const headerActions = canWrite ? (
    <>
      {!empty ? (
        <Button variant="ghost" size="sm" className="h-8 px-3 text-xs" asChild>
          <a href="#templates">{t('routines.overviewTemplates', 'Templates')}</a>
        </Button>
      ) : null}
      <Button size="sm" className="h-8 gap-1.5 px-3 text-xs" asChild>
        <Link to={newHref}>
          <Plus className="size-3.5" aria-hidden="true" />
          {t('routines.new', 'New routine')}
        </Link>
      </Button>
    </>
  ) : undefined

  return (
    <RoutinesShell
      rail={rail}
      center={
        <>
      <PaneHead
        crumbs={[
          { label: workspaceName || t('routines.workspaceFallback', 'Workspace') },
          { label: t('routines.title', 'Routines') },
        ]}
        actions={
          <Link
            to={assistantHref}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('routines.askAssistant', 'Ask assistant')}</span>
          </Link>
        }
      />
      <PaneScroll>
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground">
              {t('routines.title', 'Routines')}
            </h1>
            <p className="mt-1 max-w-[540px] text-[13px] leading-relaxed text-muted-foreground">
              {empty
                ? agentFilterName
                  ? t(
                      'routines.emptySubtitleAgent',
                      'No routines for {{name}} yet. Start from a template or describe one to the assistant.',
                      { name: agentFilterName },
                    )
                  : t(
                      'routines.emptySubtitle',
                      'No routines yet. Start from a template or describe one to the assistant.',
                    )
                : t(
                    'routines.subtitle',
                    'Work that runs on its own, on a schedule or when something happens in your workspace.',
                  )}
            </p>
            {agentFilterName ? (
              <p className="mt-2 text-[12px] text-muted-foreground">
                {t('routines.filteredByAgent', 'Showing routines for {{name}}.', { name: agentFilterName })}{' '}
                <Link to="/routines" className="font-medium text-primary hover:underline">
                  {t('routines.showAll', 'Show all')}
                </Link>
              </p>
            ) : null}
          </div>
          {headerActions ? <div className="flex shrink-0 flex-wrap items-center gap-2 pt-0.5">{headerActions}</div> : null}
        </div>

        {empty ? (
          <>
            <section aria-labelledby="routines-templates-empty" id="templates">
              <div className="mb-2.5 flex flex-wrap items-center gap-2">
                <h2 id="routines-templates-empty" className="text-[13.5px] font-semibold tracking-[-0.01em]">
                  {t('routines.startFromTemplate', 'Start from a template')}
                </h2>
                <span className="text-[12px] text-muted-foreground">
                  {t('routines.startFromTemplateSubEmpty', 'Pick one to open a draft with the trigger and steps filled in')}
                </span>
                <Link
                  to={assistantHref}
                  className="ms-auto inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  {t('routines.describeToAssistant', 'Describe it to the assistant')}
                </Link>
              </div>
              <div className="divide-y divide-border overflow-hidden rounded-[14px] border border-border bg-card">
                {ROUTINE_TEMPLATES.map((tpl) => (
                  <TemplateLink
                    key={tpl.key}
                    tpl={tpl}
                    agentId={agentFilterId}
                  />
                ))}
              </div>
            </section>
          </>
        ) : (
          <>
            <div
              className="grid grid-cols-2 gap-y-3 border-y border-border py-2.5 sm:grid-cols-4"
              role="group"
              aria-label={t('routines.summaryAria', 'Routines summary')}
            >
              <Stat
                dot="ok"
                label={t('routines.stats.active', 'Active')}
                value={activeRoutines.length}
                note={t('routines.stats.ofRoutines', 'Of {{count}} routines', { count: routines.length })}
              />
              <Stat
                dot="run"
                label={t('routines.stats.runsThisWeek', 'Runs this week')}
                value={weekRuns.length}
                note={
                  weekRuns.length > 0
                    ? t('routines.stats.reportsSilent', '{{reports}} reports, {{silent}} silent', {
                        reports: reportedThisWeek,
                        silent: silentThisWeek,
                      })
                    : t('routines.stats.noRunsYet', 'No runs yet')
                }
              />
              <Stat
                dot="warn"
                label={t('routines.stats.waiting', 'Waiting in Inbox')}
                value={totalWaiting}
                note={
                  totalWaiting > 0
                    ? t('routines.stats.needsDecision', 'Needs your decision')
                    : t('routines.stats.nothingWaiting', 'Nothing waiting')
                }
                noteTone={totalWaiting > 0 ? 'warn' : undefined}
                valueTo={totalWaiting > 0 ? '/inbox' : undefined}
              />
              <Stat
                dot="neutral"
                label={t('routines.stats.paused', 'Paused')}
                value={pausedRoutines.length}
                note={
                  pausedRoutines.length === 0
                    ? t('routines.stats.nonePaused', 'None paused')
                    : pausedFailed
                      ? t('routines.failedOn', {
                          when: whenDate(pausedFailed.last_run?.finished_at ?? pausedFailed.last_run?.created_at, lang),
                          defaultValue: 'Failed {{when}}',
                        })
                      : t('routines.stats.pausedCount', 'Not running')
                }
                noteTone={pausedRoutines.length > 0 ? 'warn' : undefined}
                valueTo={pausedRoutines.length > 0 ? '#attention' : undefined}
              />
            </div>

            <section aria-labelledby="routines-coming-up">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 id="routines-coming-up" className="text-[13.5px] font-semibold tracking-[-0.01em]">
                  {t('routines.comingUp', 'Coming up')}
                </h2>
                <span className="text-[12px] text-muted-foreground">
                  {t('routines.comingUpSub', 'Next scheduled runs, in workspace time')}
                </span>
              </div>
              <div className="overflow-hidden rounded-[14px] border border-border bg-card">
                {scheduledUpcoming.length === 0 ? (
                  <p className="px-3.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
                    {t('routines.comingUpEmpty', 'No scheduled runs coming up. Event and manual routines run when something happens or you press Run now.')}
                  </p>
                ) : (
                  scheduledUpcoming.map((routine) => {
                    const agent = agentsById.get(routine.agent_id)
                    return (
                      <Link
                        key={routine.id}
                        to={`/routines/${routine.id}`}
                        className="flex items-center gap-3 border-b border-border px-3.5 py-2 text-foreground transition-colors last:border-b-0 hover:bg-muted/50"
                      >
                        <span className="grid w-[92px] shrink-0 grid-cols-[1fr_auto] gap-1 text-[12.5px] leading-snug">
                          <span className="whitespace-nowrap font-medium">
                            {whenDate(routine.next_run_at, lang, tz)}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {whenTime(routine.next_run_at, lang, tz)}
                          </span>
                        </span>
                        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap">
                          <span className="truncate text-[13px] font-medium">{routine.name}</span>
                          <span aria-hidden="true" className="text-muted-foreground/60">
                            ·
                          </span>
                          <span className="truncate text-[12px] text-muted-foreground">
                            {agent ? agentLabel(agent, t) : t('routines.unknownAgent', 'Agent')},{' '}
                            {describeTrigger(routine.trigger, routine.schedule, t, lang)}
                          </span>
                        </span>
                        <span className="hidden shrink-0 text-[11.5px] tabular-nums text-muted-foreground sm:inline">
                          {relativeUpcoming(routine.next_run_at, t)}
                        </span>
                        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </Link>
                    )
                  })
                )}
              </div>
            </section>

            {activeRoutines.length > 0 ? (
              <section aria-labelledby="routines-active">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h2 id="routines-active" className="text-[13.5px] font-semibold tracking-[-0.01em]">
                    {t('routines.activeRoutines', 'Active routines')}
                  </h2>
                  <span className="text-[12px] text-muted-foreground">
                    {t('routines.activeRoutinesSub', 'Trigger, last result and anything waiting')}
                  </span>
                </div>
                <div className="divide-y divide-border overflow-hidden rounded-[14px] border border-border bg-card">
                  {activeRoutines.map((routine) => {
                    const agent = agentsById.get(routine.agent_id)
                    const waiting = waitingByRoutine[routine.id] ?? 0
                    const status =
                      routine.last_run?.status === 'running' || routine.last_run?.status === 'queued'
                        ? { tone: 'run' as const, label: t('routines.status.working', 'Working'), spinning: true }
                        : { tone: 'ok' as const, label: t('routines.status.active', 'Active') }
                    const run = routine.last_run
                    const runChip = runStatusChip(run, t)
                    const working = run?.status === 'running' || run?.status === 'queued'
                    return (
                      <article
                        key={routine.id}
                        data-testid={`overview-routine-${routine.id}`}
                        className="flex flex-col gap-3 px-3.5 py-3 transition-colors hover:bg-muted/25 sm:flex-row sm:items-start"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <Link
                              to={`/routines/${routine.id}`}
                              className="min-w-0 max-w-full truncate text-[14px] font-semibold leading-snug tracking-[-0.01em] text-foreground hover:text-primary"
                            >
                              {routine.name}
                            </Link>
                            <StatusChip tone={status.tone} dot={!status.spinning} spinning={status.spinning}>
                              {status.label}
                            </StatusChip>
                          </div>
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-snug text-muted-foreground">
                            <AgentInline agent={agent} t={t} />
                            <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/60" />
                            <span className="inline-flex min-w-0 items-center gap-1">
                              <TriggerIcon routine={routine} />
                              <span className="truncate">
                                {describeTrigger(routine.trigger, routine.schedule, t, lang)}
                              </span>
                            </span>
                            <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/60" />
                            <span className="truncate">
                              {routine.active && routine.next_run_at && triggerKind(routine.trigger) === 'schedule'
                                ? t('routines.nextRunAt', {
                                    when: when(routine.next_run_at, lang, tz),
                                    defaultValue: 'Next {{when}}',
                                  })
                                : triggerKind(routine.trigger) === 'event'
                                  ? eventLabel(triggerEvent(routine.trigger), t)
                                  : t('routines.runsOnDemand', 'Runs on demand')}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 max-w-[620px] text-[12.5px] leading-relaxed text-muted-foreground">
                            {routineDescription(routine, t)}
                          </p>
                          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
                            {run && runChip ? (
                              <>
                                <StatusChip tone={runChip.tone} dot={!runChip.spinning} spinning={runChip.spinning}>
                                  {runChip.label}
                                </StatusChip>
                                <span className="truncate">
                                  {when(run.finished_at ?? run.started_at ?? run.created_at, lang, tz)}
                                </span>
                                {run.status === 'failed' ? (
                                  <span className="text-rose-700 dark:text-rose-300">{failureReason(run, t)}</span>
                                ) : run.status === 'reported' || run.status === 'silent' ? (
                                  <Link
                                    to={`/routines/${routine.id}/runs/${run.id}`}
                                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                                  >
                                    {run.report_title || t('routines.viewReport', 'View report')}
                                    <ArrowRight className="size-3" aria-hidden="true" />
                                  </Link>
                                ) : null}
                              </>
                            ) : (
                              <span>{t('routines.neverRan', "Hasn't run yet")}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                          <div className="flex min-h-[22px] items-center">
                            <WaitingBadge count={waiting} routineName={routine.name} />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 gap-1.5 px-2.5 text-xs"
                              disabled={!routine.can_manage || working || runNowPendingId === routine.id}
                              aria-label={t('routines.runNowAria', {
                                name: routine.name,
                                defaultValue: 'Run now {{name}}',
                              })}
                              onClick={() => onRunNow(routine)}
                            >
                              <Play className="size-3.5" aria-hidden="true" />
                              {working
                                ? t('routines.working', 'Working')
                                : t('routines.runNow', 'Run now')}
                            </Button>
                            {routine.can_manage ? (
                              <Switch
                                size="sm"
                                tone="success"
                                checked={routine.active}
                                onCheckedChange={() => onToggle(routine)}
                                disabled={togglePendingId === routine.id}
                                aria-label={t('routines.pauseAria', {
                                  name: routine.name,
                                  defaultValue: 'Pause {{name}}',
                                })}
                              />
                            ) : null}
                            {canWrite && routine.can_manage ? (
                              <Hint label={t('routines.editRoutineAria', { name: routine.name, defaultValue: 'Edit {{name}}' })}>
                                <Link
                                  to={`/routines/${routine.id}/edit`}
                                  aria-label={t('routines.editRoutineAria', {
                                    name: routine.name,
                                    defaultValue: 'Edit {{name}}',
                                  })}
                                  className="inline-grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Pencil className="size-3.5" aria-hidden="true" />
                                </Link>
                              </Hint>
                            ) : null}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            ) : null}

            {attentionRoutines.length > 0 ? (
              <section aria-labelledby="routines-attention" id="attention">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h2 id="routines-attention" className="text-[13.5px] font-semibold tracking-[-0.01em]">
                    {t('routines.needsAttention', 'Needs attention')}
                  </h2>
                  <span className="text-[12px] text-muted-foreground">
                    {t('routines.needsAttentionSub', {
                      count: attentionRoutines.length,
                      defaultValue: '{{count}} paused or failed',
                    })}
                  </span>
                </div>
                <div className="divide-y divide-border overflow-hidden rounded-[14px] border border-border bg-card">
                  {attentionRoutines.map((routine) => {
                    const agent = agentsById.get(routine.agent_id)
                    const failed = routine.last_run?.status === 'failed'
                    const run = routine.last_run
                    return (
                      <article
                        key={routine.id}
                        data-testid={`attention-routine-${routine.id}`}
                        className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-start"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/routines/${routine.id}`}
                              className="min-w-0 max-w-full truncate text-[14px] font-semibold leading-snug tracking-[-0.01em] text-foreground hover:text-primary"
                            >
                              {routine.name}
                            </Link>
                            {!routine.active ? (
                              <StatusChip tone="neutral" dot>
                                {t('routines.status.paused', 'Paused')}
                              </StatusChip>
                            ) : null}
                            {failed ? (
                              <StatusChip tone="danger" dot>
                                {t('routines.status.failed', 'Failed')}
                              </StatusChip>
                            ) : null}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
                            <AgentInline agent={agent} t={t} />
                            <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/60" />
                            <span className="inline-flex min-w-0 items-center gap-1">
                              <TriggerIcon routine={routine} />
                              <span className="truncate">
                                {describeTrigger(routine.trigger, routine.schedule, t, lang)}
                              </span>
                            </span>
                            <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/60" />
                            <span>
                              {routine.active
                                ? routine.next_run_at
                                  ? t('routines.nextRunAt', {
                                      when: when(routine.next_run_at, lang, tz),
                                      defaultValue: 'Next {{when}}',
                                    })
                                  : t('routines.runsOnDemand', 'Runs on demand')
                                : t('routines.nextRunPaused', 'Next run: none while paused')}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 max-w-[620px] text-[12.5px] leading-relaxed text-muted-foreground">
                            {routineDescription(routine, t)}
                          </p>
                          {run ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
                              {failed ? (
                                <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
                                  <AlertCircle className="size-3.5" aria-hidden="true" />
                                  {t('routines.status.failed', 'Failed')}
                                </span>
                              ) : null}
                              <span>{when(run.finished_at ?? run.created_at, lang, tz)}</span>
                              {failed ? (
                                <span className="truncate">{failureReason(run, t)}</span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {run ? (
                            <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" asChild>
                              <Link to={`/routines/${routine.id}/runs/${run.id}`}>
                                {t('routines.viewRun', 'View run')}
                              </Link>
                            </Button>
                          ) : null}
                          {canWrite && routine.can_manage ? (
                            <Button size="sm" variant="secondary" className="h-8 px-2.5 text-xs" asChild>
                              <Link to={`/routines/${routine.id}/edit`}>{t('routines.fix', 'Fix')}</Link>
                            </Button>
                          ) : null}
                          {routine.can_manage ? (
                            <Switch
                              size="sm"
                              tone="success"
                              checked={routine.active}
                              onCheckedChange={() => onToggle(routine)}
                              disabled={togglePendingId === routine.id}
                              aria-label={
                                routine.active
                                  ? t('routines.pauseAria', {
                                      name: routine.name,
                                      defaultValue: 'Pause {{name}}',
                                    })
                                  : t('routines.resumeAria', {
                                      name: routine.name,
                                      defaultValue: 'Resume {{name}}',
                                    })
                              }
                            />
                          ) : null}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            ) : null}

            <section aria-labelledby="routines-templates" id="templates">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 id="routines-templates" className="text-[13.5px] font-semibold tracking-[-0.01em]">
                  {t('routines.startFromTemplate', 'Start from a template')}
                </h2>
                <span className="text-[12px] text-muted-foreground">
                  {t('routines.startFromTemplateSub', 'Opens a draft with the trigger and steps already filled in')}
                </span>
                <Link
                  to={newHref}
                  className="ms-auto inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="size-3" aria-hidden="true" />
                  {t('routines.customRoutine', 'Custom routine')}
                </Link>
              </div>
              <div className="grid overflow-hidden rounded-[14px] border border-border bg-card sm:grid-cols-2 [&>*]:border-b [&>*]:border-border sm:[&>*:nth-child(odd)]:border-e sm:[&>*:nth-last-child(-n+2)]:border-b-0">
                {ROUTINE_TEMPLATES.slice(0, 4).map((tpl) => (
                  <TemplateLink key={tpl.key} tpl={tpl} agentId={agentFilterId} />
                ))}
              </div>
            </section>
          </>
        )}
      </PaneScroll>
        </>
      }
      inspector={
        <OverviewInspector
          inbox={inbox}
          inboxItems={inboxItems}
          totalWaiting={totalWaiting}
          routineWaitingRows={routineWaitingRows}
          threadWaiting={threadWaiting}
          rulesWaiting={rulesWaiting}
          weekRuns={weekRuns.length}
          reportedThisWeek={reportedThisWeek}
          silentThisWeek={silentThisWeek}
          failedThisWeek={failedThisWeek}
          categorizeRoutine={categorizeRoutine}
          canWrite={canWrite}
          newHref={newHref}
        />
      }
    />
  )
}

function OverviewInspector({
  inbox,
  inboxItems,
  totalWaiting,
  routineWaitingRows,
  threadWaiting,
  rulesWaiting,
  weekRuns,
  reportedThisWeek,
  silentThisWeek,
  failedThisWeek,
  categorizeRoutine,
  canWrite,
  newHref,
}: {
  inbox: InboxList | undefined
  inboxItems: NonNullable<InboxList['items']>
  totalWaiting: number
  routineWaitingRows: { routine: AgentRoutine; count: number }[]
  threadWaiting: number
  rulesWaiting: number
  weekRuns: number
  reportedThisWeek: number
  silentThisWeek: number
  failedThisWeek: number
  categorizeRoutine: AgentRoutine | undefined
  canWrite: boolean
  newHref: string
}) {
  const { t } = useTranslation()
  const inboxCounts = inbox?.counts ?? {}
  // When an aggregate endpoint reports counts without item rows, still show source totals.
  const fallbackThread = threadWaiting || (typeof inboxCounts.thread === 'number' ? inboxCounts.thread : 0)
  const fallbackRules =
    rulesWaiting ||
    (typeof inboxCounts.rules === 'number' ? inboxCounts.rules : 0) +
      (typeof inboxCounts.reconciliation === 'number' ? inboxCounts.reconciliation : 0)
  const hasBreakdown =
    routineWaitingRows.length > 0 || fallbackThread > 0 || fallbackRules > 0 || inboxItems.length > 0
  return (
    <Inspector label={t('routines.overviewInspectorAria', 'Routines at a glance')}>
      <InspectorCard>
        <InspectorSection
          label={t('nav.inbox', 'Inbox')}
          right={
            totalWaiting > 0 ? (
              <Tag tone="warn">
                {t('routines.waitingTag', { count: totalWaiting, defaultValue: '{{count}} waiting' })}
              </Tag>
            ) : (
              <Tag>{t('routines.allCaughtUp', 'Caught up')}</Tag>
            )
          }
        >
          {totalWaiting > 0 ? (
            <>
              <div className="flex items-center gap-3 px-0.5 pb-2.5">
                <div className="text-[32px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-foreground">
                  {totalWaiting}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                    <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                    {t('routines.waitingForDecision', 'waiting for your decision')}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                    {t('routines.waitingBreakdown', 'Proposals from routines, threads and rules')}
                  </div>
                </div>
              </div>
              {hasBreakdown ? (
                <div className="mb-2 space-y-0.5 border-t border-border pt-1">
                  {routineWaitingRows.map(({ routine, count }) => (
                    <Link
                      key={routine.id}
                      to="/inbox"
                      className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{routine.name}</span>
                      <span className="shrink-0 tabular-nums text-foreground">{count}</span>
                    </Link>
                  ))}
                  {fallbackThread > 0 ? (
                    <Link
                      to="/inbox"
                      className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <Sparkles className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">
                        {t('routines.inboxFromThread', 'From a thread')}
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground">{fallbackThread}</span>
                    </Link>
                  ) : null}
                  {fallbackRules > 0 ? (
                    <Link
                      to="/inbox"
                      className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <Check className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">
                        {t('routines.inboxFromRules', 'Rules & reconciliation')}
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground">{fallbackRules}</span>
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <InspectorNote className="pb-2.5">
              {t('routines.inboxEmptyNote', 'Nothing waiting. Proposals from routines and threads will appear here.')}
            </InspectorNote>
          )}
          <Button variant="outline" size="sm" className="h-8 w-full justify-between px-2.5 text-xs" asChild>
            <Link to="/inbox">
              <span className="inline-flex items-center gap-2">
                <Inbox className="size-3.5" aria-hidden="true" />
                {t('routines.openInbox', 'Open Inbox')}
              </span>
              <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </Link>
          </Button>
        </InspectorSection>

        <InspectorSection label={t('routines.stats.thisWeek', 'This week')}>
          <div className="grid grid-cols-4 gap-2 px-0.5 pb-1.5">
            <div>
              <div className="text-[19px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
                {weekRuns}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{t('routines.stats.runs', 'Runs')}</div>
            </div>
            <div>
              <div className="text-[19px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
                {reportedThisWeek}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{t('routines.stats.reports', 'Reports')}</div>
            </div>
            <div>
              <div className="text-[19px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
                {silentThisWeek}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{t('routines.stats.silent', 'Silent')}</div>
            </div>
            <div>
              <div className="text-[19px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
                {failedThisWeek}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{t('routines.stats.failed', 'Failed')}</div>
            </div>
          </div>
          <InspectorNote>
            {t('routines.stats.thisWeekNote', 'Counts from each routine’s latest run in the last seven days.')}
          </InspectorNote>
        </InspectorSection>

        <InspectorSection label={t('routines.automaticWrites', 'Automatic writes')}>
          {categorizeRoutine && categorizeRoutine.active && categorizeRoutine.approval === 'repeat_merchants' ? (
            <>
              <div className="flex items-center gap-2 px-0.5 py-1">
                <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  <Check className="size-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium text-foreground">
                    {categorizeRoutine.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                    <Clock className="size-3" aria-hidden="true" />
                    {t('routines.automaticWritesOn', 'File repeat merchants only')}
                  </div>
                </div>
                <Tag tone="ok">{t('routines.on', 'On')}</Tag>
              </div>
              <InspectorPolicy>
                {t(
                  'routines.automaticWritesRepeatNote',
                  'Everything else waits in Inbox. Applying a category remembers the choice for the same merchant next time.',
                )}
              </InspectorPolicy>
            </>
          ) : categorizeRoutine && categorizeRoutine.active && categorizeRoutine.approval === 'apply_all' ? (
            <>
              <div className="flex items-center gap-2 px-0.5 py-1">
                <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300">
                  <AlertCircle className="size-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium text-foreground">
                    {categorizeRoutine.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                    <Clock className="size-3" aria-hidden="true" />
                    {t('routines.automaticWritesApplyAll', 'Applies every answer')}
                  </div>
                </div>
                <Tag tone="warn">{t('routines.on', 'On')}</Tag>
              </div>
              <InspectorPolicy>
                {t(
                  'routines.automaticWritesApplyAllNote',
                  'Every suggested category writes right away with no Inbox step. Not recommended.',
                )}
              </InspectorPolicy>
            </>
          ) : (
            <InspectorNote className="pb-1.5">
              {t(
                'routines.automaticWritesNone',
                'No routine changes your data by itself. Every proposal waits in Inbox until you decide.',
              )}
            </InspectorNote>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-2 px-0.5">
            {categorizeRoutine ? (
              <Link
                to={`/routines/${categorizeRoutine.id}/edit`}
                className="text-[12px] font-medium text-primary hover:underline"
              >
                {t('routines.reviewPolicies', 'Review policies')}
              </Link>
            ) : (
              <Link
                to={newHref}
                className="text-[12px] font-medium text-primary hover:underline"
              >
                {t('routines.setUpCategorize', 'Set up categorization')}
              </Link>
            )}
            <Link
              to="/rules"
              className="ms-auto text-[12px] text-muted-foreground hover:text-foreground"
            >
              {t('routines.openRules', 'Rules')}
            </Link>
          </div>
        </InspectorSection>

        <InspectorSection label={t('routines.howItWorks', 'How routines work')}>
          <InspectorNote>
            {t(
              'routines.howItWorksNote',
              'Routines run while nobody is watching. Reports stay in notifications and run history. Proposals wait in Inbox until you decide.',
            )}
          </InspectorNote>
          <div className="mt-1.5">
            <InspectorLink to="/assistant" icon={<Sparkles />}>
              {t('routines.links.assistant', 'Open Assistant')}
            </InspectorLink>
            <InspectorLink to="/agents" icon={<Zap />}>
              {t('routines.links.agents', 'Agents')}
            </InspectorLink>
            {canWrite ? (
              <InspectorLink to={newHref} icon={<Plus />}>
                {t('routines.new', 'New routine')}
              </InspectorLink>
            ) : null}
          </div>
        </InspectorSection>
      </InspectorCard>
    </Inspector>
  )
}
