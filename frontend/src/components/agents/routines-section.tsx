import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowRight, Clock, History, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Hint } from '@/components/ui/tooltip'
import { Markdown } from '@/components/agents/markdown'
import { UsageLimitsDialog } from '@/components/usage-limits-dialog'
import { useWorkspace } from '@/contexts/workspace-context'
import { useEffectiveTimezone } from '@/hooks/use-timezone'
import { agents } from '@/lib/api'
import type { AgentRoutine, RoutinePayload, RoutineRunSummary, RoutineSchedule } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { WEEKDAYS, describeSchedule, weekdayName } from '@/lib/routine-schedule'
import { cn } from '@/lib/utils'
import { EmptyLine, StatusChip } from '@/components/agents/management/primitives'

const ROUTINES_KEY = 'agent-routines'

/** A moment as the workspace's clock shows it: the schedule is read in that
 *  timezone, so its times are shown in it too. */
function when(iso: string | null, lang: string, timeZone?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(d)
  } catch {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(d)
  }
}

/**
 * An agent's routines (ADR 0070): work it does on its own, on a schedule,
 * reporting to whoever set each one up. Each report opens here; "Ask about
 * this" continues it as an ordinary thread.
 */
export function RoutinesSection({ agentId, onAsk }: { agentId: string; onAsk: (conversationId: string) => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const tz = useEffectiveTimezone()
  const qc = useQueryClient()
  const { canWrite } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const key = [ROUTINES_KEY, agentId]
  const { data: routines, isLoading, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: () => agents.routines.list(agentId),
    // While a run goes, keep its state current.
    refetchInterval: (q) => (q.state.data?.some((r) => r.last_run && ['queued', 'running'].includes(r.last_run.status)) ? 4000 : false),
  })
  const [editing, setEditing] = useState<AgentRoutine | 'new' | null>(null)
  const [removing, setRemoving] = useState<AgentRoutine | null>(null)
  const [history, setHistory] = useState<string | null>(null)
  const [usageOpen, setUsageOpen] = useState(false)
  // A report opened from the list, or from a notification (?run=).
  const [opened, setReport] = useState<string | null>(null)
  const report = opened ?? params.get('run')
  const closeReport = () => {
    setReport(null)
    if (params.get('run')) {
      params.delete('run')
      setParams(params, { replace: true })
    }
  }

  // The whole family: the list and any open history follow a change.
  const refresh = () => qc.invalidateQueries({ queryKey: [ROUTINES_KEY] })
  const failed = (fallback: string) => (err: unknown) => toast.error(extractApiError(err, fallback))
  const toggle = useMutation({
    mutationFn: (r: AgentRoutine) => agents.routines.update(r.id, { active: !r.active }),
    onSuccess: refresh,
    onError: failed(t('agents.routines.saveFailed', "Couldn't save the routine")),
  })
  const runNow = useMutation({
    mutationFn: (r: AgentRoutine) => agents.routines.runNow(r.id),
    onSuccess: () => {
      toast.success(t('agents.routines.started', 'Started: the report shows up here when it ends'))
      refresh()
    },
    onError: failed(t('agents.routines.runFailed', "Couldn't start the routine")),
  })
  const remove = useMutation({
    mutationFn: (r: AgentRoutine) => agents.routines.remove(r.id),
    onSuccess: () => {
      setRemoving(null)
      refresh()
    },
    onError: failed(t('agents.routines.saveFailed', "Couldn't save the routine")),
  })

  return (
    <div className="space-y-4" data-testid="routines">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold leading-[1.15] tracking-[-0.02em]">
            {t('agents.routines.title', 'Routines')}
          </h1>
          <p className="mt-1 max-w-[560px] text-[13px] leading-relaxed text-muted-foreground">
            {t(
              'agents.routines.subtitleShort',
              'Work the agent does on its own. Reports arrive as notifications and threads.',
            )}
          </p>
        </div>
        {canWrite && (
          <Button size="sm" className="h-8 shrink-0 gap-1.5 px-3 text-xs" onClick={() => setEditing('new')}>
            <Plus className="size-3.5" />
            {t('agents.routines.add', 'New routine')}
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground">{t('agents.loading', 'Loading…')}</div>
      ) : isError && !routines ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <AlertCircle className="size-4 shrink-0" />
          <span className="flex-1">{t('agents.routines.loadFailed', "Couldn't load the routines.")}</span>
          <Button size="sm" variant="outline" className="h-8" onClick={() => refetch()}>
            {t('agents.routines.retry', 'Try again')}
          </Button>
        </div>
      ) : (routines ?? []).length === 0 ? (
        <EmptyLine>
          {t(
            'agents.routines.emptyQuiet',
            'No routines yet. Set one up to have this agent send a report on a schedule.',
          )}
        </EmptyLine>
      ) : (
        <div className="space-y-2.5">
          {routines!.map((r) => (
            <article key={r.id} className="rounded-xl border border-border bg-card px-4 py-3.5" data-testid={`routine-${r.id}`}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={`routine-label-${r.id}`} className="text-sm font-semibold leading-snug tracking-tight">
                      {r.name}
                    </h3>
                    {r.active ? (
                      <StatusChip tone="ok">{t('agents.routines.activeLabel', 'Active')}</StatusChip>
                    ) : (
                      <StatusChip tone="neutral">{t('agents.routines.pausedLabel', 'Paused')}</StatusChip>
                    )}
                    {!r.active && r.paused_reason && (
                      <span className="text-[11.5px] text-muted-foreground">
                        {t(`agents.routines.paused.${r.paused_reason}`, {
                          defaultValue: t('agents.routines.off', 'Off'),
                        })}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs leading-snug text-muted-foreground">
                    <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>
                      {describeSchedule(r.schedule, t, lang)}
                      {r.active && r.next_run_at && (
                        <> · {t('agents.routines.next', { when: when(r.next_run_at, lang, tz) })}</>
                      )}
                    </span>
                  </p>
                </div>
                {r.can_manage && (
                  <Switch
                    checked={r.active}
                    onCheckedChange={() => toggle.mutate(r)}
                    aria-labelledby={`routine-label-${r.id}`}
                  />
                )}
              </div>

              <p className="mt-2.5 line-clamp-2 max-w-[600px] text-[13px] leading-relaxed text-muted-foreground">
                {r.instructions}
              </p>

              {history === r.id && <RunHistory routineId={r.id} lang={lang} tz={tz} onOpen={(id) => setReport(id)} onAsk={onAsk} />}

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-2.5">
                <div className="min-w-0 flex-1">
                  <LastRun run={r.last_run} lang={lang} tz={tz} onOpen={(id) => setReport(id)} onAsk={onAsk} />
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-9 gap-1.5 px-2 text-xs sm:h-8"
                    aria-label={t('agents.routines.history', 'History')}
                    aria-expanded={history === r.id}
                    onClick={() => setHistory(history === r.id ? null : r.id)}
                  >
                    <History className="size-3.5" />
                    <span className="hidden sm:inline">{t('agents.routines.history', 'History')}</span>
                  </Button>
                  {r.can_manage && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 gap-1.5 px-2.5 text-xs sm:h-8"
                        aria-label={t('agents.routines.runNow', 'Run now')}
                        disabled={runNow.isPending || r.last_run?.status === 'running' || r.last_run?.status === 'queued'}
                        onClick={() => runNow.mutate(r)}
                      >
                        <Play className="size-3.5" />
                        <span className="hidden sm:inline">{t('agents.routines.runNow', 'Run now')}</span>
                      </Button>
                      <Hint label={t('agents.routines.edit', 'Edit')}>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-9 text-muted-foreground sm:size-8"
                          aria-label={t('agents.routines.edit', 'Edit')}
                          onClick={() => setEditing(r)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      </Hint>
                      <Hint label={t('agents.routines.remove', 'Remove')}>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-9 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 sm:size-8"
                          aria-label={t('agents.routines.remove', 'Remove')}
                          onClick={() => setRemoving(r)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </Hint>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5 pt-1">
        <p className="max-w-[600px] text-[11.5px] leading-relaxed text-muted-foreground">
          {t(
            'agents.routines.footNote',
            "Routines run while nobody is watching. Runs count against this workspace's limits, and each routine keeps its own thread of reports.",
          )}
        </p>
        <button
          type="button"
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setUsageOpen(true)}
        >
          {t('agents.routines.viewUsage', 'View usage')}
          <ArrowRight aria-hidden="true" className="size-3" />
        </button>
      </div>

      {editing && (
        <RoutineDialog
          agentId={agentId}
          routine={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
      {report && (
        <ReportDialog
          runId={report}
          lang={lang}
          tz={tz}
          onClose={closeReport}
          onAsk={(conv) => {
            closeReport()
            onAsk(conv)
          }}
        />
      )}
      {usageOpen && <UsageLimitsDialog open onClose={() => setUsageOpen(false)} />}
      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('agents.routines.removeTitle', { name: removing?.name, defaultValue: 'Remove {{name}}?' })}</DialogTitle>
            <DialogDescription>{t('agents.routines.removeHint', 'It stops running. Its past reports go with it.')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => removing && remove.mutate(removing)}>
              {t('agents.routines.remove', 'Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RunStatus({ run }: { run: RoutineRunSummary }) {
  const { t } = useTranslation()
  switch (run.status) {
    case 'queued':
      return <StatusChip tone="run">{t('agents.routines.status.queued', 'Waiting')}</StatusChip>
    case 'running':
      return <StatusChip tone="run">{t('agents.routines.status.running', 'Running')}</StatusChip>
    case 'reported':
      return <StatusChip tone="ok">{t('agents.routines.status.reported', 'Reported')}</StatusChip>
    case 'silent':
      return <StatusChip tone="neutral">{t('agents.routines.status.silent', 'Nothing new')}</StatusChip>
    case 'failed':
      return <StatusChip tone="danger">{t('agents.routines.status.failed', 'Failed')}</StatusChip>
  }
}

/** Why a run failed, in the person's language; the detail (for support) in a hint. */
function FailReason({ run }: { run: RoutineRunSummary }) {
  const { t } = useTranslation()
  const reason = (
    <span tabIndex={0} className="rounded-sm text-rose-700 outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-rose-400">
      {t(`agents.routines.reason.${run.reason ?? 'agent_error'}`, {
        defaultValue: t('agents.routines.reason.agent_error', 'The agent could not answer'),
      })}
    </span>
  )
  return run.error ? <Hint label={run.error}>{reason}</Hint> : reason
}

function LastRun({
  run,
  lang,
  tz,
  onOpen,
  onAsk,
}: {
  run: RoutineRunSummary | null
  lang: string
  tz?: string
  onOpen: (id: string) => void
  onAsk: (conversationId: string) => void
}) {
  const { t } = useTranslation()
  if (!run) return <p className="text-[11.5px] text-muted-foreground">{t('agents.routines.neverRan', "Hasn't run yet")}</p>
  return (
    <p data-testid="routine-last-run" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
      <RunStatus run={run} />
      <span>{when(run.finished_at ?? run.created_at, lang, tz)}</span>
      {run.status === 'reported' && (
        <>
          <button
            type="button"
            className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onOpen(run.id)}
          >
            {run.report_title || t('agents.routines.openReport', 'Open report')}
          </button>
          {run.conversation_id && (
            <button
              type="button"
              className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onAsk(run.conversation_id!)}
            >
              {t('agents.routines.ask', 'Ask about this')}
            </button>
          )}
        </>
      )}
      {run.status === 'failed' && <FailReason run={run} />}
    </p>
  )
}

function RunHistory({
  routineId,
  lang,
  tz,
  onOpen,
  onAsk,
}: {
  routineId: string
  lang: string
  tz?: string
  onOpen: (id: string) => void
  onAsk: (conversationId: string) => void
}) {
  const { t } = useTranslation()
  const { data } = useQuery({
    queryKey: [ROUTINES_KEY, 'runs', routineId],
    queryFn: () => agents.routines.runs(routineId),
    // A run still going: keep checking until it ends.
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === 'queued' || r.status === 'running') ? 4000 : false),
  })
  if (!data) return null
  if (data.length === 0) return <p className="mt-2 text-[11.5px] text-muted-foreground">{t('agents.routines.neverRan', "Hasn't run yet")}</p>
  return (
    <ul className="mt-2 space-y-1 border-s-2 border-border ps-3" data-testid="routine-history">
      {data.map((run) => (
        <li key={run.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
          <RunStatus run={run} />
          <span>{when(run.finished_at ?? run.created_at, lang, tz)}</span>
          {run.status === 'reported' && (
            <>
              <button
                type="button"
                className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpen(run.id)}
              >
                {run.report_title || t('agents.routines.openReport', 'Open report')}
              </button>
              {run.conversation_id && (
                <button
                  type="button"
                  className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onAsk(run.conversation_id!)}
                >
                  {t('agents.routines.ask', 'Ask about this')}
                </button>
              )}
            </>
          )}
          {run.status === 'failed' && <FailReason run={run} />}
        </li>
      ))}
    </ul>
  )
}

function ReportDialog({
  runId,
  lang,
  tz,
  onClose,
  onAsk,
}: {
  runId: string
  lang: string
  tz?: string
  onClose: () => void
  onAsk: (conversationId: string) => void
}) {
  const { t } = useTranslation()
  const { data: run, isLoading, isError } = useQuery({ queryKey: [ROUTINES_KEY, 'run', runId], queryFn: () => agents.routines.run(runId) })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl" data-testid="routine-report">
        <DialogHeader>
          <DialogTitle>{run?.report_title || t('agents.routines.report', 'Report')}</DialogTitle>
          <DialogDescription>{run ? when(run.finished_at ?? run.created_at, lang, tz) : ''}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto text-sm">
          {isLoading ? (
            <p className="text-muted-foreground">{t('agents.loading', 'Loading…')}</p>
          ) : isError || !run ? (
            <p className="text-muted-foreground">{t('agents.routines.reportMissing', "This report can't be read anymore.")}</p>
          ) : run.report ? (
            <Markdown>{run.report}</Markdown>
          ) : (
            <p className="text-muted-foreground">{t(`agents.routines.status.${run.status}`, run.status)}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.close', 'Close')}
          </Button>
          {run?.conversation_id && (
            <Button className="gap-1.5" onClick={() => onAsk(run.conversation_id!)}>
              {t('agents.routines.ask', 'Ask about this')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const DEFAULTS: Record<RoutineSchedule['frequency'], RoutineSchedule> = {
  hourly: { frequency: 'hourly', every: 6 },
  daily: { frequency: 'daily', time: '08:00' },
  weekly: { frequency: 'weekly', weekdays: [0], time: '08:00' },
  monthly: { frequency: 'monthly', day: 1, time: '09:00' },
  once: { frequency: 'once', at: '' },
}

function RoutineDialog({
  agentId,
  routine,
  onClose,
  onSaved,
}: {
  agentId: string
  routine: AgentRoutine | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t, i18n } = useTranslation()
  const tz = useEffectiveTimezone()
  const [name, setName] = useState(routine?.name ?? '')
  const [instructions, setInstructions] = useState(routine?.instructions ?? '')
  const [schedule, setSchedule] = useState<RoutineSchedule>(routine?.schedule ?? DEFAULTS.daily)
  const [notify, setNotify] = useState<'new' | 'always'>(routine?.notify ?? 'new')
  const save = useMutation({
    mutationFn: () => {
      const payload: RoutinePayload = { name: name.trim(), instructions: instructions.trim(), schedule, notify }
      return routine ? agents.routines.update(routine.id, payload) : agents.routines.create(agentId, payload)
    },
    onSuccess: () => {
      onSaved()
      onClose()
      toast.success(t('agents.routines.saved', 'Saved'))
    },
    onError: (err) => toast.error(extractApiError(err, t('agents.routines.saveFailed', "Couldn't save the routine"))),
  })
  const complete =
    name.trim() &&
    instructions.trim() &&
    (schedule.frequency !== 'weekly' || schedule.weekdays.length > 0) &&
    (schedule.frequency !== 'once' || schedule.at)

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{routine ? t('agents.routines.editTitle', 'Edit routine') : t('agents.routines.addTitle', 'New routine')}</DialogTitle>
          <DialogDescription>
            {t('agents.routines.formHint', 'Say what the agent should do on its own, how often, and when it is worth telling you.')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (complete) save.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="routine-name">{t('agents.routines.fields.name', 'Name')}</Label>
            <Input id="routine-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="routine-instructions">{t('agents.routines.fields.instructions', 'Instructions')}</Label>
            <textarea
              id="routine-instructions"
              rows={5}
              maxLength={4000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t('agents.routines.fields.instructionsPlaceholder', "E.g. Look at this week's transactions...")}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[2px] focus-visible:ring-ring/30"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t('agents.routines.fields.frequency', 'How often')}</Label>
              <Select value={schedule.frequency} onValueChange={(v) => setSchedule(DEFAULTS[v as RoutineSchedule['frequency']])}>
                <SelectTrigger aria-label={t('agents.routines.fields.frequency', 'How often')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(DEFAULTS) as RoutineSchedule['frequency'][]).map((f) => (
                    <SelectItem key={f} value={f}>
                      {t(`agents.routines.frequency.${f}`, f)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ScheduleFields schedule={schedule} onChange={setSchedule} />
          </div>
          {schedule.frequency === 'weekly' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('agents.routines.fields.weekdays', 'Weekdays')}>
              {WEEKDAYS.map((d) => {
                const on = schedule.weekdays.includes(d)
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setSchedule({
                        ...schedule,
                        weekdays: on ? schedule.weekdays.filter((x) => x !== d) : [...schedule.weekdays, d].sort(),
                      })
                    }
                    className={cn(
                      'h-9 rounded-full border px-2.5 text-xs',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground',
                    )}
                  >
                    {weekdayName(d, i18n.language)}
                  </button>
                )
              })}
            </div>
          )}
          <div className="space-y-1.5">
            <Label>{t('agents.routines.fields.notify', 'Report')}</Label>
            <Select value={notify} onValueChange={(v) => setNotify(v as 'new' | 'always')}>
              <SelectTrigger aria-label={t('agents.routines.fields.notify', 'Report')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="new">{t('agents.routines.notify.new', 'Only when there is something new')}</SelectItem>
                <SelectItem value="always">{t('agents.routines.notify.always', 'Every time')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t('agents.routines.timezoneHint', { tz: tz ?? 'UTC', defaultValue: "Times are in the workspace's timezone ({{tz}})." })}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={!complete || save.isPending}>
              {t('agents.routines.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ScheduleFields({ schedule, onChange }: { schedule: RoutineSchedule; onChange: (s: RoutineSchedule) => void }) {
  const { t } = useTranslation()
  switch (schedule.frequency) {
    case 'hourly':
      return (
        <div className="space-y-1.5">
          <Label htmlFor="routine-every">{t('agents.routines.fields.every', 'Every (hours)')}</Label>
          <Input
            id="routine-every"
            type="number"
            min={1}
            max={24}
            value={schedule.every}
            onChange={(e) => onChange({ ...schedule, every: Math.min(24, Math.max(1, Number(e.target.value) || 1)) })}
          />
        </div>
      )
    case 'once':
      return (
        <div className="space-y-1.5">
          <Label htmlFor="routine-at">{t('agents.routines.fields.at', 'When')}</Label>
          <Input id="routine-at" type="datetime-local" value={schedule.at} onChange={(e) => onChange({ ...schedule, at: e.target.value })} />
        </div>
      )
    case 'monthly':
      return (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="routine-day">{t('agents.routines.fields.day', 'Day')}</Label>
            <Input
              id="routine-day"
              type="number"
              min={1}
              max={31}
              value={schedule.day}
              onChange={(e) => onChange({ ...schedule, day: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })}
            />
          </div>
          <TimeField schedule={schedule} onChange={onChange} />
        </div>
      )
    default:
      return <TimeField schedule={schedule} onChange={onChange} />
  }
}

function TimeField({
  schedule,
  onChange,
}: {
  schedule: Extract<RoutineSchedule, { time: string }>
  onChange: (s: RoutineSchedule) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-1.5">
      <Label htmlFor="routine-time">{t('agents.routines.fields.time', 'Time')}</Label>
      <Input
        id="routine-time"
        type="time"
        value={schedule.time}
        onChange={(e) => onChange({ ...schedule, time: e.target.value || schedule.time })}
      />
    </div>
  )
}
