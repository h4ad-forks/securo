import { useId, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Home,
  MoreHorizontal,
  Pencil,
  Plug,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import type { Agent, AgentConversation, AgentRunNow } from '@/lib/api'
import type { Workspace } from '@/types'
import { agentLabel } from '@/lib/agent-label'
import { ShellLogo } from '@/components/shell-logo'
import { Hint } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { formatClock, formatRailTime } from '@/components/assistant/format'
import { ThreadLifecycleCue, ThreadLifecycleItems } from '@/components/assistant/thread-lifecycle-controls'
import type { OrganizeThread } from '@/components/assistant/use-thread-organization'
import {
  emptyThreadLifecycle,
  threadCueStatus,
  threadShelf,
  threadShelfLabel,
  type ThreadShelf,
} from '@/components/assistant/thread-lifecycle'
import { activityLabel } from '@/components/assistant/work-labels'
import { useNowSeconds } from '@/components/assistant/use-now'
import { cn } from '@/lib/utils'

function WorkspacePill({
  workspace,
  workspaces,
  onSwitchWorkspace,
  onAfterSwitch,
}: {
  workspace: { id: string; name: string }
  workspaces?: Workspace[]
  onSwitchWorkspace?: (id: string) => void
  onAfterSwitch?: () => void
}) {
  const { t } = useTranslation()
  const initial = (workspace.name.trim().charAt(0) || '?').toUpperCase()
  const dot = (
    <span className="grid size-[17px] shrink-0 place-items-center rounded-[5px] bg-muted text-[9.5px] font-semibold text-muted-foreground">
      {initial}
    </span>
  )
  const label = (
    <>
      {dot}
      <span className="max-w-[7.5rem] truncate">{workspace.name}</span>
      {onSwitchWorkspace ? <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
    </>
  )
  if (!onSwitchWorkspace) {
    return (
      <span className="ms-auto inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground">
        {label}
      </span>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('agents.workspace.rail.workspaceAria', {
            name: workspace.name,
            defaultValue: 'Workspace: {{name}}',
          })}
          className="ms-auto inline-flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-56">
        <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
          {t('agents.workspace.rail.switchWorkspace', { defaultValue: 'Switch workspace' })}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {(workspaces && workspaces.length > 0 ? workspaces : [workspace]).map((item) => (
          <DropdownMenuItem
            key={item.id}
            onClick={() => {
              if (item.id !== workspace.id) onSwitchWorkspace(item.id)
              onAfterSwitch?.()
            }}
            className="flex items-center gap-2"
          >
            <span className="grid size-[17px] shrink-0 place-items-center rounded-[5px] bg-muted text-[9.5px] font-semibold text-muted-foreground">
              {(item.name.trim().charAt(0) || '?').toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px]">{item.name}</span>
            {item.id === workspace.id ? <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Shelf({
  title,
  count,
  collapsible = false,
  open = true,
  onToggle,
  children,
}: {
  title: string
  count: number
  collapsible?: boolean
  open?: boolean
  onToggle?: () => void
  children?: ReactNode
}) {
  const head = (
    <>
      <span>{title}</span>
      <span className="text-muted-foreground tabular-nums">{count}</span>
      <ChevronRight
        className={cn(
          'ms-auto size-3 text-muted-foreground/80 transition-transform',
          open && 'rotate-90',
        )}
        aria-hidden="true"
      />
    </>
  )
  return (
    <section className="mt-3 first:mt-0.5">
      {collapsible ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={`${title} (${count})`}
          className="flex min-h-11 w-full items-center lg:min-h-7 gap-1.5 px-3.5 text-start text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {head}
        </button>
      ) : (
        <div className="flex h-7 items-center gap-1.5 px-3.5 text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground">
          {head}
        </div>
      )}
      <div className="mx-3.5 mb-1 h-px bg-border" />
      {open ? children : null}
    </section>
  )
}

interface ThreadRowProps {
  conversation: AgentConversation
  agent: Agent | undefined
  active: boolean
  running?: AgentRunNow
  elapsedSeconds?: number
  shelf: ThreadShelf
  locale?: string
  now: Date
  unread?: boolean
  actions?: ThreadRowActions
  onSelect: () => void
}

interface ThreadRowActions {
  onCopy: (id: string) => void
  onRename?: (thread: AgentConversation) => void
  onDelete?: (thread: AgentConversation) => void
  onOrganize?: OrganizeThread
  onCustomSnooze?: (id: string) => void
  busy?: boolean
}

function ThreadRow({ conversation, agent, active, running, elapsedSeconds = 0, shelf, locale, now, unread, actions, onSelect }: ThreadRowProps) {
  const { t } = useTranslation()
  const agentName = agent ? agentLabel(agent, t) : t('agents.workspace.rail.agentFallback', { defaultValue: 'Agent' })
  const title = conversation.title?.trim() || t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })
  const color = (agent?.color || '').trim()
  const more = t('agents.workspace.header.more')
  const titleId = useId()
  const cueStatus = threadCueStatus(conversation, shelf, now)
  return (
    <div className={cn(
      'relative mx-2 mb-0.5 rounded-[11px] border border-transparent last:mb-0 hover:bg-muted',
      active && 'border-border bg-card hover:bg-card',
    )}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? 'page' : undefined}
        data-testid={`thread-row-${conversation.id}`}
        className={cn(
          'flex min-h-11 w-full flex-col gap-0.5 rounded-[11px] px-2.5 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          actions && 'pe-11 lg:pe-9',
          running && !active && 'opacity-85 hover:opacity-100',
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className="size-[7px] shrink-0 rounded-[2px] bg-primary"
            style={/^#[0-9a-fA-F]{6}$/.test(color) ? { backgroundColor: color } : undefined}
            aria-hidden="true"
          />
          <span className="truncate text-[11.5px] font-medium text-muted-foreground">{agentName}</span>
          {running ? (
            <span className="ms-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums text-sky-700 dark:text-sky-300">
              <span className="assistant-spin-ring" aria-hidden="true" />
              {formatClock(elapsedSeconds)}
            </span>
          ) : (
            <span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {formatRailTime(conversation.updated_at, t)}
            </span>
          )}
        </span>
        <span className="flex min-w-0 items-start gap-1.5">
          <span id={titleId} className="min-w-0 truncate text-[13.5px] font-medium leading-snug text-foreground/85">{title}</span>
          {unread ? (
            <span
              data-testid="thread-unread"
              className="mt-[5px] inline-flex shrink-0 items-center"
            >
              <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
              <span className="sr-only">{t('agents.workspace.lifecycle.unread', { defaultValue: 'Unread' })}</span>
            </span>
          ) : null}
        </span>
        {running ? (
          <span className="truncate text-[11.5px] text-muted-foreground">{activityLabel(running.activity, t)}</span>
        ) : null}
        {!running && cueStatus ? <ThreadLifecycleCue thread={conversation} status={cueStatus} locale={locale} /> : null}
      </button>
      {actions ? (
        <DropdownMenu>
          <Hint label={more}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={more}
                aria-describedby={titleId}
                className="absolute inset-e-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:end-0.5 lg:size-8"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="min-w-48 max-w-64">
            <DropdownMenuItem className="min-h-11 lg:min-h-8" onSelect={() => actions.onCopy(conversation.id)}>
              <Copy aria-hidden="true" />
              {t('agents.workspace.header.copyLink')}
            </DropdownMenuItem>
            {actions.onRename && !conversation.archived_at ? (
              <DropdownMenuItem className="min-h-11 lg:min-h-8" onSelect={() => actions.onRename?.(conversation)}>
                <Pencil aria-hidden="true" />
                {t('agents.workspace.header.rename')}
              </DropdownMenuItem>
            ) : null}
            {actions.onOrganize && actions.onCustomSnooze ? (
              <>
                <DropdownMenuSeparator />
                <ThreadLifecycleItems
                  thread={conversation}
                  working={!!running}
                  busy={actions.busy}
                  onOrganize={actions.onOrganize}
                  onCustom={actions.onCustomSnooze}
                />
              </>
            ) : null}
            {actions.onDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-11 lg:min-h-8" variant="destructive" onSelect={() => actions.onDelete?.(conversation)}>
                  <Trash2 aria-hidden="true" />
                  {t('agents.workspace.header.delete')}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}

export interface ThreadRailProps {
  workspace?: { id: string; name: string } | null
  workspaces?: Workspace[]
  onSwitchWorkspace?: (id: string) => void
  agents: Agent[]
  agentsById: Record<string, Agent>
  conversations: AgentConversation[]
  activeRuns: AgentRunNow[]
  unreadIds?: string[]
  threadActions?: ThreadRowActions
  locale?: string
  activeThreadId: string | null
  newThreadActive?: boolean
  loadingConversations?: boolean
  searching?: boolean
  searchInput: string
  onSearchInputChange: (value: string) => void
  searchInputRef?: RefObject<HTMLInputElement | null>
  onSelectThread: (id: string, agentId?: string) => void
  onNewThread: () => void
  open?: boolean
  onClose?: () => void
}

/** The left rail: brand, workspace, search, new thread, grouped shelves, footer links. */
export function ThreadRail({
  workspace,
  workspaces,
  onSwitchWorkspace,
  agents,
  agentsById,
  conversations,
  activeRuns,
  unreadIds,
  threadActions,
  locale,
  activeThreadId,
  newThreadActive = false,
  loadingConversations = false,
  searching = false,
  searchInput,
  onSearchInputChange,
  searchInputRef,
  onSelectThread,
  onNewThread,
  open = true,
  onClose,
}: ThreadRailProps) {
  const { t } = useTranslation()
  const [openShelves, setOpenShelves] = useState<Partial<Record<ThreadShelf, boolean>>>({})
  const nowSeconds = useNowSeconds(activeRuns.length > 0)
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)

  const now = new Date()
  const runningByConversation = new Map<string, AgentRunNow>()
  for (const run of activeRuns) {
    if (run.conversation_id) runningByConversation.set(run.conversation_id, run)
  }

  const knownConversations = new Map(conversations.map((thread) => [thread.id, thread]))
  for (const [id, run] of runningByConversation) {
    if (knownConversations.has(id)) continue
    const started = new Date(run.started_at * 1000).toISOString()
    knownConversations.set(id, {
      ...emptyThreadLifecycle,
      id,
      agent_id: run.agent_id ?? '',
      channel: 'web',
      title: run.label || null,
      created_at: started,
      updated_at: started,
    })
  }

  const buckets: Record<ThreadShelf, AgentConversation[]> = {
    working: [], pinned: [], needsYou: [], today: [], yesterday: [], earlier: [], snoozed: [], settled: [], archived: [],
  }
  const shelves = Object.keys(buckets) as ThreadShelf[]
  const unread = new Set(unreadIds ?? [])
  const sorted = [...knownConversations.values()]
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  for (const conversation of sorted) {
    buckets[threadShelf(conversation, runningByConversation.has(conversation.id), now)].push(conversation)
  }
  const hasAnyThreads = sorted.length > 0
  const trimmedQuery = searchInput.trim()

  const row = (conversation: AgentConversation, shelf: ThreadShelf) => {
    const running = shelf === 'working' ? runningByConversation.get(conversation.id) : undefined
    return (
      <ThreadRow
        key={conversation.id}
        conversation={conversation}
        agent={agentsById[conversation.agent_id]}
        active={activeThreadId === conversation.id}
        running={running}
        elapsedSeconds={running ? Math.max(0, Math.floor(nowSeconds / 1000 - running.started_at)) : 0}
        shelf={shelf}
        locale={locale}
        now={now}
        unread={unread.has(conversation.id)}
        actions={threadActions}
        onSelect={() => onSelectThread(conversation.id, agentsById[conversation.agent_id]?.id)}
      />
    )
  }

  return (
    <aside
      aria-label={t('agents.workspace.rail.label', { defaultValue: 'Threads' })}
      data-testid="assistant-thread-rail"
      data-open={open || undefined}
      className={cn(
        'fixed inset-y-0 start-0 z-50 flex w-[304px] max-w-[85vw] shrink-0 flex-col border-e border-border bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none lg:static lg:z-auto lg:w-[304px] lg:max-w-none lg:translate-x-0',
        open ? 'translate-x-0' : 'max-lg:invisible max-lg:-translate-x-full max-lg:rtl:translate-x-full',
      )}
    >
      <div className="flex h-[52px] shrink-0 items-center gap-2.5 px-3.5">
        <span className="grid size-[25px] shrink-0 place-items-center rounded-[7px] bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.14)]">
          <ShellLogo size={15} />
        </span>
        <span className="text-sm font-semibold tracking-[-0.02em] text-foreground">
          {t('app.name', { defaultValue: 'Securo' })}
        </span>
        {workspace ? (
          <WorkspacePill
            workspace={workspace}
            workspaces={workspaces}
            onSwitchWorkspace={onSwitchWorkspace}
            onAfterSwitch={onClose}
          />
        ) : null}
        {onClose ? (
          <Hint label={t('agents.workspace.rail.close', { defaultValue: 'Close threads' })}>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('agents.workspace.rail.close', { defaultValue: 'Close threads' })}
              className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </Hint>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2.5">
        <div
          role="search"
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[10px] bg-muted px-2.5 text-[13px] text-muted-foreground ring-1 ring-transparent transition-colors focus-within:bg-background focus-within:ring-ring/50 hover:ring-border"
        >
          <Search className="size-3.5 shrink-0" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchInput}
            onChange={(event) => onSearchInputChange(event.target.value)}
            placeholder={t('agents.workspace.rail.search', { defaultValue: 'Search threads' })}
            aria-label={t('agents.workspace.rail.search', { defaultValue: 'Search threads' })}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          {searching ? (
            <span className="assistant-spin-ring" aria-hidden="true" />
          ) : !searchInput ? (
            <kbd className="hidden shrink-0 rounded border border-border px-1 py-px font-mono text-[10px] text-muted-foreground lg:inline">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          ) : null}
        </div>
        <Hint label={t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })}>
          <button
            type="button"
            onClick={onNewThread}
            aria-label={t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })}
            aria-current={newThreadActive ? 'page' : undefined}
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-[10px] border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:size-8',
              newThreadActive && 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
            )}
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>
        </Hint>
      </div>

      <div className="assistant-scroll min-h-0 flex-1 overflow-y-auto pb-3">
        {loadingConversations && !hasAnyThreads ? (
          <div className="space-y-2 px-3.5 py-2" aria-hidden="true">
            {[0, 1, 2].map((item) => (
              <div key={item} className="space-y-1.5 rounded-[11px] px-2 py-2">
                <div className="h-2.5 w-24 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                <div className="h-3 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              </div>
            ))}
          </div>
        ) : !hasAnyThreads ? (
          <p className="px-3.5 py-3 text-[12.5px] text-muted-foreground" data-testid="rail-empty">
            {trimmedQuery
              ? t('agents.workspace.rail.noMatches', {
                  query: trimmedQuery,
                  defaultValue: `No threads match "${trimmedQuery}".`,
                })
              : t('agents.workspace.rail.noThreads', { defaultValue: 'No threads yet.' })}
          </p>
        ) : shelves.map((shelf) => {
          const threads = buckets[shelf]
          if (threads.length === 0) return null
          const collapsible = shelf === 'earlier' || shelf === 'snoozed' || shelf === 'settled' || shelf === 'archived'
          const open = !collapsible || (openShelves[shelf] ??
            (!!trimmedQuery || threads.some((thread) => thread.id === activeThreadId)))
          return (
            <Shelf
              key={shelf}
              title={threadShelfLabel(shelf, t)}
              count={threads.length}
              collapsible={collapsible}
              open={open}
              onToggle={() => setOpenShelves((previous) => ({ ...previous, [shelf]: !open }))}
            >
              {threads.map((thread) => row(thread, shelf))}
            </Shelf>
          )
        })}
      </div>

      <nav className="flex shrink-0 flex-col gap-0.5 border-t border-border px-2 pb-2 pt-1.5">
        <Link
          to="/agents"
          onClick={onClose}
          className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="flex-1">{t('agents.workspace.rail.agents', { defaultValue: 'Agents' })}</span>
          {agents.length > 0 ? <span className="text-[11px] text-muted-foreground">{agents.length}</span> : null}
        </Link>
        <Link
          to="/agents/providers"
          onClick={onClose}
          className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Plug className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{t('agents.workspace.rail.providers', { defaultValue: 'AI providers' })}</span>
        </Link>
        <Link
          to="/"
          onClick={onClose}
          className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-normal text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Home className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{t('agents.workspace.rail.back', { defaultValue: 'Back to Securo' })}</span>
        </Link>
      </nav>
    </aside>
  )
}
