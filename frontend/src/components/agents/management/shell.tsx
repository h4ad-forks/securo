import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Clock,
  MessageSquare,
  Plug,
  User,
  Users,
  Wrench,
} from 'lucide-react'
import { ShellLogo } from '@/components/shell-logo'
import type { Agent } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AgentMark } from './primitives'

export type ManagementSection = 'agents' | 'providers'
export type StudioTab = 'profile' | 'knowledge' | 'tools' | 'routines'

export interface BreadcrumbItem {
  label: string
  to?: string
}

interface ManagementFrameProps {
  rail: ReactNode
  breadcrumbs: BreadcrumbItem[]
  actions?: ReactNode
  contentMaxWidth?: number
  children: ReactNode
}

/**
 * The two-column settings frame shared by the agents directory, the agent
 * studio and the AI providers page: a 236px rail on the left, a 52px
 * breadcrumb header on top and a centred content column whose width the
 * page picks (980 for the directory, 760 for the studio, 1044 for providers).
 * On narrow screens the rail folds into a compact, horizontally scrollable
 * strip above the content.
 */
function ManagementFrame({ rail, breadcrumbs, actions, contentMaxWidth = 1044, children }: ManagementFrameProps) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground lg:grid lg:grid-cols-[236px_minmax(0,1fr)]">
      <aside
        aria-label={t('management.rail', 'Management')}
        className="flex shrink-0 flex-col border-b border-border bg-card lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-b-0 lg:border-e"
      >
        {rail}
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur md:px-7">
          <nav aria-label={t('management.breadcrumb', 'Breadcrumb')} className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
            {breadcrumbs.map((crumb, index) => {
              const last = index === breadcrumbs.length - 1
              return (
                <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-2">
                  {index > 0 && (
                    <span aria-hidden="true" className="text-muted-foreground/60">
                      /
                    </span>
                  )}
                  {crumb.to && !last ? (
                    <Link to={crumb.to} className="shrink-0 rounded-sm font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {crumb.label}
                    </Link>
                  ) : last ? (
                    <span aria-current="page" className="truncate font-medium text-foreground">
                      {crumb.label}
                    </span>
                  ) : (
                    <span className="truncate">{crumb.label}</span>
                  )}
                </span>
              )
            })}
          </nav>
          <div className="ms-auto flex shrink-0 items-center gap-2">{actions}</div>
        </header>
        <main className="min-w-0 flex-1">
          <div className="px-4 py-7 md:px-8">
            <div className="mx-auto w-full" style={{ maxWidth: contentMaxWidth }}>
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

function WorkspaceDot({ name, small = false }: { name: string; small?: boolean }) {
  const initial = (name.trim()[0] ?? 'W').toUpperCase()
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center rounded-md bg-muted font-semibold text-muted-foreground',
        small ? 'size-[17px] rounded-[5px] text-[9.5px]' : 'size-6 rounded-[7px] text-[10.5px]',
      )}
    >
      {initial}
    </span>
  )
}

function BrandRow({ workspaceName }: { workspaceName: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex h-[52px] shrink-0 items-center gap-2 px-3.5">
      <span aria-hidden="true" className="grid size-[25px] shrink-0 place-items-center rounded-[7px] bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
        <ShellLogo size={15} />
      </span>
      <span className="text-sm font-semibold tracking-tight">{t('app.name', 'Securo')}</span>
      <Link
        to="/"
        aria-label={t('management.workspacePill', 'Workspace: {{name}}', { name: workspaceName })}
        className="ms-auto inline-flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <WorkspaceDot name={workspaceName} small />
        <span className="hidden max-w-[110px] truncate sm:inline">{workspaceName}</span>
      </Link>
    </div>
  )
}

function RailFooter({ workspaceName }: { workspaceName: string }) {
  const { t } = useTranslation()
  return (
    <div className="mt-auto hidden border-t border-border px-2.5 pb-3 pt-2.5 lg:block">
      <Link
        to="/"
        className="flex items-center gap-2 rounded-[9px] px-2 py-1.5 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <WorkspaceDot name={workspaceName} />
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-xs font-medium">{workspaceName}</span>
          <span className="text-[11px] text-muted-foreground">{t('management.backToWorkspace', 'Back to workspace')}</span>
        </span>
        <ArrowUpRight aria-hidden="true" className="ms-auto size-3.5 text-muted-foreground" />
      </Link>
    </div>
  )
}

