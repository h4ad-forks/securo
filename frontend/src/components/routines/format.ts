import type { TFunction } from 'i18next'
import type { AgentRoutine, RoutineApproval, RoutineRunSummary } from '@/lib/api'
import type { StatusTone } from '@/components/assistant/status-chip'

/** A moment in the workspace's clock: "Dec 3, 2026, 9:00 AM". */
export function when(iso: string | null | undefined, lang: string, timeZone?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(d)
  } catch {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(d)
  }
}

/** A time in the workspace's clock: "9:00 AM". */
export function whenTime(iso: string | null | undefined, lang: string, timeZone?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(lang, { timeStyle: 'short', timeZone }).format(d)
  } catch {
    return new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(d)
  }
}

/** A day in the workspace's clock: "Dec 3, 2026". */
export function whenDate(iso: string | null | undefined, lang: string, timeZone?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone }).format(d)
  } catch {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(d)
  }
}

/** "Today", "Tomorrow" or "In 4 days" for a coming-up run. */
export function relativeUpcoming(iso: string | null | undefined, t: TFunction, now = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay - startOfToday) / 86_400_000)
  if (days <= 0) return t('routines.time.today', 'Today')
  if (days === 1) return t('routines.time.tomorrow', 'Tomorrow')
  return t('routines.time.inDays', { count: days, defaultValue: 'In {{count}} days' })
}

/** A completed run's duration: 18s, 1m 05s. */
export function formatDurationMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return ''
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest ? `${minutes}m ${rest.toString().padStart(2, '0')}s` : `${minutes}m`
}

export interface ChipInfo {
  tone: StatusTone
  label: string
  spinning?: boolean
}

export function runStatusChip(run: RoutineRunSummary | null | undefined, t: TFunction): ChipInfo | null {
  if (!run) return null
  switch (run.status) {
    case 'queued':
      return { tone: 'run', label: t('routines.status.queued', 'Waiting') }
    case 'running':
      return { tone: 'run', label: t('routines.status.running', 'Working'), spinning: true }
    case 'reported':
      return { tone: 'ok', label: t('routines.status.reported', 'Reported') }
    case 'silent':
      return { tone: 'neutral', label: t('routines.status.silent', 'Nothing new') }
    case 'failed':
      return { tone: 'danger', label: t('routines.status.failed', 'Failed') }
    default:
      return { tone: 'neutral', label: run.status }
  }
}

export function routineStatusChip(routine: AgentRoutine, t: TFunction): ChipInfo {
  if (!routine.active) {
    return { tone: 'neutral', label: t('routines.status.paused', 'Paused') }
  }
  const status = routine.last_run?.status
  if (status === 'running' || status === 'queued') {
    return { tone: 'run', label: t('routines.status.working', 'Working'), spinning: true }
  }
  if (status === 'failed') {
    return { tone: 'danger', label: t('routines.status.failed', 'Failed') }
  }
  return { tone: 'ok', label: t('routines.status.active', 'Active') }
}

export function isWorking(routine: AgentRoutine): boolean {
  const status = routine.last_run?.status
  return status === 'running' || status === 'queued'
}

export function failureReason(run: RoutineRunSummary | null | undefined, t: TFunction): string {
  const reason = run?.reason ?? 'agent_error'
  const key = `routines.reason.${reason}`
  const fallbacks: Record<string, string> = {
    creator_left: 'The person who set it up left the workspace',
    cannot_write: 'Its creator can no longer change this workspace',
    agent_gone: 'Its agent was removed',
    timeout: 'Took longer than 10 minutes',
    stopped: 'Stopped responding',
    agent_error: 'The agent could not answer',
  }
  return t(key, fallbacks[reason] ?? fallbacks.agent_error)
}

export function isCategorize(routine: Pick<AgentRoutine, 'kind'>): boolean {
  return routine.kind === 'categorize_transactions'
}

/** One-line job description for a routine row. */
export function routineDescription(routine: AgentRoutine, t: TFunction): string {
  if (isCategorize(routine)) {
    switch (routine.approval) {
      case 'repeat_merchants':
        return t(
          'routines.descriptions.categorizeRepeat',
          'Files repeat merchants as you filed them before. New or unsure merchants wait in Inbox as one batch.',
        )
      case 'apply_all':
        return t(
          'routines.descriptions.categorizeApplyAll',
          'Applies every suggested category right away. New or unsure merchants are not sent to Inbox.',
        )
      default:
        return t(
          'routines.descriptions.categorizeAsk',
          'Suggests a category for new transactions and sends every answer to Inbox for your decision.',
        )
    }
  }
  return routine.instructions
}

/** What the routine may change by itself, in plain words. */
export function policyLines(routine: Pick<AgentRoutine, 'kind' | 'approval'>, t: TFunction): string[] {
  if (isCategorize(routine)) {
    switch (routine.approval) {
      case 'repeat_merchants':
        return [
          t(
            'routines.policy.repeatMay',
            'File a transaction under a category when you already filed the same merchant before.',
          ),
          t('routines.policy.rulesFirstInbox', 'New or unsure merchants wait in Inbox. Rules always run first.'),
        ]
      case 'apply_all':
        return [
          t(
            'routines.policy.applyAllMay',
            'Write a category for every new transaction as soon as the assistant answers.',
          ),
          t('routines.policy.applyAllRisk', 'Every answer writes right away, with no Inbox step. Rules always run first.'),
        ]
      default:
        return [
          t('routines.policy.askMay', 'Nothing is filed automatically. Every suggested category waits in Inbox.'),
          t('routines.policy.rulesFirst', 'Rules always run first. The assistant only sees what no rule matched.'),
        ]
    }
  }
  return [
    t('routines.policy.agentReports', 'Reports only. This routine cannot change your data without you.'),
    t('routines.policy.proposalsWait', 'Any proposed change waits in Inbox until you decide.'),
  ]
}

/** Short policy note for the report inspector and routine cards. */
export function policySummary(routine: Pick<AgentRoutine, 'kind' | 'approval'>, t: TFunction): string {
  if (isCategorize(routine) && routine.approval === 'repeat_merchants') {
    return t(
      'routines.policy.repeatSummary',
      'Files repeat merchants automatically. Everything else waits in Inbox.',
    )
  }
  if (isCategorize(routine) && routine.approval === 'apply_all') {
    return t('routines.policy.applyAllSummary', 'Applies every answer right away. Not recommended.')
  }
  return t('routines.policy.reportsOnly', 'Reports only. This routine cannot change your data without you.')
}

export function approvalLabel(approval: RoutineApproval, t: TFunction): string {
  switch (approval) {
    case 'repeat_merchants':
      return t('routines.approval.repeat', 'File repeat merchants automatically')
    case 'apply_all':
      return t('routines.approval.applyAll', 'Apply every answer')
    default:
      return t('routines.approval.ask', 'Ask me first')
  }
}

/** "After Copper Bank sync" style source for a run row. */
export function triggerSourceLabel(trigger: RoutineRunSummary['trigger'], t: TFunction): string {
  switch (trigger) {
    case 'manual':
      return t('routines.triggerSource.manual', 'After Run now')
    case 'event':
      return t('routines.triggerSource.event', 'After a workspace event')
    default:
      return t('routines.triggerSource.schedule', 'On schedule')
  }
}
