import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  Archive,
  Check,
  Clock,
  Copy,
  Menu,
  Moon,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import type { Agent, AgentConversation } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { Hint } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ThreadLifecycleItems } from '@/components/assistant/thread-lifecycle-controls'
import type { OrganizeThread } from '@/components/assistant/use-thread-organization'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip, type StatusTone } from '@/components/assistant/status-chip'
import { cn } from '@/lib/utils'

export interface ThreadHeaderStatus {
  tone: StatusTone
  label: string
  spinning?: boolean
  icon?: 'archive' | 'moon' | 'check' | 'clock' | 'x' | 'stop' | 'dot'
}

const ICON_BUTTON =
  'inline-grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:size-8'

function statusIcon(icon: ThreadHeaderStatus['icon']) {
  if (icon === 'archive') return <Archive />
  if (icon === 'moon') return <Moon />
  if (icon === 'check') return <Check />
  if (icon === 'clock') return <Clock />
  if (icon === 'x') return <X />
  if (icon === 'stop') return <Square />
  return undefined
}

/** The 52px thread bar: agent and title crumb, state, and the thread actions. */
export function ThreadHeader({
  agent,
  title,
  status,
  threadId,
  railOpen,
  onOpenRail,
  onCopyLink,
  contextOpen,
  onToggleContext,
  onRename,
  onDelete,
  readOnly = false,
  conversation,
  working = false,
  organizing = false,
  onOrganize,
  onCustomSnooze,
}: {
  agent: Agent | null
  title: string
  status?: ThreadHeaderStatus | null
  threadId?: string | null
  railOpen?: boolean
  onOpenRail?: () => void
  onCopyLink?: () => void
  contextOpen: boolean
  onToggleContext: () => void
  onRename?: () => void
  onDelete?: () => void
  readOnly?: boolean
  conversation?: AgentConversation
  working?: boolean
  organizing?: boolean
  onOrganize?: OrganizeThread
  onCustomSnooze?: (id: string) => void
}) {
  const { t } = useTranslation()
  const agentName = agent ? agentLabel(agent, t) : ''
  const copyLabel = t('agents.workspace.header.copyLink', { defaultValue: 'Copy thread link' })
  const contextLabel = t('agents.workspace.header.toggleContext', { defaultValue: 'Toggle context panel' })
  const moreLabel = t('agents.workspace.header.more', { defaultValue: 'More thread actions' })
  const openThreadsLabel = t('agents.workspace.header.openThreads', { defaultValue: 'Open threads' })

  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border bg-background/90 px-3 backdrop-blur lg:px-5">
      {onOpenRail ? (
        <Hint label={openThreadsLabel}>
          <button
            type="button"
            onClick={onOpenRail}
            aria-label={openThreadsLabel}
            aria-expanded={railOpen ?? false}
            data-testid="open-threads"
            className={cn(ICON_BUTTON, '-ms-1 lg:hidden')}
          >
            <Menu className="size-[18px]" aria-hidden="true" />
          </button>
        </Hint>
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-muted-foreground">
        {agent ? <AgentMark agent={agent} size="sm" /> : null}
        {agent ? (
          <span className="hidden min-w-0 truncate text-muted-foreground sm:inline">{agentName}</span>
        ) : null}
        {agent ? <span className="hidden text-muted-foreground/55 sm:inline" aria-hidden="true">/</span> : null}
        <b className="min-w-0 truncate font-medium text-foreground" data-testid="thread-title">
          {title}
        </b>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {readOnly ? (
          <StatusChip tone="neutral" dot className="me-1" data-testid="read-only-chip">
            {t('agents.workspace.readOnly.badge', { defaultValue: 'Read only' })}
          </StatusChip>
        ) : null}
        {status ? (
          <StatusChip
            tone={status.tone}
            spinning={status.spinning}
            icon={status.spinning ? undefined : statusIcon(status.icon)}
            dot={!status.spinning && !status.icon}
            className="me-1"
            data-testid="thread-status-chip"
          >
            {status.label}
          </StatusChip>
        ) : null}
        {threadId && onCopyLink ? (
          <Hint label={copyLabel}>
            <button
              type="button"
              onClick={onCopyLink}
              aria-label={copyLabel}
              data-testid="copy-thread-link"
              className={ICON_BUTTON}
            >
              <Copy className="size-4" aria-hidden="true" />
            </button>
          </Hint>
        ) : null}
        <Hint label={contextLabel}>
          <button
            type="button"
            onClick={onToggleContext}
            aria-label={contextLabel}
            aria-pressed={contextOpen}
            data-testid="toggle-context"
            className={cn(ICON_BUTTON, contextOpen && 'bg-muted text-foreground')}
          >
            <PanelRight className="size-4" aria-hidden="true" />
          </button>
        </Hint>
        {agent || threadId ? (
          <DropdownMenu>
            <Hint label={moreLabel}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={moreLabel}
                  data-testid="thread-more"
                  className={ICON_BUTTON}
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end" sideOffset={6} className="min-w-48 max-w-64">
              {threadId && onRename ? (
                <DropdownMenuItem onClick={onRename} className="flex min-h-11 items-center gap-2 lg:min-h-8">
                  <Pencil className="size-3.5" aria-hidden="true" />
                  {t('agents.workspace.header.rename', { defaultValue: 'Rename thread' })}
                </DropdownMenuItem>
              ) : null}
              {conversation && onOrganize && onCustomSnooze ? (
                <ThreadLifecycleItems
                  thread={conversation}
                  working={working}
                  busy={organizing}
                  onOrganize={onOrganize}
                  onCustom={onCustomSnooze}
                />
              ) : null}
              {threadId && onDelete ? (
                <DropdownMenuItem variant="destructive" onClick={onDelete} className="flex min-h-11 items-center gap-2 lg:min-h-8">
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  {t('agents.workspace.header.delete', { defaultValue: 'Delete thread' })}
                </DropdownMenuItem>
              ) : null}
              {agent ? (
                <>
                  {threadId && (onRename || onDelete || onOrganize) ? <DropdownMenuSeparator /> : null}
                  <DropdownMenuItem asChild className="flex min-h-11 items-center gap-2 lg:min-h-8">
                    <Link to={`/agents/${agent.id}`} aria-label={t('agents.workspace.header.agentSettings', { defaultValue: 'Agent settings' })}>
                      <Settings className="size-3.5" aria-hidden="true" />
                      {t('agents.workspace.header.agentSettings', { defaultValue: 'Agent settings' })}
                    </Link>
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  )
}
