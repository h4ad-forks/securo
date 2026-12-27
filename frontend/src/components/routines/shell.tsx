import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Home,
  Inbox,
  Play,
  Plus,
  Search,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react'
import type { AgentRoutine } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { describeTriggerShort, triggerKind } from '@/lib/routine-schedule'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip } from '@/components/assistant/status-chip'
import { Hint } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import { ShellLogo } from '@/components/shell-logo'
import { whenDate } from '@/components/routines/format'
import { cn } from '@/lib/utils'

export function RoutinesShell({
  rail,
  mobileNav,
  center,
  inspector,
  variant = 'standard',
}: {
  rail: ReactNode
  mobileNav?: ReactNode
  center: ReactNode
  inspector: ReactNode
  variant?: 'standard' | 'builder' | 'no-inspector'
}) {
  const columns =
    variant === 'builder'
      ? 'lg:grid-cols-[288px_minmax(0,1fr)_336px]'
      : variant === 'no-inspector'
        ? 'lg:grid-cols-[284px_minmax(0,1fr)]'
        : 'lg:grid-cols-[284px_minmax(0,1fr)_316px]'
  return (
    <div
      className={cn(
        'flex min-h-dvh w-full min-w-0 flex-col overflow-x-clip bg-background text-foreground lg:grid lg:h-dvh lg:overflow-hidden',
        columns,
      )}
      data-testid="routines-shell"
    >
      {rail}
      <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
        {mobileNav}
        <main className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-hidden">{center}</main>
      </div>
      {inspector}
    </div>
  )
}

export function PaneHead({
  crumbs,
  actions,
}: {
  crumbs: { label: string; to?: string }[]
  actions?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center gap-2 border-b border-border bg-background/90 px-3 backdrop-blur lg:px-5">
      <nav
        aria-label={t('routines.breadcrumb', 'Breadcrumb')}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-muted-foreground"
      >
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1
          return (
            <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {index > 0 ? (
                <span aria-hidden="true" className="shrink-0 text-muted-foreground/55">
                  /
                </span>
              ) : null}
              {crumb.to && !last ? (
                <Link
                  to={crumb.to}
                  className="shrink-0 rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {crumb.label}
                </Link>
              ) : last ? (
                <b className="min-w-0 truncate font-medium text-foreground" aria-current="page">
                  {crumb.label}
                </b>
              ) : (
                <span className="shrink-0 truncate">{crumb.label}</span>
              )}
            </span>
          )
        })}
      </nav>
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </header>
  )
}

export function PaneScroll({
  children,
  className,
  innerClassName,
}: {
  children: ReactNode
  className?: string
  innerClassName?: string
}) {
  return (
    <div
      className={cn(
        'min-w-0 flex-1 overflow-x-hidden px-4 py-5 pb-16 md:px-6 lg:min-h-0 lg:overflow-y-auto',
        className,
      )}
    >
      <div className={cn('mx-auto flex w-full max-w-[920px] min-w-0 flex-col gap-5', innerClassName)}>
        {children}
      </div>
    </div>
  )
}

export function Inspector({
  label,
  children,
  testId,
}: {
  label?: string
  children?: ReactNode
  testId?: string
}) {
  return (
    <aside
      aria-label={label}
      data-testid={testId}
      className="flex min-w-0 flex-col border-t border-border bg-card lg:min-h-0 lg:overflow-hidden lg:border-s lg:border-t-0"
    >
      <div className="min-w-0 flex-1 px-2.5 py-3 pb-6 lg:overflow-y-auto">{children}</div>
    </aside>
  )
}

export function InspectorCard({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[14px] border border-border bg-card [&_a]:no-underline">
      {children}
    </div>
  )
}

