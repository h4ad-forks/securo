/**
 * The docked Ask panel (⌘J / Ctrl+J), available on any Securo page.
 *
 * It shares the Assistant workspace's grammar and data hooks: same agents,
 * threads, folded work, prose answers, proposal and navigate cards, and glass
 * composer. A navigate card opens the page behind the panel and keeps the
 * panel docked; Expand moves the same thread into the `/assistant` workspace.
 *
 * Conversation persistence matches the old slide-over: the active
 * conversation stays in localStorage (`securo.global-chat`), keyed by agent,
 * and a conversation deleted elsewhere is forgotten on the next open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  History,
  Layers,
  Loader2,
  MoreHorizontal,
  Plus,
  Sparkles,
  X,
} from 'lucide-react'
import { agents } from '@/lib/api'
import type { Agent, AgentConversation, LlmConnection } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { getEffectivePageChatContext } from '@/lib/page-chat-context'
import { OpenPageContext } from '@/lib/agent-navigation'
import { AttachmentPreviews } from '@/components/agents/attachment-previews'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { useDateLocale, useDisplayLocale } from '@/hooks/use-display-locale'
import { useWorkspace } from '@/contexts/workspace-context'
import { ACTIVE_RUNS_KEY, useActiveRuns, useUnreadAnswers } from '@/hooks/use-active-runs'
import { MY_QUOTAS_KEY } from '@/hooks/use-quota'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/ui/tooltip'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip } from '@/components/assistant/status-chip'
import { AssistantComposer } from '@/components/assistant/composer'
import { ThreadTimeline } from '@/components/assistant/thread-timeline'
import {
  ArchivedThreadNotice,
  CustomSnoozeDialog,
  ThreadLifecycleCue,
  ThreadLifecycleItems,
} from '@/components/assistant/thread-lifecycle-controls'
import { useThreadOrganization } from '@/components/assistant/use-thread-organization'
import { threadCueStatus, threadReadInterval, threadShelf, threadShelfLabel, type ThreadShelf } from '@/components/assistant/thread-lifecycle'
import { useAssistantChat } from '@/components/assistant/use-assistant-chat'
import { KnowledgeSection } from '@/components/agents/knowledge-section'
import {
  agentModelLabel,
  formatRailTime,
  isNotFound,
} from '@/components/assistant/format'
import { cn } from '@/lib/utils'
import '@/components/assistant/assistant.css'

export interface AskPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A message to send to the active agent as soon as the panel is ready. */
  initialMessage?: string | null
  onInitialMessageSent?: () => void
  /** Open on this conversation (a run picked from the agent button). The
   *  nonce makes picking the same one again count. */
  focus?: { agentId: string | null; conversationId: string; nonce: number } | null
  /** Open in place, with no slide: something already brought it there (the
   *  first-run conversation becoming the panel). */
  instant?: boolean
}

const STORAGE_KEY = 'securo.global-chat'
const EMPTY_AGENTS: Agent[] = []
const EMPTY_CONVERSATIONS: AgentConversation[] = []

const HEADER_BUTTON =
  'inline-grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 md:size-8'

interface PersistedState {
  agentId?: string
  // One conversation pinned per agent so switching agents doesn't lose
  // either thread. Keyed by agent id.
  conversationByAgent?: Record<string, string>
}

function readState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as PersistedState) : {}
  } catch {
    return {}
  }
}

function writeState(s: PersistedState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    // localStorage can be disabled (private mode, quota); silent fallback.
  }
}

