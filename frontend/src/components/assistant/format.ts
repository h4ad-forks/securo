import type { Agent, AgentMessage } from '@/lib/api'
import type { TFunction } from 'i18next'

/** A run's elapsed clock, as the Working header shows it: 0:12, 1:05. */
export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(safe / 60)
  const remainder = safe % 60
  return `${minutes}:${remainder.toString().padStart(2, '0')}`
}

/** A finished turn's duration: 12s, 1m 05s. */
export function formatWorkedDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  if (safe < 60) return `${safe}s`
  const minutes = Math.floor(safe / 60)
  const remainder = safe % 60
  return remainder ? `${minutes}m ${remainder.toString().padStart(2, '0')}s` : `${minutes}m`
}

/** Whole seconds between two ISO timestamps, or null when either is unreadable. */
export function secondsBetween(start: string | null | undefined, end: string | null | undefined): number | null {
  if (!start || !end) return null
  const a = new Date(start).getTime()
  const b = new Date(end).getTime()
  if (Number.isNaN(a) || Number.isNaN(b)) return null
  return Math.max(0, Math.round((b - a) / 1000))
}

/** The compact age a thread rail row carries: now, 12m, 2h, 1d, or a date. */
export function formatRailTime(iso: string, t: TFunction, now = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const diffMs = now.getTime() - date.getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return t('agents.workspace.time.now', { defaultValue: 'now' })
  if (minutes < 60) return t('agents.workspace.time.minutes', { count: minutes, defaultValue: `${minutes}m` })
  const hours = Math.floor(minutes / 60)
  if (hours < 24 && sameDay(date, now)) {
    return t('agents.workspace.time.hours', { count: hours, defaultValue: `${hours}h` })
  }
  const days = Math.max(0, Math.floor(diffMs / 86_400_000))
  if (days < 7) {
    if (days <= 1) return t('agents.workspace.time.day', { count: 1, defaultValue: '1d' })
    return t('agents.workspace.time.days', { count: days, defaultValue: `${days}d` })
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export type RailBucket = 'today' | 'yesterday' | 'earlier'

/** Which shelf a thread belongs in, from its last activity (updated_at). */
export function railBucket(iso: string, now = new Date()): RailBucket {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'earlier'
  if (sameDay(date, now)) return 'today'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(date, yesterday)) return 'yesterday'
  return 'earlier'
}

/** "Today, 21:14", "Yesterday, 09:02" or "24 Dec, 21:14". */
export function formatStartedAt(iso: string, locale: string, t: TFunction, now = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  let time = ''
  try {
    time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  } catch {
    time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  }
  if (sameDay(date, now)) {
    return `${t('agents.workspace.context.today', { defaultValue: 'Today' })}, ${time}`
  }
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(date, yesterday)) {
    return `${t('agents.workspace.context.yesterday', { defaultValue: 'Yesterday' })}, ${time}`
  }
  let day = ''
  try {
    day = date.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    })
  } catch {
    day = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  }
  return `${day}, ${time}`
}

/** The first of next month, as the usage reset hint names it. */
export function formatQuotaReset(locale: string, now = new Date()): string {
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  try {
    return next.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  } catch {
    return next.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }
}

/** The model name an agent actually talks to, or null when it is not shown. */
export function agentModelLabel(
  agent: Agent | null | undefined,
  connections?: { id: string; default_model: string | null }[],
): string | null {
  if (!agent || agent.is_managed) return null
  if (agent.model) return agent.model
  const connection = agent.connection_id ? connections?.find((c) => c.id === agent.connection_id) : undefined
  if (connection?.default_model) return connection.default_model
  if (agent.provider) return agent.provider
  return null
}

/** The AI provider's display name for the agent, when known. */
export function agentProviderLabel(
  agent: Agent | null | undefined,
  connections?: { id: string; name: string }[],
): string | null {
  if (!agent) return null
  if (agent.connection_id) {
    const connection = connections?.find((c) => c.id === agent.connection_id)
    if (connection) return connection.name
  }
  return agent.provider || null
}

/** Whole seconds a finished assistant turn took, from the persisted turn
 *  timing when the server stored it, else from the question to its last message. */
export function turnDurationSeconds(question: AgentMessage | undefined, messages: AgentMessage[]): number | null {
  const persisted = question?.turn_duration_ms
  if (typeof persisted === 'number' && Number.isFinite(persisted)) {
    return Math.max(0, Math.round(persisted / 1000))
  }
  if (messages.length === 0) return null
  const first = question?.created_at ?? messages[0].created_at
  const last = messages[messages.length - 1].created_at
  return secondsBetween(first, last)
}

export function isAbort(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError'
}

export function isNotFound(err: unknown): boolean {
  return (err as { response?: { status?: number } } | null)?.response?.status === 404
}