export interface ManagementShellProps {
  /** Which management destination is active in the rail. */
  active: ManagementSection
  /** Breadcrumb trail; the last item is the current page. */
  breadcrumbs: BreadcrumbItem[]
  /** Active workspace name shown in the brand pill and rail footer. */
  workspaceName?: string | null
  /** Extra top-bar actions shown before the Open Assistant link. */
  actions?: ReactNode
  /** Counts shown at the right of the Agents / AI providers rail links. */
  navCounts?: Partial<Record<ManagementSection, ReactNode>>
  /** Max width of the centred content column, in pixels. Defaults to 1044. */
  contentMaxWidth?: number
  children: ReactNode
}

/**
 * The shared management shell for the Agents directory, the Agent studio's
 * sibling pages and the AI providers page: brand + workspace pill, Back to
 * Assistant, the MANAGE rail (Agents / AI providers), the workspace link,
 * and a 52px breadcrumb header with Open Assistant.
 */
export function ManagementShell({
  active,
  breadcrumbs,
  workspaceName,
  actions,
  navCounts,
  contentMaxWidth = 1044,
  children,
}: ManagementShellProps) {
  const { t } = useTranslation()
  const workspace = workspaceName || t('management.workspaceFallback', 'Workspace')
  const navLink = (section: ManagementSection, icon: ReactNode, label: string, to: string) => {
    const isActive = active === section
    return (
      <Link
        to={to}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'flex h-9 shrink-0 items-center gap-2 rounded-lg px-2.5 text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-[34px]',
          isActive
            ? 'bg-muted text-foreground shadow-[inset_0_0_0_1px_var(--border)]'
            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
        )}
      >
        <span aria-hidden="true" className={cn('shrink-0', isActive ? 'text-foreground/80' : 'text-muted-foreground')}>
          {icon}
        </span>
        <span>{label}</span>
        {navCounts?.[section] !== undefined && (
          <span className="ms-auto text-[11.5px] font-medium tabular-nums text-muted-foreground">{navCounts[section]}</span>
        )}
      </Link>
    )
  }

  return (
    <ManagementFrame
      contentMaxWidth={contentMaxWidth}
      breadcrumbs={breadcrumbs}
      actions={
        <>
          {actions}
          <Link
            to="/assistant"
            className="inline-flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
          >
            {t('management.openAssistant', 'Open Assistant')}
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Link>
        </>
      }
      rail={
        <>
          <BrandRow workspaceName={workspace} />
          <div className="flex items-center gap-1 px-2.5 pb-2">
            <Link
              to="/assistant"
              className="flex h-11 flex-1 items-center gap-2 rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              {t('management.backToAssistant', 'Back to Assistant')}
            </Link>
          </div>
          <div className="px-2.5 pb-1.5">
            <div className="px-2 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
              {t('management.manage', 'Manage')}
            </div>
          </div>
          <nav
            aria-label={t('management.manage', 'Manage')}
            className="flex gap-0.5 overflow-x-auto px-2.5 [scrollbar-width:none] lg:flex-col [&::-webkit-scrollbar]:hidden"
          >
            {navLink('agents', <Users className="size-4" />, t('agents.title', 'Agents'), '/agents')}
            {navLink('providers', <Plug className="size-4" />, t('management.aiProviders', 'AI providers'), '/agents/providers')}
          </nav>
          <RailFooter workspaceName={workspace} />
        </>
      }
    >
      {children}
    </ManagementFrame>
  )
}

export interface StudioShellProps {
  agent: Agent
  /** Secondary line under the agent name, e.g. "Default agent · OpenAI". */
  providerSubline: string
  activeTab: StudioTab
  /** File count shown beside Knowledge & memory. */
  knowledgeCount?: number
  /** Enabled/total summary shown beside Tools, e.g. "11 of 14". */
  toolsSummary?: string
  /** Routine count shown beside Routines. */
  routinesCount?: number
  /** Real assistant-message quota when the instance enforces one. */
  usage?: { current: number; maximum: number } | null
  workspaceName?: string | null
  children: ReactNode
}

/**
 * The agent studio's rail: brand + workspace pill, a link back to Agents,
 * the agent identity block, the four sections (Profile, Knowledge & memory,
 * Tools, Routines) with counts, and the footer with real usage when known.
 * The main column has a 52px breadcrumb header (Agents / agent name) with
 * Open chat, and a 760px content column.
 */