/** A string field from the page's free-form context, trimmed. */
function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function pathWord(pathname: string): string | null {
  const first = pathname.split('/').filter(Boolean)[0]
  if (!first) return null
  try {
    const decoded = decodeURIComponent(first).replace(/[-_]+/g, ' ').trim()
    return decoded ? decoded.toLowerCase() : null
  } catch {
    return first.toLowerCase()
  }
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function monthFromFilters(filters: unknown, locale: string): string | null {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return null
  const record = filters as Record<string, unknown>
  const direct = stringField(record.month) ?? stringField(record.month_label) ?? stringField(record.period)
  if (direct) return direct
  const from = stringField(record.from)
  const to = stringField(record.to)
  if (!from || !to) return null
  const start = /^(\d{4})-(\d{2})/.exec(from)
  const end = /^(\d{4})-(\d{2})/.exec(to)
  if (!start || !end || start[1] !== end[1] || start[2] !== end[2]) return null
  const date = new Date(Number(start[1]), Number(start[2]) - 1, 1)
  try {
    return new Intl.DateTimeFormat(locale || undefined, { month: 'short', year: 'numeric' }).format(date)
  } catch {
    return `${start[1]}-${start[2]}`
  }
}

interface PageInfo {
  label: string
  /** The page word used in the placeholder and empty line, when known. */
  pageWord: string | null
  subtitle: string | null
}

function derivePageInfo(
  context: Record<string, unknown> | null,
  pathname: string,
  locale: string,
  fallbackLabel: string,
): PageInfo {
  const record = context ?? {}
  const contextPath = stringField(record.path)
  const pathnameForWords = contextPath && contextPath !== '/' ? contextPath : pathname
  const rawLabel = stringField(record.label) ?? stringField(record.title)
  const documentTitle = typeof document !== 'undefined' ? document.title.trim() : ''
  const labelIsDocumentTitle = Boolean(rawLabel && documentTitle && rawLabel === documentTitle)

  let label: string
  let pageWord: string | null
  if (rawLabel && !rawLabel.startsWith('/') && !labelIsDocumentTitle) {
    label = rawLabel
    pageWord = rawLabel.toLowerCase()
  } else {
    const fromPath = pathWord(pathnameForWords)
    if (fromPath) {
      label = capitalize(fromPath)
      pageWord = fromPath
    } else if (rawLabel && !rawLabel.startsWith('/')) {
      label = rawLabel
      pageWord = null
    } else {
      label = fallbackLabel
      pageWord = null
    }
  }

  const subtitle =
    stringField(record.sublabel) ??
    stringField(record.subtitle) ??
    stringField(record.month) ??
    monthFromFilters(record.filters, locale)

  return { label, pageWord, subtitle }
}

/** The compact thread history inside the panel: real threads, grouped by day. */
function AskHistory({
  agentsById,
  activeConversationId,
  onPick,
  readOnly,
}: {
  agentsById: Record<string, Agent>
  activeConversationId: string | null
  onPick: (conversation: AgentConversation) => void
  readOnly: boolean
}) {
  const { t } = useTranslation()
  const activeRuns = useActiveRuns(true)
  const unreadAnswers = useUnreadAnswers(true)
  const dateLocale = useDateLocale()
  const organization = useThreadOrganization()
  const moreLabel = t('agents.workspace.header.more')
  const [archivedOpen, setArchivedOpen] = useState(false)
  const conversationsQuery = useQuery({
    queryKey: ['agent-conversations', 'ask-history'],
    queryFn: () => agents.conversations.list(undefined, 50),
    staleTime: 10_000,
    refetchInterval: (query) => threadReadInterval(query.state.data),
  })
  const archivedQuery = useQuery({
    queryKey: ['agent-conversations', 'ask-history-archived'],
    queryFn: () => agents.conversations.list(undefined, 50, undefined, 'only'),
    staleTime: 10_000,
    refetchInterval: (query) => threadReadInterval(query.state.data),
  })
  const activeConversations = (conversationsQuery.data ?? EMPTY_CONVERSATIONS)
    .filter((thread) => !thread.archived_at)
  const archivedConversations = (archivedQuery.data ?? EMPTY_CONVERSATIONS)
    .filter((thread) => thread.archived_at)
  const conversations = [...activeConversations, ...archivedConversations]
  const unread = new Set(unreadAnswers.map((item) => item.conversation_id))

  if ((conversationsQuery.isLoading || archivedQuery.isLoading) && conversations.length === 0) {
    return (
      <div
        className="flex flex-1 items-center justify-center text-muted-foreground"
        role="status"
        data-testid="ask-history-loading"
      >
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">{t('common.loading', { defaultValue: 'Loading...' })}</span>
      </div>
    )
  }

  if ((conversationsQuery.isError || archivedQuery.isError) && conversations.length === 0) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center"
        role="alert"
        data-testid="ask-history-error"
      >
        <AlertCircle className="size-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        <p className="text-[13px] text-muted-foreground">
          {t('agents.askPanel.historyLoadFailed', { defaultValue: "Couldn't load threads." })}
        </p>
        <button
          type="button"
          onClick={() => {
            void conversationsQuery.refetch()
            void archivedQuery.refetch()
          }}
          className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
        >
          {t('agents.workspace.timeline.retry', { defaultValue: 'Try again' })}
        </button>
      </div>
    )
  }

  if (conversations.length === 0) {
    return (
      <div
        className="flex flex-1 items-center justify-center px-6 text-center"
        data-testid="ask-history-empty"
      >
        <p className="text-[13px] text-muted-foreground">
          {t('agents.workspace.rail.noThreads', { defaultValue: 'No threads yet.' })}
        </p>
      </div>
    )
  }

  const buckets: Record<ThreadShelf, AgentConversation[]> = {
    working: [], pinned: [], needsYou: [], today: [], yesterday: [], earlier: [], snoozed: [], settled: [], archived: [],
  }
  const sorted = [...conversations].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  const running = new Set(activeRuns.map((run) => run.conversation_id))
  const now = new Date()
  for (const conversation of sorted) {
    const shelf = threadShelf(conversation, running.has(conversation.id), now)
    buckets[shelf].push(conversation)
  }
  const shelves = Object.keys(buckets) as ThreadShelf[]

  return (
    <div
      className="assistant-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-2"
      data-testid="ask-history"
    >
      {shelves.map((key) => {
        const title = threadShelfLabel(key, t)
        const archivedShelf = key === 'archived'
        const activeInArchived = archivedShelf && buckets.archived.some((item) => item.id === activeConversationId)
        const open = !archivedShelf || archivedOpen || activeInArchived
        return buckets[key].length > 0 ? (
          <section key={key} aria-label={title} className="mt-2 first:mt-0">
            {archivedShelf ? (
              <button
                type="button"
                onClick={() => setArchivedOpen((value) => !value)}
                aria-expanded={open}
                aria-label={`${title} (${buckets[key].length})`}
                className="flex min-h-11 w-full items-center gap-1.5 rounded-lg px-1.5 pb-1 pt-1 text-start text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
              >
                <span>{title}</span>
                <span className="tabular-nums">{buckets[key].length}</span>
                <ChevronRight
                  className={cn('ms-auto size-3 transition-transform', open && 'rotate-90')}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <h3 className="px-1.5 pb-1 pt-1 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                {title}
              </h3>
            )}
            {open ? (
              <div className="flex flex-col gap-0.5">
                {buckets[key].map((conversation) => {
                  const conversationAgent = agentsById[conversation.agent_id]
                  const agentName = conversationAgent
                    ? agentLabel(conversationAgent, t)
                    : t('agents.workspace.rail.agentFallback', { defaultValue: 'Agent' })
                  const threadTitle =
                    conversation.title?.trim() ||
                    t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })
                  const active = conversation.id === activeConversationId
                  const cueStatus = threadCueStatus(conversation, key, now)
                  return (
                    <div key={conversation.id} className="relative">
                      <button
                        type="button"
                        onClick={() => onPick(conversation)}
                        aria-current={active ? 'page' : undefined}
                        data-testid={`ask-history-row-${conversation.id}`}
                        className={cn(
                          'flex min-h-11 w-full items-start gap-2.5 rounded-xl border border-transparent px-2.5 py-2 text-start transition-colors motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0',
                          active && 'border-border bg-card hover:bg-card',
                          !readOnly && 'pe-12 md:pe-9',
                        )}
                      >
                        <AgentMark agent={conversationAgent} size="sm" className="mt-0.5" />
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[11.5px] font-medium text-muted-foreground">
                              {agentName}
                            </span>
                            <span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
                              {formatRailTime(conversation.updated_at, t)}
                            </span>
                          </span>
                          <span className="mt-0.5 flex min-w-0 items-start gap-1.5">
                            <span className="min-w-0 truncate text-[13.5px] font-medium leading-snug text-foreground">
                              {threadTitle}
                            </span>
                            {unread.has(conversation.id) ? (
                              <span
                                data-testid="ask-history-unread"
                                className="mt-[5px] inline-flex shrink-0 items-center"
                              >
                                <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
                                <span className="sr-only">
                                  {t('agents.workspace.lifecycle.unread', { defaultValue: 'Unread' })}
                                </span>
                              </span>
                            ) : null}
                          </span>
                          {cueStatus ? (
                            <ThreadLifecycleCue thread={conversation} status={cueStatus} locale={dateLocale} />
                          ) : null}
                        </span>
                      </button>
                      {!readOnly ? (
                        <DropdownMenu>
                          <Hint label={moreLabel}>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label={moreLabel}
                                className={cn(HEADER_BUTTON, 'absolute end-0 top-1/2 -translate-y-1/2')}
                              >
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                              </button>
                            </DropdownMenuTrigger>
                          </Hint>
                          <DropdownMenuContent align="end" className="min-w-48 max-w-64">
                            <ThreadLifecycleItems
                              thread={conversation}
                              working={key === 'working'}
                              busy={organization.busy}
                              onOrganize={organization.organize}
                              onCustom={organization.setCustomThread}
                            />
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </section>
        ) : null
      })}
      {!readOnly && organization.customThread ? (
        <CustomSnoozeDialog
          busy={organization.busy}
          onClose={() => organization.setCustomThread(null)}
          onSnooze={(wake) => {
            if (organization.customThread) organization.organize(organization.customThread, 'snooze', wake)
          }}
        />
      ) : null}
    </div>
  )
}

interface AskChatProps {
  agent: Agent
  agents: Agent[]
  connections?: LlmConnection[]
  onPickAgent?: (agentId: string) => void
  conversationId: string | null
  initialMessage?: string | null
  onInitialMessageSent?: () => void
  focusSignal: number
  pageInfo: PageInfo
  onConversationCreated: (id: string) => void
  onConversationMissing: (id: string) => void
  showRaw: boolean
  readOnly: boolean
}

function AskChat({
  agent,
  agents: agentsList,
  connections,
  onPickAgent,
  conversationId,
  initialMessage,
  onInitialMessageSent,
  focusSignal,
  pageInfo,
  onConversationCreated,
  onConversationMissing,
  showRaw,
  readOnly,
}: AskChatProps) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const displayLocale = useDisplayLocale()
  const scrollRef = useRef<HTMLDivElement>(null)
  const isAtBottomRef = useRef(true)
  const organization = useThreadOrganization()
  const threadQuery = useQuery({
    queryKey: ['agent-conversations', 'detail', conversationId],
    queryFn: () => agents.conversations.get(conversationId as string),
    enabled: !!conversationId,
    staleTime: 10_000,
    retry: (count, err) => !isNotFound(err) && count < 1,
    refetchInterval: (query) => threadReadInterval(query.state.data ? [query.state.data] : undefined),
  })
  const archived = !!threadQuery.data?.archived_at
  const threadLoading = !!conversationId && threadQuery.isPending
  const composerDisabled = archived || threadLoading

  // A page the assistant opens stays beside the docked panel: navigate the
  // page behind it, never close the thread.
  const openPage = useCallback((url: string) => navigate(url), [navigate])

  const chat = useAssistantChat({
    agent,
    conversationId,
    onConversationCreated,
    onConversationMissing,
    getPageContext: () => getEffectivePageChatContext(),
    onOpenPage: openPage,
    readOnly: readOnly || archived,
  })
  const setComposerInput = chat.setInput
  const focusComposer = chat.focusInput

  const activeRuns = useActiveRuns(true)
  const activeRun = conversationId && !archived
    ? activeRuns.find((run) => run.conversation_id === conversationId) ?? null
    : null
  const activeStreaming = !archived && (chat.streaming || !!activeRun)

  const scrollToBottom = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    isAtBottomRef.current = true
    element.scrollTop = element.scrollHeight
  }, [])

  useEffect(() => {
    scrollToBottom()
    chat.focusInput()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, focusSignal])

  useEffect(() => {
    if (isAtBottomRef.current) scrollToBottom()
  }, [chat.history, chat.draft, chat.pendingUser, chat.stopped, scrollToBottom])

  useEffect(() => {
    if (chat.scrollToBottomSignal === 0) return
    isAtBottomRef.current = true
    scrollToBottom()
  }, [chat.scrollToBottomSignal, scrollToBottom])

  const handleScroll = () => {
    const element = scrollRef.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    isAtBottomRef.current = distance < 80
  }

  // A message typed elsewhere goes out once, after the agent is settled and
  // not while a run is already streaming or being followed.
  const initialSent = useRef(false)
  useEffect(() => {
    if (!initialMessage) {
      initialSent.current = false
      return
    }
    if (initialSent.current || chat.streaming || activeStreaming || composerDisabled) return
    initialSent.current = true
    void chat.send(initialMessage).then((sent) => {
      if (sent) onInitialMessageSent?.()
      else initialSent.current = false
    })
    // send closes over this render's state, which is what the first message needs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMessage, chat.streaming, activeStreaming, composerDisabled])

  const reportResolved = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['agent-pending-proposals'] })
    void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
    if (conversationId) void qc.invalidateQueries({ queryKey: ['agent-proposals', conversationId] })
    void qc.invalidateQueries({ queryKey: ACTIVE_RUNS_KEY })
    void qc.invalidateQueries({ queryKey: MY_QUOTAS_KEY })
  }, [qc, conversationId])

  const askAgain = useCallback(
    (prompt?: string) => {
      if (prompt) setComposerInput(prompt)
      focusComposer()
    },
    [focusComposer, setComposerInput],
  )

  const pickPrompt = useCallback(
    (text: string) => {
      setComposerInput(text)
      requestAnimationFrame(() => focusComposer())
    },
    [focusComposer, setComposerInput],
  )

  const suggestions = [
    {
      key: 'spending',
      text: t('agents.askPanel.suggestions.spending', {
        defaultValue: 'Where did my money go this month?',
      }),
    },
    {
      key: 'uncategorized',
      text: t('agents.askPanel.suggestions.uncategorized', {
        defaultValue: 'Show uncategorized transactions',
      }),
    },
    {
      key: 'budget',
      text: t('agents.askPanel.suggestions.budget', {
        defaultValue: 'Compare spending with my budget',
      }),
    },
  ]

  const pagePlaceholder = pageInfo.pageWord
    ? t('agents.askPanel.composer.placeholderPage', {
        page: pageInfo.pageWord,
        defaultValue: `Ask about ${pageInfo.pageWord}…`,
      })
    : t('agents.askPanel.composer.placeholder', { defaultValue: 'Ask about this page…' })

  const emptyLine = pageInfo.pageWord
    ? t('agents.askPanel.empty.linePage', {
        page: pageInfo.pageWord,
        defaultValue: `Ask about ${pageInfo.pageWord} or this page.`,
      })
    : t('agents.askPanel.empty.line', { defaultValue: 'Ask about this page.' })

  const chipText = pageInfo.subtitle
    ? `${pageInfo.label} · ${pageInfo.subtitle}`
    : pageInfo.label

  const hasLiveContent = !!(chat.draft || chat.pendingUser || chat.stopped)
  const showEmpty =
    !composerDisabled && !hasLiveContent &&
    !chat.historyLoading &&
    !chat.historyError &&
    chat.history.length === 0

  return (
    <OpenPageContext.Provider value={openPage}>
      <AttachmentPreviews.Provider value={chat.previewOf}>
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="assistant-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-3.5 pt-5"
          >
            {showEmpty ? (
              <div
                className="flex flex-1 flex-col items-center justify-center pb-2 text-center"
                data-testid="ask-empty"
              >
                <p className="text-[14px] text-muted-foreground">{emptyLine}</p>
                <div
                  role="group"
                  aria-label={t('agents.askPanel.suggestions.label', {
                    defaultValue: 'Suggested questions',
                  })}
                  className="mt-3.5 flex max-w-[470px] flex-wrap items-center justify-center gap-2"
                >
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion.key}
                      type="button"
                      onClick={() => pickPrompt(suggestion.text)}
                      className="inline-flex min-h-11 max-w-full items-center rounded-lg border border-border bg-card/60 px-3 py-2 text-start text-[12.5px] font-medium text-muted-foreground transition-colors motion-reduce:transition-none hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[30px] md:py-0"
                    >
                      {suggestion.text}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ThreadTimeline
                agent={agent}
                conversationId={conversationId}
                history={chat.history}
                pendingUser={chat.pendingUser}
                draft={chat.draft}
                streaming={chat.streaming}
                activeRun={activeRun}
                startedAtMs={activeRun ? activeRun.started_at * 1000 : chat.turnStartedAtMs}
                stopped={chat.stopped}
                onStop={chat.stop}
                canStop={!!chat.runId}
                loading={chat.historyLoading}
                loadingFailed={!!chat.historyError && !isNotFound(chat.historyError)}
                onRetry={() => void chat.refetchHistory()}
                onResolved={reportResolved}
                onAskAgain={archived ? undefined : askAgain}
                onFollowUp={archived ? undefined : pickPrompt}
                onRegenerate={archived ? undefined : () => void chat.regenerate()}
                regenerating={chat.regenerating}
                onFeedback={archived ? undefined : (messageId, rating) => void chat.setFeedback(messageId, rating)}
                feedbackBusyId={chat.feedbackBusyId}
                showRaw={showRaw}
                readOnly={readOnly || archived}
                locale={displayLocale}
              />
            )}
          </div>
          <div className="flex-none border-t border-border px-3 pb-3 pt-2.5">
            {archived ? (
              <ArchivedThreadNotice
                busy={organization.busy}
                onUnarchive={!readOnly && conversationId ? () => organization.organize(conversationId, 'unarchive') : undefined}
              />
            ) : null}
            <AssistantComposer
              disabled={composerDisabled}
              agent={agent}
              agents={agentsList}
              connections={connections}
              onPickAgent={onPickAgent}
              placeholder={pagePlaceholder}
              input={chat.input}
              onInputChange={chat.setInput}
              inputRef={chat.inputRef}
              onSend={() => { if (!composerDisabled) void chat.send() }}
              onStop={chat.stop}
              streaming={activeStreaming}
              canStop={!!chat.runId}
              voiceInputEnabled={chat.voiceInputEnabled}
              voiceState={chat.voiceState}
              onVoiceText={chat.appendTranscript}
              onVoiceError={chat.setLastError}
              onVoiceStateChange={chat.setVoiceRecorderState}
              attachments={chat.attachments}
              onAttach={chat.attachFiles}
              onDetach={chat.detachAttachment}
              error={chat.lastError}
              onDismissError={chat.dismissError}
              contextChips={
                <span
                  data-testid="ask-page-context"
                  dir="auto"
                  className="inline-flex h-[22px] max-w-[min(100%,18rem)] items-center gap-1 rounded-md border border-border bg-card/70 px-2 text-[11.5px] text-muted-foreground"
                >
                  <Layers className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{chipText}</span>
                </span>
              }
            />
          </div>
        </div>
      </AttachmentPreviews.Provider>
    </OpenPageContext.Provider>
  )
}

