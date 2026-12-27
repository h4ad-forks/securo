import type { RoutineApproval, RoutineKind, RoutineSchedule, RoutineTrigger } from '@/lib/api'

export type RoutineTemplateKey = 'categorize' | 'monthly-review' | 'subscription-audit' | 'budget-watch' | 'custom'

export type TemplateIconKey = 'zap' | 'calendar' | 'repeat' | 'gauge' | 'plus'

export interface RoutineTemplate {
  key: RoutineTemplateKey
  /** English copy; pages ask i18n first and fall back to these. */
  name: string
  nameKey: string
  sub: string
  subKey: string
  shortSub: string
  shortSubKey: string
  icon: TemplateIconKey
  kind: RoutineKind
  trigger: RoutineTrigger
  schedule: RoutineSchedule | null
  approval: RoutineApproval
  instructions: string
  instructionsKey: string
}

const CATEGORIZE_INSTRUCTIONS =
  'Sort new transactions into categories. File repeat merchants you already filed before automatically, and send new or unsure merchants to Inbox.'

export const ROUTINE_TEMPLATES: RoutineTemplate[] = [
  {
    key: 'categorize',
    name: 'Categorize new transactions',
    nameKey: 'routines.templates.categorize.name',
    sub: 'After sync or import · Inbox for new merchants',
    subKey: 'routines.templates.categorize.sub',
    shortSub: 'When transactions arrive',
    shortSubKey: 'routines.templates.categorize.shortSub',
    icon: 'zap',
    kind: 'categorize_transactions',
    trigger: { kind: 'event', event: 'transactions_arrived' },
    schedule: null,
    approval: 'repeat_merchants',
    instructions: CATEGORIZE_INSTRUCTIONS,
    instructionsKey: 'routines.templates.categorize.instructions',
  },
  {
    key: 'monthly-review',
    name: 'Monthly spending review',
    nameKey: 'routines.templates.monthlyReview.name',
    sub: 'Day 25 of every month · 09:00',
    subKey: 'routines.templates.monthlyReview.sub',
    shortSub: 'Day 25 · 09:00',
    shortSubKey: 'routines.templates.monthlyReview.shortSub',
    icon: 'calendar',
    kind: 'agent',
    trigger: { kind: 'schedule' },
    schedule: { frequency: 'monthly', day: 25, time: '09:00' },
    approval: 'ask',
    instructions: "Read the month's spending, compare it with your budgets, and report where it went over.",
    instructionsKey: 'routines.templates.monthlyReview.instructions',
  },
  {
    key: 'subscription-audit',
    name: 'Weekly subscription audit',
    nameKey: 'routines.templates.subscriptionAudit.name',
    sub: 'Every Monday · 08:00',
    subKey: 'routines.templates.subscriptionAudit.sub',
    shortSub: 'Mon · 08:00',
    shortSubKey: 'routines.templates.subscriptionAudit.shortSub',
    icon: 'repeat',
    kind: 'agent',
    trigger: { kind: 'schedule' },
    schedule: { frequency: 'weekly', weekdays: [0], time: '08:00' },
    approval: 'ask',
    instructions: 'List every recurring subscription and what each one costs. Reports only, changes nothing.',
    instructionsKey: 'routines.templates.subscriptionAudit.instructions',
  },
  {
    key: 'budget-watch',
    name: 'Budget watch',
    nameKey: 'routines.templates.budgetWatch.name',
    sub: 'Mondays and Thursdays · 08:00',
    subKey: 'routines.templates.budgetWatch.sub',
    shortSub: 'Mon, Thu · 08:00',
    shortSubKey: 'routines.templates.budgetWatch.shortSub',
    icon: 'gauge',
    kind: 'agent',
    trigger: { kind: 'schedule' },
    schedule: { frequency: 'weekly', weekdays: [0, 3], time: '08:00' },
    approval: 'ask',
    instructions: 'Check whether any budget is close to its limit and propose a change when you may go over.',
    instructionsKey: 'routines.templates.budgetWatch.instructions',
  },
  {
    key: 'custom',
    name: 'Custom routine',
    nameKey: 'routines.templates.custom.name',
    sub: 'Start from a blank map',
    subKey: 'routines.templates.custom.sub',
    shortSub: 'Manual only',
    shortSubKey: 'routines.templates.custom.shortSub',
    icon: 'plus',
    kind: 'agent',
    trigger: { kind: 'manual' },
    schedule: null,
    approval: 'ask',
    instructions: '',
    instructionsKey: 'routines.templates.custom.instructions',
  },
]

export const TEMPLATE_BY_KEY: Record<RoutineTemplateKey, RoutineTemplate> = Object.fromEntries(
  ROUTINE_TEMPLATES.map((tpl) => [tpl.key, tpl]),
) as Record<RoutineTemplateKey, RoutineTemplate>

/** Resolve a template query parameter; anything unknown is null. */
export function templateFromKey(raw: string | null | undefined): RoutineTemplate | null {
  if (!raw) return null
  return (TEMPLATE_BY_KEY as Record<string, RoutineTemplate>)[raw] ?? null
}

export const DEFAULT_SCHEDULE: RoutineSchedule = { frequency: 'daily', time: '08:00' }
