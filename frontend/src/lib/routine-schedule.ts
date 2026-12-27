import type { TFunction } from 'i18next'
import type { RoutineSchedule, RoutineTrigger } from '@/lib/api'

/** Monday first, as the server counts them (0 = Monday). */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const

/** The workspace events a routine can listen for, in the order the builder offers them. */
export const ROUTINE_EVENTS = ['transactions_arrived', 'budget_80', 'month_closed'] as const
export type RoutineEvent = (typeof ROUTINE_EVENTS)[number]

/** A weekday's short name in the UI language (0 = Monday). */
export function weekdayName(day: number, lang: string, style: 'short' | 'long' = 'short'): string {
  // 2024-01-01 was a Monday.
  return new Intl.DateTimeFormat(lang, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + day)))
}

/** "Every day at 08:00", in the UI language. Null for event and manual routines. */
export function describeSchedule(rule: RoutineSchedule | null | undefined, t: TFunction, lang: string): string {
  if (!rule) return ''
  switch (rule.frequency) {
    case 'hourly':
      return t('agents.routines.schedule.hourly', { count: rule.every, defaultValue: 'Every {{count}} h' })
    case 'daily':
      return t('agents.routines.schedule.daily', { time: rule.time, defaultValue: 'Every day at {{time}}' })
    case 'weekly': {
      if (rule.weekdays.length === 5 && rule.weekdays.every((d) => d < 5)) {
        return t('agents.routines.schedule.weekdays', { time: rule.time, defaultValue: 'Every weekday at {{time}}' })
      }
      const days = rule.weekdays.map((d) => weekdayName(d, lang)).join(', ')
      return t('agents.routines.schedule.weekly', { days, time: rule.time, defaultValue: 'Every week ({{days}}) at {{time}}' })
    }
    case 'monthly':
      return t('agents.routines.schedule.monthly', {
        day: rule.day,
        time: rule.time,
        defaultValue: 'Every month on day {{day}} at {{time}}',
      })
    case 'once': {
      const when = new Date(rule.at)
      const text = Number.isNaN(when.getTime())
        ? rule.at
        : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(when)
      return t('agents.routines.schedule.once', { when: text, defaultValue: 'Once, {{when}}' })
    }
    default:
      return ''
  }
}

/** A short schedule line for the routine rail: "Day 25 · 09:00", "Mon, Thu · 08:00". */
export function describeScheduleShort(rule: RoutineSchedule | null | undefined, t: TFunction, lang: string): string {
  if (!rule) return ''
  switch (rule.frequency) {
    case 'hourly':
      return t('routines.scheduleShort.hourly', { count: rule.every, defaultValue: 'Every {{count}} h' })
    case 'daily':
      return t('routines.scheduleShort.daily', { time: rule.time, defaultValue: 'Every day · {{time}}' })
    case 'weekly': {
      if (rule.weekdays.length === 5 && rule.weekdays.every((d) => d < 5)) {
        return t('routines.scheduleShort.weekdays', { time: rule.time, defaultValue: 'Weekdays · {{time}}' })
      }
      const days = rule.weekdays.map((d) => weekdayName(d, lang)).join(', ')
      return t('routines.scheduleShort.weekly', { days, time: rule.time, defaultValue: '{{days}} · {{time}}' })
    }
    case 'monthly':
      return t('routines.scheduleShort.monthly', { day: rule.day, time: rule.time, defaultValue: 'Day {{day}} · {{time}}' })
    case 'once': {
      const when = new Date(rule.at)
      const text = Number.isNaN(when.getTime())
        ? rule.at
        : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(when)
      return t('routines.scheduleShort.once', { when: text, defaultValue: 'Once · {{when}}' })
    }
    default:
      return ''
  }
}

/** The name of a workspace event in the person's words. */
export function eventLabel(event: string | null | undefined, t: TFunction): string {
  switch (event) {
    case 'transactions_arrived':
      return t('routines.events.transactionsArrived', 'When transactions arrive')
    case 'budget_80':
      return t('routines.events.budget80', 'When a budget crosses 80%')
    case 'month_closed':
      return t('routines.events.monthClosed', 'When a month closes')
    default:
      return t('routines.events.transactionsArrived', 'When transactions arrive')
  }
}

/** The helper sentence under an event trigger. */
export function eventHint(event: string | null | undefined, t: TFunction, tz?: string): string {
  switch (event) {
    case 'budget_80':
      return t('routines.eventHints.budget80', {
        tz: tz ?? 'UTC',
        defaultValue: 'Runs when a budget crosses 80% of its limit, in workspace time ({{tz}}).',
      })
    case 'month_closed':
      return t('routines.eventHints.monthClosed', {
        tz: tz ?? 'UTC',
        defaultValue: 'Runs when a month closes, in workspace time ({{tz}}).',
      })
    default:
      return t('routines.eventHints.transactionsArrived', {
        tz: tz ?? 'UTC',
        defaultValue: 'Runs about a minute after a sync or import, in workspace time ({{tz}}).',
      })
  }
}

/** The event a trigger carries, if it is an event trigger. */
export function triggerEvent(trigger: RoutineTrigger | null | undefined): string | null {
  return trigger?.kind === 'event' ? trigger.event : null
}

/** The trigger's kind, defaulting to a schedule for old rows that predate triggers. */
export function triggerKind(trigger: RoutineTrigger | null | undefined): RoutineTrigger['kind'] {
  return trigger?.kind ?? 'schedule'
}

/** Why the routine runs, in words: schedule, event or manual. */
export function describeTrigger(
  trigger: RoutineTrigger | null | undefined,
  schedule: RoutineSchedule | null | undefined,
  t: TFunction,
  lang: string,
): string {
  const kind = triggerKind(trigger)
  if (kind === 'event') return eventLabel(triggerEvent(trigger), t)
  if (kind === 'manual') return t('routines.trigger.manualOnly', 'Manual only')
  return describeSchedule(schedule, t, lang) || t('routines.trigger.schedule', 'Schedule')
}

/** A short trigger line for the routine rail and compact lists. */
export function describeTriggerShort(
  trigger: RoutineTrigger | null | undefined,
  schedule: RoutineSchedule | null | undefined,
  t: TFunction,
  lang: string,
): string {
  const kind = triggerKind(trigger)
  if (kind === 'event') {
    switch (triggerEvent(trigger)) {
      case 'budget_80':
        return t('routines.triggerShort.budget80', 'When a budget crosses 80%')
      case 'month_closed':
        return t('routines.triggerShort.monthClosed', 'When a month closes')
      default:
        return t('routines.triggerShort.transactionsArrived', 'After sync or import')
    }
  }
  if (kind === 'manual') return t('routines.trigger.manualOnly', 'Manual only')
  return describeScheduleShort(schedule, t, lang) || t('routines.trigger.schedule', 'Schedule')
}

/** The trigger kind in one word: Event, Schedule or Manual. */
export function triggerKindLabel(trigger: RoutineTrigger | null | undefined, t: TFunction): string {
  switch (triggerKind(trigger)) {
    case 'event':
      return t('routines.trigger.kindEvent', 'Event')
    case 'manual':
      return t('routines.trigger.kindManual', 'Manual')
    default:
      return t('routines.trigger.kindSchedule', 'Schedule')
  }
}