export function InspectorSection({
  label,
  right,
  children,
  className,
}: {
  label?: ReactNode
  right?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('border-b border-border px-3.5 py-3 last:border-b-0', className)}>
      {label || right ? (
        <div className="flex items-center justify-between gap-2 px-0.5 pb-2">
          {label ? (
            <h2 className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted-foreground">{label}</h2>
          ) : (
            <span />
          )}
          {right}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function InspectorKv({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-0.5 py-[3px] text-[12.5px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-end text-muted-foreground/90">{children}</span>
    </div>
  )
}

export function InspectorNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('px-0.5 text-[11.5px] leading-relaxed text-muted-foreground', className)}>{children}</p>
  )
}

export function InspectorAgent({
  agent,
  sub,
  tag,
}: {
  agent: Parameters<typeof AgentMark>[0]['agent']
  sub?: ReactNode
  tag?: ReactNode
}) {
  const { t } = useTranslation()
  if (!agent) return null
  return (
    <div className="flex items-center gap-2.5 px-0.5 py-0.5">
      <AgentMark agent={agent} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium leading-tight text-foreground">
          {agentLabel(agent, t)}
        </div>
        {sub ? <div className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{sub}</div> : null}
      </div>
      {tag}
    </div>
  )
}

export function InspectorLink({
  to,
  icon,
  children,
  right,
  onClick,
  tone = 'neutral',
}: {
  to?: string
  icon: ReactNode
  children: ReactNode
  right?: ReactNode
  onClick?: () => void
  tone?: 'neutral' | 'warn' | 'danger'
}) {
  const className = cn(
    'flex w-full items-center gap-2 rounded-lg px-0.5 py-1.5 text-start text-[12.5px] transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    tone === 'warn'
      ? 'text-amber-800 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200'
      : tone === 'danger'
        ? 'text-rose-700 hover:text-rose-800 dark:text-rose-300'
        : 'text-muted-foreground hover:text-foreground',
  )
  const iconClass =
    tone === 'warn'
      ? 'text-amber-600 dark:text-amber-400'
      : tone === 'danger'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-muted-foreground'
  const content = (
    <>
      <span className={cn('inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-4', iconClass)} aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      {right !== undefined ? (
        <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{right}</span>
      ) : null}
    </>
  )
  if (to) {
    return (
      <Link to={to} className={className}>
        {content}
      </Link>
    )
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  )
}

export function InspectorPolicy({ children }: { children: ReactNode }) {
  return (
    <div className="mt-2 flex items-start gap-2 rounded-[10px] border border-border bg-background px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}

export function BrandRow({ workspaceName }: { workspaceName: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex h-[52px] shrink-0 items-center gap-2 px-3.5">
      <span
        aria-hidden="true"
        className="grid size-[25px] shrink-0 place-items-center rounded-[7px] bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
      >
        <ShellLogo size={15} />
      </span>
      <span className="text-sm font-semibold tracking-tight">{t('app.name', 'Securo')}</span>
      <Link
        to="/"
        aria-label={t('routines.workspacePill', { name: workspaceName, defaultValue: 'Workspace: {{name}}' })}
        className="ms-auto inline-flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden="true"
          className="grid size-[17px] shrink-0 place-items-center rounded-[5px] bg-muted text-[9.5px] font-semibold text-muted-foreground"
        >
          {(workspaceName.trim().charAt(0) || '?').toUpperCase()}
        </span>
        <span className="max-w-[7.5rem] truncate">{workspaceName}</span>
        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
      </Link>
    </div>
  )
}

function railDotClass(routine: AgentRoutine, selected: boolean): string {
  if (routine.last_run?.status === 'running' || routine.last_run?.status === 'queued') return 'bg-sky-500'
  if (routine.last_run?.status === 'failed') return 'bg-rose-500'
  if (selected) return 'bg-primary'
  return routine.active ? 'bg-emerald-500' : 'bg-muted-foreground/70'
}

function routineTriggerIcon(routine: AgentRoutine) {
  const kind = triggerKind(routine.trigger)
  if (kind === 'event') return Zap
  if (kind === 'manual') return Play
  return Calendar
}

function WaitingCount({ routine, count }: { routine: AgentRoutine; count: number }) {
  const { t } = useTranslation()
  if (count <= 0) return null
  const label = t('routines.waitingInInboxAria', {
    count,
    name: routine.name,
    defaultValue: '{{count}} waiting in Inbox from {{name}}',
  })
  return (
    <span
      aria-label={label}
      className="ms-auto inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 text-[10.5px] font-medium tabular-nums text-amber-800 dark:text-amber-300"
    >
      <Inbox className="size-2.5" aria-hidden="true" />
      {count}
    </span>
  )
}

export function RoutineRail({
  workspaceName,
  routines,
  waitingByRoutine,
  totalWaiting,
  agentsCount,
  selectedRoutineId,
  overviewActive = false,
  canWrite = true,
  newHref = '/routines/new',
  overviewHref = '/routines',
}: {
  workspaceName: string
  routines: AgentRoutine[]
  waitingByRoutine: Record<string, number>
  totalWaiting: number
  agentsCount?: number
  selectedRoutineId?: string | null
  overviewActive?: boolean
  canWrite?: boolean
  newHref?: string
  overviewHref?: string
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const activeRoutines = routines.filter((r) => r.active)
  const pausedRoutines = routines.filter((r) => !r.active)
  const matches = (r: AgentRoutine) =>
    !q ||
    r.name.toLowerCase().includes(q) ||
    r.instructions.toLowerCase().includes(q) ||
    describeTriggerShort(r.trigger, r.schedule, t, lang).toLowerCase().includes(q)
  const filteredActive = activeRoutines.filter(matches)
  const filteredPaused = pausedRoutines.filter(matches)
  const searchLabel = t('routines.search', 'Search routines')
  const newLabel = t('routines.new', 'New routine')

  return (
    <aside
      aria-label={t('routines.railAria', 'Routines navigation')}
      className="flex max-h-[45dvh] shrink-0 flex-col overflow-y-auto border-b border-border bg-card lg:max-h-none lg:min-h-0 lg:overflow-hidden lg:border-b-0 lg:border-e"
    >
      <BrandRow workspaceName={workspaceName} />
      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2.5">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={searchLabel}
            placeholder={searchLabel}
            className="h-9 rounded-[10px] border-transparent bg-muted/60 ps-8 text-[13px] shadow-none focus-visible:bg-card"
          />
        </div>
        {canWrite ? (
          <Hint label={newLabel}>
            <Link
              to={newHref}
              aria-label={newLabel}
              className="inline-grid size-9 shrink-0 place-items-center rounded-[10px] border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-4" aria-hidden="true" />
            </Link>
          </Hint>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-0 pb-3 max-lg:overflow-visible">
        <Link
          to={overviewHref}
          aria-current={overviewActive ? 'page' : undefined}
          className={cn(
            'mx-2 mb-0.5 flex w-[calc(100%-1rem)] flex-col gap-1 rounded-[11px] border px-2.5 py-2 text-start transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            overviewActive ? 'border-border bg-card' : 'border-transparent',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span
              className={cn(
                'truncate text-[13px] font-medium',
                overviewActive ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {t('routines.overview', 'Overview')}
            </span>
            {routines.length > 0 ? (
              <span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
                {t('routines.activeCountCompact', {
                  count: activeRoutines.length,
                  defaultValue: '{{count}} active',
                })}
              </span>
            ) : null}
          </span>
        </Link>

        {filteredActive.length > 0 ? (
          <section className="mt-3 first:mt-0.5">
            <div className="flex h-7 items-center gap-1.5 px-3.5 text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground">
              <span>{t('routines.active', 'Active')}</span>
              <span className="tabular-nums">{filteredActive.length}</span>
            </div>
            <div className="mx-3.5 mb-1 h-px bg-border" />
            {filteredActive.map((routine) => {
              const selected = routine.id === selectedRoutineId
              const TriggerIcon = routineTriggerIcon(routine)
              return (
                <Link
                  key={routine.id}
                  to={`/routines/${routine.id}`}
                  aria-current={selected ? 'page' : undefined}
                  data-testid={`rail-routine-${routine.id}`}
                  className={cn(
                    'mx-2 mb-0.5 flex w-[calc(100%-1rem)] flex-col gap-1 rounded-[11px] border px-2.5 py-2 text-start transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected ? 'border-border bg-card' : 'border-transparent',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={cn('size-[7px] shrink-0 rounded-[2px]', railDotClass(routine, selected))}
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        'truncate text-[13px] font-medium leading-snug',
                        selected ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {routine.name}
                    </span>
                    <WaitingCount routine={routine} count={waitingByRoutine[routine.id] ?? 0} />
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 ps-[13px] text-[11.5px] text-muted-foreground">
                    <TriggerIcon className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {describeTriggerShort(routine.trigger, routine.schedule, t, lang)}
                    </span>
                  </span>
                </Link>
              )
            })}
          </section>
        ) : null}

        {filteredPaused.length > 0 ? (
          <section className="mt-3">
            <div className="flex h-7 items-center gap-1.5 px-3.5 text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground">
              <span>{t('routines.paused', 'Paused')}</span>
              <span className="tabular-nums">{filteredPaused.length}</span>
            </div>
            <div className="mx-3.5 mb-1 h-px bg-border" />
            {filteredPaused.map((routine) => {
              const selected = routine.id === selectedRoutineId
              const failed = routine.last_run?.status === 'failed'
              return (
                <Link
                  key={routine.id}
                  to={`/routines/${routine.id}`}
                  aria-current={selected ? 'page' : undefined}
                  data-testid={`rail-routine-${routine.id}`}
                  className={cn(
                    'mx-2 mb-0.5 flex w-[calc(100%-1rem)] flex-col gap-1 rounded-[11px] border px-2.5 py-2 text-start transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected ? 'border-border bg-card' : 'border-transparent',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={cn('size-[7px] shrink-0 rounded-[2px]', railDotClass(routine, selected))}
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        'truncate text-[13px] font-medium leading-snug',
                        selected ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {routine.name}
                    </span>
                    <WaitingCount routine={routine} count={waitingByRoutine[routine.id] ?? 0} />
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 ps-[13px] text-[11.5px]">
                    {failed ? (
                      <span className="truncate text-rose-700 dark:text-rose-300">
                        {t('routines.failedOn', {
                          when: whenDate(routine.last_run?.finished_at ?? routine.last_run?.created_at, lang),
                          defaultValue: 'Failed {{when}}',
                        })}
                      </span>
                    ) : (
                      <span className="truncate text-muted-foreground">
                        {describeTriggerShort(routine.trigger, routine.schedule, t, lang)}
                      </span>
                    )}
                  </span>
                </Link>
              )
            })}
          </section>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col gap-0.5 border-t border-border px-2 pb-2 pt-1.5">
        <Link
          to="/inbox"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Inbox className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{t('nav.inbox', 'Inbox')}</span>
          {totalWaiting > 0 ? (
            <span className="ms-auto inline-flex h-5 items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 text-[11px] font-medium tabular-nums text-amber-800 dark:text-amber-300">
              {totalWaiting}
            </span>
          ) : (
            <span className="ms-auto text-[11px] tabular-nums text-muted-foreground">0</span>
          )}
        </Link>
        <Link
          to="/agents"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Users className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{t('routines.links.agents', 'Agents')}</span>
          {agentsCount !== undefined ? (
            <span className="ms-auto text-[11px] tabular-nums text-muted-foreground">{agentsCount}</span>
          ) : null}
        </Link>
        <Link
          to="/assistant"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Sparkles className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{t('nav.assistant', 'Assistant')}</span>
        </Link>
        <hr className="mx-1 my-1 border-border" />
        <Link
          to="/"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Home className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{t('routines.links.backToSecuro', 'Back to Securo')}</span>
        </Link>
      </div>
    </aside>
  )
}

/** A compact status chip for a routine in the rail/header. */
export function RoutineChip({
  tone,
  spinning,
  children,
}: {
  tone: 'ok' | 'warn' | 'danger' | 'run' | 'neutral' | 'primary'
  spinning?: boolean
  children: ReactNode
}) {
  return (
    <StatusChip tone={tone} dot={!spinning} spinning={spinning} data-testid="routine-status-chip">
      {children}
    </StatusChip>
  )
}

export function ChevronRightIcon() {
  return <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
}

export function ArrowRightIcon() {
  return <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
}
