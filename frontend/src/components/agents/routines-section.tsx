import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowRight, Clock, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Markdown } from '@/components/agents/markdown'
import { EmptyLine } from '@/components/agents/management/primitives'
import { StatusChip } from '@/components/assistant/status-chip'
import { useWorkspace } from '@/contexts/workspace-context'
import { useEffectiveTimezone } from '@/hooks/use-timezone'
import { agents } from '@/lib/api'
import { describeTrigger, triggerKind } from '@/lib/routine-schedule'
import { failureReason, runStatusChip, when } from '@/components/routines/format'

const ROUTINES_KEY = 'agent-routines'

/**
 * The agent studio's Routines tab (ADR 0070): a compact list of this agent's
 * routines. The workspace-level Routines page owns creation, editing and
 * running; this tab links there filtered to the agent.
 */
export function RoutinesSection({ agentId, onAsk }: { agentId: string; onAsk?: (conversationId: string) => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const tz = useEffectiveTimezone()
  const { canWrite } = useWorkspace()
  const [params] = useSearchParams()
  const legacyRun = params.get('run')
  const { data: routines, isLoading, isError, refetch } = useQuery({
    queryKey: [ROUTINES_KEY, agentId],
    queryFn: () => agents.routines.list(agentId),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.last_run && ['queued', 'running'].includes(r.last_run.status)) ? 4000 : false,
  })
  const openHref = `/routines?agent=${encodeURIComponent(agentId)}`
  const newHref = `/routines/new?agent=${encodeURIComponent(agentId)}`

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
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" className="h-8 gap-1.5 px-3 text-xs" asChild>
            <Link to={openHref}>{t('agents.routines.openInRoutines', 'Open in Routines')}</Link>
          </Button>
          {canWrite ? (
            <Button size="sm" className="h-8 gap-1.5 px-3 text-xs" asChild>
              <Link to={newHref}>
                <Plus className="size-3.5" aria-hidden="true" />
                {t('agents.routines.add', 'New routine')}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground">{t('agents.loading', 'Loading…')}</div>
      ) : isError && !routines ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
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
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {routines!.map((routine) => {
            const failed = routine.last_run?.status === 'failed'
            const statusTone = !routine.active ? 'neutral' : failed ? 'danger' : 'ok'
            const statusLabel = !routine.active
              ? t('agents.routines.pausedLabel', 'Paused')
              : failed
                ? t('agents.routines.status.failed', 'Failed')
                : t('agents.routines.activeLabel', 'Active')
            const runChip = routine.last_run ? runStatusChip(routine.last_run, t) : null
            return (
              <article
                key={routine.id}
                data-testid={`routine-${routine.id}`}
                className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-muted/25 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <Link
                      to={`/routines/${routine.id}`}
                      className="min-w-0 truncate text-sm font-semibold leading-snug tracking-tight text-foreground hover:text-primary"
                    >
                      {routine.name}
                    </Link>
                    <StatusChip tone={statusTone} dot>
                      {statusLabel}
                    </StatusChip>
                    {!routine.active && routine.paused_reason ? (
                      <span className="text-[11.5px] text-muted-foreground">
                        {t(`agents.routines.paused.${routine.paused_reason}`, {
                          defaultValue: t('agents.routines.off', 'Off'),
                        })}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-snug text-muted-foreground">
                    <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {describeTrigger(routine.trigger, routine.schedule, t, lang) ||
                        t('agents.routines.scheduleFallback', 'Schedule')}
                    </span>
                    {routine.active && triggerKind(routine.trigger) === 'schedule' && routine.next_run_at ? (
                      <span>
                        ·{' '}
                        {t('agents.routines.next', {
                          when: when(routine.next_run_at, lang, tz),
                          defaultValue: 'next {{when}}',
                        })}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 line-clamp-2 max-w-[620px] text-[12.5px] leading-relaxed text-muted-foreground">
                    {routine.instructions}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground">
                  {routine.last_run && runChip ? (
                    <>
                      <span data-testid="routine-last-run" className="flex flex-wrap items-center gap-1.5">
                        <StatusChip tone={runChip.tone} dot={!runChip.spinning} spinning={runChip.spinning}>
                          {runChip.label}
                        </StatusChip>
                        <span>{when(routine.last_run.finished_at ?? routine.last_run.started_at ?? routine.last_run.created_at, lang, tz)}</span>
                        {failed ? (
                          <span className="max-w-[160px] truncate text-rose-700 dark:text-rose-300">
                            {failureReason(routine.last_run, t)}
                          </span>
                        ) : null}
                      </span>
                      {routine.last_run.status === 'reported' ? (
                        <Link
                          to={`/routines/${routine.id}/runs/${routine.last_run.id}`}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          {routine.last_run.report_title || t('agents.routines.openReport', 'Open report')}
                          <ArrowRight className="size-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </>
                  ) : (
                    <span data-testid="routine-last-run">{t('agents.routines.neverRan', "Hasn't run yet")}</span>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {legacyRun && onAsk ? <LegacyReportDialog runId={legacyRun} onAsk={onAsk} /> : null}
    </div>
  )
}

/** Kept for old `?tab=routines&run=:runId` deep links while notifications move to /routines/:id/runs/:runId. */
function LegacyReportDialog({ runId, onAsk }: { runId: string; onAsk: (conversationId: string) => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const tz = useEffectiveTimezone()
  const { data: run, isLoading, isError } = useQuery({
    queryKey: [ROUTINES_KEY, 'run', runId],
    queryFn: () => agents.routines.run(runId),
  })
  return (
    <Dialog open onOpenChange={() => {}}>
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
          {run?.conversation_id ? (
            <Button className="gap-1.5" onClick={() => onAsk(run.conversation_id!)}>
              {t('agents.routines.ask', 'Ask about this')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
