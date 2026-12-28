import type { TFunction } from 'i18next'
import type { AgentConversation } from '@/lib/api'
import { railBucket, type RailBucket } from '@/components/assistant/format'

export const LIFECYCLE = 'agents.workspace.lifecycle'
export const INDEFINITE_SNOOZE = '9999-12-31T23:59:59.000Z'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const emptyThreadLifecycle = {
  settled_override: null,
  settled_at: null,
  unsettled_at: null,
  snoozed_until: null,
  snoozed_at: null,
  last_snooze_wake_at: null,
  archived_at: null,
  pinned_at: null,
  auto_settle_disabled_at: null,
  latest_pending_proposal_at: null,
}

export type LifecycleStatus = 'working' | 'needsYou' | 'snoozed' | 'settled' | 'archived' | 'pinned'
export type ThreadShelf = LifecycleStatus | RailBucket

export function effectiveSnooze(thread: AgentConversation, now: number): string | null {
  const wake = thread.snoozed_until
  if (!wake || Date.parse(wake) <= now) return null
  const pending = thread.latest_pending_proposal_at
  return pending && thread.snoozed_at && Date.parse(pending) > Date.parse(thread.snoozed_at)
    ? null
    : wake
}

export function isSettled(thread: AgentConversation): boolean {
  return thread.settled_override === 'settled' ||
    (thread.settled_override !== 'active' && !!thread.settled_at)
}

export function threadShelf(thread: AgentConversation, working: boolean, now = new Date()): ThreadShelf {
  if (thread.archived_at) return 'archived'
  if (working) return 'working'
  if (thread.pinned_at) return 'pinned'
  const snoozed = effectiveSnooze(thread, now.getTime())
  if (thread.latest_pending_proposal_at && !snoozed) return 'needsYou'
  if (snoozed) return 'snoozed'
  if (isSettled(thread)) return 'settled'
  return railBucket(thread.updated_at, now)
}

/** The lifecycle cue a pinned row keeps, so pinning never hides waiting work. */
export function pinnedThreadStatus(thread: AgentConversation, now = new Date()): LifecycleStatus | null {
  const snoozed = effectiveSnooze(thread, now.getTime())
  if (thread.latest_pending_proposal_at && !snoozed) return 'needsYou'
  if (snoozed) return 'snoozed'
  if (isSettled(thread)) return 'settled'
  return null
}

/** The status a row shows beneath its title; pinned keeps its underlying state or reads Pinned. */
export function threadCueStatus(
  thread: AgentConversation,
  shelf: ThreadShelf,
  now = new Date(),
): LifecycleStatus | null {
  if (shelf === 'pinned') return pinnedThreadStatus(thread, now) ?? 'pinned'
  return isLifecycleStatus(shelf) ? shelf : null
}

export function isLifecycleStatus(shelf: ThreadShelf): shelf is LifecycleStatus {
  return shelf !== 'today' && shelf !== 'yesterday' && shelf !== 'earlier'
}

export function threadShelfLabel(shelf: ThreadShelf, t: TFunction): string {
  return shelf === 'working' || !isLifecycleStatus(shelf)
    ? t(`agents.workspace.rail.${shelf}`)
    : t(`${LIFECYCLE}.${shelf}`)
}

export function threadReadInterval(threads: AgentConversation[] | undefined, now = Date.now()): number {
  // A refresh at the next wake lets the server persist it. A periodic read also
  // picks up idle settlements and proposals from another client.
  let delay = MINUTE
  for (const thread of threads ?? []) {
    if (thread.archived_at) continue
    const snoozedUntil = effectiveSnooze(thread, now)
    if (snoozedUntil) delay = Math.min(delay, Math.max(1_000, Date.parse(snoozedUntil) - now))
  }
  return delay
}

export function snoozeWakeLabel(wake: string, locale: string | undefined, t: TFunction): { short: string; full: string } {
  const at = new Date(wake)
  if (at.getUTCFullYear() === 9999) return { short: '∞', full: t(`${LIFECYCLE}.wakeIndefinitely`) }
  const short = new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(at)
  const dateTime = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(at)
  return { short, full: t(`${LIFECYCLE}.wakeAt`, { time: dateTime }) }
}

const presetKeys = ['oneHour', 'threeHours', 'thisEvening', 'tomorrow', 'nextWeek'] as const
export type SnoozePreset = typeof presetKeys[number]
type Preset = SnoozePreset

function presetTimes(now: Date): Record<Preset, Date> {
  const evening = new Date(now)
  evening.setHours(18, 0, 0, 0)
  const tomorrow = new Date(evening)
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(9)
  const monday = new Date(evening)
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7))
  monday.setHours(9)
  return {
    oneHour: new Date(now.getTime() + HOUR),
    threeHours: new Date(now.getTime() + 3 * HOUR),
    thisEvening: evening,
    tomorrow,
    nextWeek: monday,
  }
}

export function snoozePresetTime(key: Preset, now: Date): string | null {
  const time = presetTimes(now)[key]
  return time > now ? time.toISOString() : null
}

/** Exact localized wake time beside a preset label, e.g. `Tomorrow · 9:00 AM`. */
export function snoozePresetDetail(key: Preset, now: Date, locale?: string): string | null {
  const time = presetTimes(now)[key]
  if (!(time > now)) return null
  const sameDay = time.getFullYear() === now.getFullYear() &&
    time.getMonth() === now.getMonth() &&
    time.getDate() === now.getDate()
  const options: Intl.DateTimeFormatOptions = sameDay
    ? { hour: 'numeric', minute: '2-digit' }
    : { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
  return new Intl.DateTimeFormat(locale, options).format(time)
}

export function snoozePresets(now: Date): Preset[] {
  const times = presetTimes(now)
  const minutes = new Set<number>()
  return [...presetKeys].sort((a, b) => times[a].getTime() - times[b].getTime()).filter((key) => {
    if (times[key] <= now) return false
    const minute = Math.floor(times[key].getTime() / MINUTE)
    if (minutes.has(minute)) return false
    minutes.add(minute)
    return true
  })
}

const unitMs = { minutes: MINUTE, hours: HOUR, days: DAY }
export type SnoozeUnit = keyof typeof unitMs
export type CustomSnooze =
  | { mode: 'duration'; amount: string; unit: SnoozeUnit }
  | { mode: 'dateTime'; date: string; time: string }

export function customSnoozeTime(input: CustomSnooze, now: Date):
  { wake: string } | { error: 'invalidDuration' | 'invalidDateTime' | 'future' } {
  if (input.mode === 'duration') {
    const amount = input.amount.trim().replace(',', '.')
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(amount)) return { error: 'invalidDuration' }
    const wake = new Date(now.getTime() + Math.round(Number(amount) * unitMs[input.unit]))
    if (!(wake > now) || wake.getUTCFullYear() >= 9999) return { error: 'invalidDuration' }
    return { wake: wake.toISOString() }
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(`${input.date}T${input.time}`)
  if (!match) return { error: 'invalidDateTime' }
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const wake = new Date(year, month - 1, day, hour, minute)
  // Date would otherwise roll invalid calendar days or skipped clock times forward.
  if (year >= 9999 || wake.getFullYear() !== year || wake.getMonth() !== month - 1 ||
      wake.getDate() !== day || wake.getHours() !== hour || wake.getMinutes() !== minute) {
    return { error: 'invalidDateTime' }
  }
  return wake > now ? { wake: wake.toISOString() } : { error: 'future' }
}