/** The docked Ask panel; `GlobalChatPanel` re-exports it from its old path. */
export function AskPanel({
  open,
  onOpenChange,
  initialMessage,
  onInitialMessageSent,
  focus,
  instant = false,
}: AskPanelProps) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const contentRef = useRef<HTMLDivElement>(null)
  const { managedInstance } = useFeatureFlags()
  const { canWrite } = useWorkspace()
  const readOnly = !canWrite

  const [view, setView] = useState<'chat' | 'history' | 'knowledge'>('chat')
  // Bumped on every new-thread click, agent switch and thread pick so the
  // composer refocuses even when conversationId itself doesn't change.
  const [focusBump, setFocusBump] = useState(0)
  const [persisted, setPersisted] = useState<PersistedState>(() => readState())

  const agentsQuery = useQuery({
    queryKey: ['agents'],
    queryFn: () => agents.list(true),
    enabled: open && !managedInstance,
    staleTime: 1000 * 30,
  })
  const nonManagedList = managedInstance ? undefined : agentsQuery.data
  // A saved choice counts only while that agent still exists; otherwise the
  // default is looked up, as when nothing was saved.
  const savedAgentExists = Boolean(
    persisted.agentId && nonManagedList?.some((item) => item.id === persisted.agentId),
  )
  const defaultAgentQuery = useQuery({
    queryKey: ['agents-default'],
    queryFn: () => agents.getDefault(),
    enabled: open && (managedInstance || !savedAgentExists),
    retry: false,
    staleTime: 1000 * 60,
  })
  const defaultAgent = defaultAgentQuery.data
  const defaultChecked = defaultAgentQuery.isFetched
  // A message from elsewhere waits until we know which agent gets it: the
  // saved choice, or the default once that lookup is done (failed counts as done).
  const agentSettled = savedAgentExists || defaultChecked

  const managedAgents = useMemo<Agent[]>(
    () => (defaultAgent ? [defaultAgent] : EMPTY_AGENTS),
    [defaultAgent],
  )
  const allAgents = managedInstance ? managedAgents : (nonManagedList ?? EMPTY_AGENTS)
  const agentsList = useMemo(
    () => allAgents.filter((item) => !item.is_archived),
    [allAgents],
  )
  const loadingAgents = managedInstance ? false : agentsQuery.isLoading
  const loading = managedInstance ? open && !defaultChecked : loadingAgents
  const agentsError = managedInstance
    ? defaultAgentQuery.isError && !isNotFound(defaultAgentQuery.error)
    : agentsQuery.isError
  const noAgent = managedInstance
    ? defaultChecked && !defaultAgent
    : Boolean(nonManagedList && allAgents.length === 0)

  // Resolve which agent is active: persisted choice, default, first in list.
  const activeAgent = useMemo<Agent | undefined>(() => {
    if (managedInstance) return defaultAgent
    if (allAgents.length === 0) return undefined
    if (persisted.agentId) {
      const hit = allAgents.find((item) => item.id === persisted.agentId)
      if (hit) return hit
    }
    if (defaultAgent) {
      const hit = allAgents.find((item) => item.id === defaultAgent.id)
      if (hit) return hit
    }
    return agentsList[0] ?? allAgents[0]
  }, [managedInstance, allAgents, agentsList, persisted.agentId, defaultAgent])

  const conversationId = activeAgent
    ? persisted.conversationByAgent?.[activeAgent.id] ?? null
    : null

  const agentsById = useMemo(() => {
    const map: Record<string, Agent> = {}
    for (const item of allAgents) map[item.id] = item
    return map
  }, [allAgents])

  const connectionsQuery = useQuery({
    queryKey: ['agent-connections'],
    queryFn: () => agents.connections.list(),
    enabled: open && !managedInstance && !!activeAgent,
    staleTime: 60_000,
  })
  const connections = managedInstance ? undefined : connectionsQuery.data

  function setConversationForActive(cid: string | null) {
    if (!activeAgent) return
    setPersisted((prev) => {
      const next = { ...prev, conversationByAgent: { ...(prev.conversationByAgent || {}) } }
      if (cid === null) delete next.conversationByAgent![activeAgent.id]
      else next.conversationByAgent![activeAgent.id] = cid
      writeState(next)
      return next
    })
  }

  // A run picked from the agent button: its agent and its conversation.
  const [focusSource, setFocusSource] = useState<number | null>(null)
  if (focus && focus.nonce !== focusSource) {
    setFocusSource(focus.nonce)
    const agentId = focus.agentId || persisted.agentId || activeAgent?.id
    if (agentId) {
      const next = {
        ...persisted,
        agentId,
        conversationByAgent: { ...(persisted.conversationByAgent || {}), [agentId]: focus.conversationId },
      }
      writeState(next)
      setPersisted(next)
      setView('chat')
    }
  }

  function selectAgent(id: string) {
    setPersisted((prev) => {
      const next = { ...prev, agentId: id }
      writeState(next)
      return next
    })
    setView('chat')
    setFocusBump((n) => n + 1)
  }

  function startNewConversation() {
    setConversationForActive(null)
    setView('chat')
    setFocusBump((n) => n + 1)
  }

  // When the panel opens, default the inner view to chat (history is opt-in).
  // The conversation itself is not reset: only New thread starts a new one.
  const [panelSource, setPanelSource] = useState<{ open: typeof open } | null>(null)
  if (!panelSource || panelSource.open !== open) {
    setPanelSource({ open })
    if (open) {
      setView('chat')
      setFocusBump((n) => n + 1)
    }
  }

  function openHistory() {
    if (view === 'history') {
      setView('chat')
      return
    }
    setView('history')
    void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
  }

  function openKnowledge() {
    setView((current) => (current === 'knowledge' ? 'chat' : 'knowledge'))
  }

  function pickConversation(conversation: AgentConversation) {
    const knownAgent = allAgents.some((item) => item.id === conversation.agent_id)
    const targetAgentId = knownAgent ? conversation.agent_id : activeAgent?.id
    if (!targetAgentId) return
    qc.setQueryData(['agent-conversations', 'detail', conversation.id], conversation)
    setPersisted((prev) => {
      const next = {
        ...prev,
        agentId: targetAgentId,
        conversationByAgent: {
          ...(prev.conversationByAgent || {}),
          [targetAgentId]: conversation.id,
        },
      }
      writeState(next)
      return next
    })
    setView('chat')
    setFocusBump((n) => n + 1)
  }

  function expandToWorkspace() {
    const agentId = activeAgent?.id
    if (conversationId) {
      const params = new URLSearchParams({ thread: conversationId })
      if (agentId) params.set('agent', agentId)
      navigate(`/assistant?${params.toString()}`)
    } else if (agentId) {
      navigate(`/assistant/new?agent=${encodeURIComponent(agentId)}`)
    } else {
      navigate('/assistant/new')
    }
    onOpenChange(false)
  }

  // Page context changes with the route, and page registrations update in
  // their own effects: read the effective snapshot after those effects run.
  const locale = i18n.resolvedLanguage ?? i18n.language
  const fallbackPageLabel = t('agents.askPanel.thisPage', { defaultValue: 'This page' })
  const [pageContext, setPageContext] = useState<Record<string, unknown> | null>(
    () => getEffectivePageChatContext() ?? null,
  )
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPageContext(getEffectivePageChatContext() ?? null)
  }, [location.key, location.pathname, location.search])
  const pageInfo = useMemo(
    () => derivePageInfo(pageContext, location.pathname, locale, fallbackPageLabel),
    [pageContext, location.pathname, locale, fallbackPageLabel],
  )

  const activeAgentLabel = activeAgent ? agentLabel(activeAgent, t) : null
  const dialogTitle = activeAgentLabel
    ? t('agents.askPanel.dialogTitle', {
        name: activeAgentLabel,
        defaultValue: `Ask ${activeAgentLabel}`,
      })
    : t('agents.globalChat.title', { defaultValue: 'Agent' })
  const modelLabel = managedInstance ? null : agentModelLabel(activeAgent, connections)
  const canSwitchAgent = !managedInstance && !loading && agentsList.length > 1

  const historyLabel = t('agents.askPanel.history', { defaultValue: 'Thread history' })
  const newThreadLabel = t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })
  const expandLabel = t('agents.askPanel.expand', { defaultValue: 'Expand to workspace' })
  const closeLabel = t('agents.askPanel.close', { defaultValue: 'Close assistant' })
  const selectAgentLabel = t('agents.globalChat.selectAgent', { defaultValue: 'Select agent' })
  const chooseAgentLabel = t('agents.workspace.composer.chooseAgent', { defaultValue: 'Choose agent' })
  const retryLabel = t('agents.workspace.retry', { defaultValue: 'Try again' })
  const loadingLabel = t('common.loading', { defaultValue: 'Loading...' })

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          aria-hidden="true"
          className={cn(
            'fixed inset-0 z-50 bg-background/45 backdrop-blur-[2px]',
            !instant &&
              'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 motion-reduce:animate-none',
          )}
        />
        <DialogPrimitive.Content
          ref={contentRef}
          aria-describedby={undefined}
          data-testid="ask-panel"
          data-chat-mode="docked"
          onOpenAutoFocus={(event) => {
            const input = contentRef.current?.querySelector<HTMLTextAreaElement>('textarea')
            if (!input) return
            event.preventDefault()
            input.focus()
          }}
          className={cn(
            'fixed z-50 flex flex-col overflow-hidden bg-background outline-none',
            'inset-0 h-dvh w-full',
            'md:inset-y-3 md:end-3 md:start-auto md:h-auto md:w-[min(600px,calc(100vw-1.5rem))] md:rounded-[18px]',
            'md:border md:border-border md:bg-card/85 md:shadow-[0_36px_90px_-30px_rgb(0_0_0/0.55),0_4px_14px_-6px_rgb(0_0_0/0.3)] md:backdrop-blur-xl',
            'motion-reduce:transition-none',
            !instant &&
              'data-[state=open]:animate-in data-[state=closed]:animate-out duration-200 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right rtl:data-[state=closed]:slide-out-to-left rtl:data-[state=open]:slide-in-from-left motion-reduce:animate-none',
          )}
        >
          <DialogPrimitive.Title className="sr-only">{dialogTitle}</DialogPrimitive.Title>

          <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border pe-2 ps-3.5">
            {activeAgent ? <AgentMark agent={activeAgent} size="md" /> : null}
            {activeAgent ? (
              canSwitchAgent ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={selectAgentLabel}
                      className="-ms-1 flex min-h-11 min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 text-start transition-colors motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[13.5px] font-semibold leading-tight text-foreground">
                          {activeAgentLabel}
                        </span>
                        {modelLabel ? (
                          <span className="truncate text-xs leading-tight text-muted-foreground">
                            {modelLabel}
                          </span>
                        ) : null}
                      </span>
                      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" sideOffset={6} className="w-64 max-w-[calc(100vw-1.5rem)]">
                    <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
                      {chooseAgentLabel}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {agentsList.map((item) => {
                      const active = item.id === activeAgent.id
                      const label = agentLabel(item, t)
                      const itemModel = agentModelLabel(item, connections)
                      return (
                        <DropdownMenuItem
                          key={item.id}
                          onClick={() => selectAgent(item.id)}
                          className="flex items-start gap-2 py-2"
                        >
                          <AgentMark agent={item} size="sm" className="mt-0.5" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-medium text-foreground">{label}</span>
                              {item.is_default ? (
                                <span className="shrink-0 rounded border border-border px-1 py-px text-[10px] font-medium text-muted-foreground">
                                  {t('agents.defaultBadge', { defaultValue: 'Default' })}
                                </span>
                              ) : null}
                            </span>
                            {itemModel ? (
                              <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                                {itemModel}
                              </span>
                            ) : null}
                          </span>
                          {active ? (
                            <Check className="mt-1 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                          ) : null}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13.5px] font-semibold leading-tight text-foreground">
                    {activeAgentLabel}
                  </span>
                  {modelLabel ? (
                    <span className="truncate text-xs leading-tight text-muted-foreground">{modelLabel}</span>
                  ) : null}
                </div>
              )
            ) : (
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground">
                {t('agents.globalChat.title', { defaultValue: 'Agent' })}
              </span>
            )}

            {readOnly ? (
              <StatusChip tone="neutral" dot data-testid="ask-read-only">
                {t('agents.workspace.readOnly.badge', { defaultValue: 'Read only' })}
              </StatusChip>
            ) : null}

            <span className="flex-1" />

            {activeAgent ? (
              <div className="flex shrink-0 items-center gap-0.5">
                <Hint label={historyLabel}>
                  <button
                    type="button"
                    onClick={openHistory}
                    aria-label={historyLabel}
                    aria-expanded={view === 'history'}
                    data-testid="ask-history-button"
                    className={cn(HEADER_BUTTON, view === 'history' && 'bg-muted text-foreground')}
                  >
                    <History className="size-4" aria-hidden="true" />
                  </button>
                </Hint>
                <Hint label={newThreadLabel}>
                  <button
                    type="button"
                    onClick={startNewConversation}
                    aria-label={newThreadLabel}
                    data-testid="ask-new-thread"
                    className={HEADER_BUTTON}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </button>
                </Hint>
                {managedInstance ? (
                  <Hint label={t('agents.knowledge.title', { defaultValue: 'Knowledge base' })}>
                    <button
                      type="button"
                      onClick={openKnowledge}
                      aria-label={t('agents.knowledge.title', { defaultValue: 'Knowledge base' })}
                      aria-expanded={view === 'knowledge'}
                      data-testid="ask-knowledge-button"
                      className={cn(HEADER_BUTTON, view === 'knowledge' && 'bg-muted text-foreground')}
                    >
                      <BookOpen className="size-4" aria-hidden="true" />
                    </button>
                  </Hint>
                ) : null}
                <Hint label={expandLabel}>
                  <button
                    type="button"
                    onClick={expandToWorkspace}
                    aria-label={expandLabel}
                    data-testid="ask-expand"
                    className={HEADER_BUTTON}
                  >
                    <ArrowUpRight className="size-4" aria-hidden="true" />
                  </button>
                </Hint>
              </div>
            ) : null}

            <Hint label={closeLabel}>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label={closeLabel}
                  data-testid="ask-close"
                  className={HEADER_BUTTON}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </DialogPrimitive.Close>
            </Hint>
          </header>

          {loading ? (
            <div
              className="flex flex-1 items-center justify-center text-muted-foreground"
              role="status"
              data-testid="ask-loading"
            >
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span className="sr-only">{loadingLabel}</span>
            </div>
          ) : agentsError ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center"
              role="alert"
              data-testid="ask-agents-error"
            >
              <AlertCircle className="size-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              <p className="text-[13px] text-muted-foreground">
                {t('agents.workspace.loadFailed', { defaultValue: "Couldn't load your agents." })}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (managedInstance) void defaultAgentQuery.refetch()
                  else void agentsQuery.refetch()
                }}
                className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
              >
                {retryLabel}
              </button>
            </div>
          ) : noAgent ? (
            <div
              className="flex flex-1 flex-col items-center justify-center px-6 text-center"
              data-testid="ask-unavailable"
            >
              <span className="mb-3 grid size-9 place-items-center rounded-[10px] border border-border bg-card text-muted-foreground">
                <Sparkles className="size-4" aria-hidden="true" />
              </span>
              <p className="max-w-[360px] text-[13.5px] leading-[1.55] text-muted-foreground">
                {managedInstance
                  ? t('agents.globalChat.managedUnavailable', {
                      defaultValue: "The assistant isn't available right now. Try again in a moment.",
                    })
                  : t('agents.askPanel.noAgents', {
                      defaultValue:
                        'No agent available. Create one on the Agents page to ask about this page.',
                    })}
              </p>
              {!managedInstance ? (
                <Link
                  to="/agents"
                  className="mt-2 inline-flex min-h-11 items-center text-[13px] text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8"
                >
                  {t('agents.globalChat.openAgents', { defaultValue: 'Go to Agents' })}
                </Link>
              ) : null}
            </div>
          ) : activeAgent && view === 'history' ? (
            <AskHistory
              agentsById={agentsById}
              activeConversationId={conversationId}
              onPick={pickConversation}
              readOnly={readOnly}
            />
          ) : activeAgent && view === 'knowledge' ? (
            <div className="flex-1 overflow-y-auto p-4" data-testid="ask-knowledge">
              <KnowledgeSection agentId={activeAgent.id} />
            </div>
          ) : activeAgent ? (
            <AskChat
              key={activeAgent.id}
              agent={activeAgent}
              agents={managedInstance ? EMPTY_AGENTS : agentsList}
              connections={connections}
              onPickAgent={managedInstance ? undefined : selectAgent}
              conversationId={conversationId}
              initialMessage={agentSettled ? initialMessage : null}
              onInitialMessageSent={onInitialMessageSent}
              focusSignal={focusBump}
              pageInfo={pageInfo}
              onConversationCreated={(id) => setConversationForActive(id)}
              onConversationMissing={(id) => {
                if (id === conversationId) setConversationForActive(null)
              }}
              showRaw={!managedInstance}
              readOnly={readOnly}
            />
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