export function StudioShell({
  agent,
  providerSubline,
  activeTab,
  knowledgeCount,
  toolsSummary,
  routinesCount,
  usage,
  workspaceName,
  children,
}: StudioShellProps) {
  const { t } = useTranslation()
  const workspace = workspaceName || t('management.workspaceFallback', 'Workspace')
  const base = `/agents/${agent.id}`
  const sectionHref = (tab: StudioTab) => (tab === 'profile' ? base : `${base}?tab=${tab}`)
  const items: { tab: StudioTab; label: string; icon: ReactNode; count?: ReactNode }[] = [
    { tab: 'profile', label: t('agents.studio.tabs.profile', 'Profile'), icon: <User className="size-4" /> },
    {
      tab: 'knowledge',
      label: t('agents.studio.tabs.knowledge', 'Knowledge & memory'),
      icon: <BookOpen className="size-4" />,
      count: knowledgeCount,
    },
    {
      tab: 'tools',
      label: t('agents.studio.tabs.tools', 'Tools'),
      icon: <Wrench className="size-4" />,
      count: toolsSummary,
    },
    {
      tab: 'routines',
      label: t('agents.studio.tabs.routines', 'Routines'),
      icon: <Clock className="size-4" />,
      count: routinesCount,
    },
  ]
  const percent = usage && usage.maximum > 0 ? Math.min(100, Math.round((usage.current / usage.maximum) * 100)) : 0

  return (
    <ManagementFrame
      contentMaxWidth={760}
      breadcrumbs={[{ label: t('agents.title', 'Agents'), to: '/agents' }, { label: agent.name }]}
      actions={
        <Link
          to={`/assistant?agent=${encodeURIComponent(agent.id)}`}
          className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border bg-transparent px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
        >
          <MessageSquare aria-hidden="true" className="size-3.5 text-muted-foreground" />
          {t('management.openChat', 'Open chat')}
        </Link>
      }
      rail={
        <>
          <BrandRow workspaceName={workspace} />
          <div className="flex items-center gap-1 px-2 pb-2">
            <Link
              to="/agents"
              className="flex h-11 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-6"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              {t('agents.title', 'Agents')}
            </Link>
          </div>
          <div className="mx-2.5 mb-2.5 flex items-center gap-2.5 rounded-[10px] border border-border bg-muted/40 p-2.5">
            <AgentMark name={agent.name} color={agent.color} icon={agent.icon} size="sm" />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold leading-tight tracking-tight">{agent.name}</div>
              <div className="mt-0.5 truncate text-[11.5px] leading-tight text-muted-foreground">{providerSubline}</div>
            </div>
          </div>
          <nav
            aria-label={t('agents.studio.sections', 'Agent sections')}
            className="flex gap-0.5 overflow-x-auto px-2.5 pb-2.5 [scrollbar-width:none] lg:flex-col [&::-webkit-scrollbar]:hidden"
          >
            {items.map((item) => {
              const isActive = activeTab === item.tab
              return (
                <Link
                  key={item.tab}
                  to={sectionHref(item.tab)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex h-9 shrink-0 items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-[34px]',
                    isActive
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  <span aria-hidden="true" className={cn('shrink-0', isActive ? 'text-primary' : 'text-muted-foreground')}>
                    {item.icon}
                  </span>
                  <span className="whitespace-nowrap">{item.label}</span>
                  {item.count !== undefined && item.count !== null && (
                    <span className="ms-auto ps-3 text-[11.5px] font-normal tabular-nums text-muted-foreground">
                      {item.count}
                    </span>
                  )}
                </Link>
              )
            })}
          </nav>
          <div className="mt-auto hidden border-t border-border px-3.5 pb-3.5 pt-3 lg:block">
            {usage && (
              <div className="mb-3">
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                  <span>{t('agents.studio.messagesThisMonth', 'Messages this month')}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {t('agents.studio.usageOf', '{{current}} of {{maximum}}', {
                      current: usage.current,
                      maximum: usage.maximum,
                    })}
                  </span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    data-testid="studio-usage-bar"
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            )}
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              {t(
                'agents.studio.changesNote',
                'Changes apply to new threads only. Open threads keep their context.',
              )}
            </p>
          </div>
        </>
      }
    >
      {children}
    </ManagementFrame>
  )
}
