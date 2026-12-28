import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, Layers, Loader2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { agents } from '@/lib/api'
import type { Agent, AgentConversation, AgentMessage, AgentRunNow } from '@/lib/api'
import { ACTIVE_RUNS_KEY, useActiveRuns, useUnreadAnswers } from '@/hooks/use-active-runs'
import { MY_QUOTAS_KEY, useMyQuotas } from '@/hooks/use-quota'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { useWorkspace } from '@/contexts/workspace-context'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useDateLocale, useDisplayLocale } from '@/hooks/use-display-locale'
import { AttachmentPreviews } from '@/components/agents/attachment-previews'
import { OpenPageContext } from '@/lib/agent-navigation'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThreadRail } from '@/components/assistant/thread-rail'
import { ArchivedThreadNotice, CustomSnoozeDialog } from '@/components/assistant/thread-lifecycle-controls'
import { useThreadOrganization } from '@/components/assistant/use-thread-organization'
import { threadReadInterval, threadShelf, threadShelfLabel } from '@/components/assistant/thread-lifecycle'
import { ThreadHeader, type ThreadHeaderStatus } from '@/components/assistant/thread-header'
import { ThreadTimeline } from '@/components/assistant/thread-timeline'
import { proposalAnchorId } from '@/components/assistant/timeline-model'
import { AssistantComposer } from '@/components/assistant/composer'
import { ContextCard } from '@/components/assistant/context-card'
import { DraftHero } from '@/components/assistant/draft-hero'
import { useAssistantChat } from '@/components/assistant/use-assistant-chat'
import {
  agentModelLabel,
  agentProviderLabel,
  formatClock,
  formatWorkedDuration,
  isNotFound,
  turnDurationSeconds,
} from '@/components/assistant/format'
import {
  latestProposalState,
  proposalCandidatesFromMessages,
  proposalKindLabel,
  proposalSummaryLine,
  type ProposalCandidate,
} from '@/components/assistant/proposal-summary'
import { activityLabel, stepLabel } from '@/components/assistant/work-labels'
import { useNowSeconds } from '@/components/assistant/use-now'
import { cn } from '@/lib/utils'
import '@/components/assistant/assistant.css'

export interface AssistantWorkspaceProps {
  threadId: string | null
  agentId: string | null
  onSelectThread: (id: string, agentId?: string | null, options?: { replace?: boolean }) => void
  onNewThread: (agentId?: string | null, options?: { replace?: boolean }) => void
  onChangeAgent: (agentId: string) => void
}

function ComposerContextChips({ workspaceName, currency }: { workspaceName?: string; currency?: string }) {
  const { i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  const month = new Date().toLocaleDateString(locale, { month: 'short', year: 'numeric' })
  const chip = 'inline-flex h-[22px] items-center gap-1 rounded-md border border-border px-2 text-[11.5px] text-muted-foreground'
  return (
    <>
      {workspaceName ? (
        <span className={chip}>
          <Layers className="size-3" aria-hidden="true" />
          {workspaceName}
        </span>
      ) : null}
      <span className={chip}>{month}</span>
      {currency ? <span className={chip}>{currency}</span> : null}
    </>
  )
}

function lastAnswerFacts(
  history: AgentMessage[],
): { seconds: number | null; steps: number; stopped: boolean } | null {
  let lastUserIndex = -1
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'user') {
      lastUserIndex = i
      break
    }
  }
  const after = lastUserIndex >= 0 ? history.slice(lastUserIndex + 1) : history
  const assistant = after.filter((message) => message.role === 'assistant')
  const question = lastUserIndex >= 0 ? history[lastUserIndex] : undefined
  const stopped = question?.turn_stopped === true
  if (assistant.length === 0) {
    if (!stopped) return null
    return { seconds: turnDurationSeconds(question, []), steps: 0, stopped }
  }
  const seconds = turnDurationSeconds(question, assistant)
  const steps = assistant.reduce((total, message) => total + (message.tool_calls?.length ?? 0), 0)
  return { seconds, steps, stopped }
}

function currentDraftStep(
  draft: ReturnType<typeof useAssistantChat>['draft'],
  activeRun: AgentRunNow | null,
  t: ReturnType<typeof useTranslation>['t'],
): { label: string; done: number; total: number } {
  const tools = draft ? draft.rounds.flatMap((round) => round.tools) : []
  const pending = tools.find((tool) => !tool.result)
  const done = tools.filter((tool) => tool.result).length
  if (pending) return { label: stepLabel(pending.name, t), done, total: tools.length }
  return { label: activityLabel(activeRun?.activity, t), done, total: tools.length }
}

/**
 * The three-pane Assistant workspace: thread rail, the active thread or the
 * new-thread draft, the glass composer and the context card. It owns the
 * workspace's real data; navigation stays with the page through callbacks so
 * the same pieces can be reused by the Ask panel.
 */
export function AssistantWorkspace({
  threadId,
  agentId,
  onSelectThread,
  onNewThread,
  onChangeAgent,
}: AssistantWorkspaceProps) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { current: workspace, workspaces, switchWorkspace, canWrite } = useWorkspace()
  const { managedInstance } = useFeatureFlags()
  const displayLocale = useDisplayLocale()
  const dateLocale = useDateLocale()
  const isWide = useMediaQuery('(min-width: 1280px)')

  const [railOpen, setRailOpen] = useState(false)
  const [contextWideOpen, setContextWideOpen] = useState(true)
  const [contextSheetOpen, setContextSheetOpen] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const isAtBottomRef = useRef(true)
  const missingThreadRef = useRef<string | null>(null)

  const [renameId, setRenameId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const organization = useThreadOrganization()

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250)
    return () => clearTimeout(id)
  }, [searchInput])

  useEffect(() => {
    if (missingThreadRef.current && missingThreadRef.current !== threadId) missingThreadRef.current = null
  }, [threadId])

  const agentsQuery = useQuery({
    queryKey: ['agents'],
    queryFn: () => agents.list(true),
    enabled: !managedInstance,
    staleTime: 30_000,
  })
  const defaultAgentQuery = useQuery({
    queryKey: ['agents-default'],
    queryFn: () => agents.getDefault(),
    enabled: managedInstance,
    retry: false,
    staleTime: 60_000,
  })
  const allAgents = useMemo<Agent[]>(() => {
    if (managedInstance) return defaultAgentQuery.data ? [defaultAgentQuery.data] : []
    return agentsQuery.data ?? []
  }, [managedInstance, defaultAgentQuery.data, agentsQuery.data])
  const agentsList = useMemo<Agent[]>(
    () => allAgents.filter((agent) => !agent.is_archived),
    [allAgents],
  )
  const agentsLoading = managedInstance ? defaultAgentQuery.isLoading : agentsQuery.isLoading
  const agentsError = managedInstance
    ? defaultAgentQuery.isError && !isNotFound(defaultAgentQuery.error)
    : agentsQuery.isError
  const agentsById = useMemo(() => {
    const map: Record<string, Agent> = {}
    for (const agent of allAgents) map[agent.id] = agent
    return map
  }, [allAgents])

  const conversationsQuery = useQuery({
    queryKey: ['agent-conversations', 'list', debouncedSearch],
    queryFn: () => agents.conversations.list(undefined, 50, debouncedSearch || undefined),
    enabled: !agentsLoading && allAgents.length > 0,
    staleTime: 10_000,
    refetchInterval: (query) => threadReadInterval(query.state.data),
  })
  const archivedQuery = useQuery({
    queryKey: ['agent-conversations', 'archived', debouncedSearch],
    queryFn: () => agents.conversations.list(undefined, 50, debouncedSearch || undefined, 'only'),
    enabled: !agentsLoading && allAgents.length > 0,
    staleTime: 10_000,
    refetchInterval: (query) => threadReadInterval(query.state.data),
  })
  const conversations = useMemo(() => [
    ...(conversationsQuery.data ?? []).filter((thread) => !thread.archived_at),
    ...(archivedQuery.data ?? []).filter((thread) => thread.archived_at),
  ], [conversationsQuery.data, archivedQuery.data])

  const threadQuery = useQuery({
    queryKey: ['agent-conversations', 'detail', threadId],
    queryFn: () => agents.conversations.get(threadId as string),
    enabled: !!threadId,
    staleTime: 10_000,
    retry: (count, err) => !isNotFound(err) && count < 1,
    refetchInterval: (query) => threadReadInterval(query.state.data ? [query.state.data] : undefined),
  })

  const activeRuns = useActiveRuns(!agentsLoading && allAgents.length > 0)
  const unreadAnswers = useUnreadAnswers(true)
  const unreadIds = useMemo(
    () => unreadAnswers.map((item) => item.conversation_id),
    [unreadAnswers],
  )
  const pendingQuery = useQuery({
    queryKey: ['agent-pending-proposals'],
    queryFn: () => agents.proposals.pending(),
    enabled: !agentsLoading && allAgents.length > 0,
    staleTime: 15_000,
  })
  const resolutionsQuery = useQuery({
    queryKey: ['agent-proposals', threadId],
    queryFn: () => agents.proposals.list(threadId as string),
    enabled: !!threadId,
    staleTime: 10_000,
  })
  const connectionsQuery = useQuery({
    queryKey: ['agent-connections'],
    queryFn: () => agents.connections.list(),
    enabled: !managedInstance && allAgents.length > 0,
    staleTime: 60_000,
  })
  const { data: quotas } = useMyQuotas()

  const activeConversation: AgentConversation | undefined = useMemo(() => {
    if (!threadId) return undefined
    if (threadQuery.data?.id === threadId) return threadQuery.data
    return conversations.find((item) => item.id === threadId)
  }, [threadId, threadQuery.data, conversations])

  const archived = !!activeConversation?.archived_at
  const activeAgent = useMemo<Agent | null>(() => {
    if (allAgents.length === 0) return null
    if (threadId && activeConversation) {
      const threadAgent = allAgents.find((agent) => agent.id === activeConversation.agent_id)
      if (threadAgent) return threadAgent
    }
    if (agentId) {
      const picked = allAgents.find((agent) => agent.id === agentId)
      if (picked) return picked
    }
    if (threadId && agentId) {
      const picked = allAgents.find((agent) => agent.id === agentId)
      if (picked) return picked
    }
    return agentsList.find((agent) => agent.is_default) ?? agentsList[0] ?? null
  }, [allAgents, agentsList, threadId, activeConversation, agentId])

  const reportMissingThread = useCallback(
    (id: string) => {
      if (missingThreadRef.current === id) return
      missingThreadRef.current = id
      onNewThread(undefined, { replace: true })
    },
    [onNewThread],
  )

  useEffect(() => {
    if (threadId && threadQuery.isError && isNotFound(threadQuery.error)) reportMissingThread(threadId)
  }, [threadId, threadQuery.isError, threadQuery.error, reportMissingThread])

  const openPage = useCallback((url: string) => navigate(url), [navigate])

  const chat = useAssistantChat({
    agent: activeAgent,
    conversationId: threadId,
    onConversationCreated: (id) => {
      setSearchInput('')
      setDebouncedSearch('')
      onSelectThread(id, activeAgent?.id, { replace: true })
    },
    onConversationMissing: (id) => reportMissingThread(id),
    onOpenPage: openPage,
    readOnly: !canWrite || archived,
  })
  const setComposerInput = chat.setInput
  const focusComposer = chat.focusInput

  const knowledgeQuery = useQuery({
    queryKey: ['agent-knowledge', activeAgent?.id],
    queryFn: () => agents.knowledge.list(activeAgent!.id),
    enabled: !!activeAgent,
    staleTime: 60_000,
  })
  const memoryQuery = useQuery({
    queryKey: ['agent-memory', activeAgent?.id],
    queryFn: () => agents.memory.list(activeAgent!.id),
    enabled: !!activeAgent,
    staleTime: 60_000,
  })
  const toolsQuery = useQuery({
    queryKey: ['agent-tools', activeAgent?.id],
    queryFn: () => agents.tools(activeAgent!.id),
    enabled: !!activeAgent,
    staleTime: 60_000,
  })
  const routinesQuery = useQuery({
    queryKey: ['agent-routines', activeAgent?.id],
    queryFn: () => agents.routines.list(activeAgent!.id),
    enabled: !!activeAgent,
    staleTime: 60_000,
  })

  const knowledgeCount = knowledgeQuery.data?.items.length ?? activeAgent?.knowledge_count ?? undefined
  const memoryCount = memoryQuery.data ? memoryQuery.data.mine.length + memoryQuery.data.general.length : undefined
  const toolsEnabled = toolsQuery.data ? toolsQuery.data.tools.filter((tool) => tool.enabled).length : undefined
  const routinesCount = routinesQuery.data ? routinesQuery.data.length : undefined

  const hasLiveContent = !!(chat.draft || chat.pendingUser || chat.stopped)
  const isDraftView =
    !archived && !hasLiveContent &&
    (!threadId ||
      (!threadQuery.isLoading &&
        !chat.historyLoading &&
        chat.history.length === 0))

  const activeRun = threadId && !archived ? activeRuns.find((run) => run.conversation_id === threadId) ?? null : null
  const activeStreaming = !archived && (chat.streaming || !!activeRun)
  const nowMs = useNowSeconds(activeStreaming)
  const elapsedSeconds = activeRun
    ? Math.max(0, Math.floor(nowMs / 1000 - activeRun.started_at))
    : chat.turnStartedAtMs
      ? Math.max(0, Math.floor((nowMs - chat.turnStartedAtMs) / 1000))
      : 0

  const proposalCandidates = useMemo(() => proposalCandidatesFromMessages(chat.history), [chat.history])
  const pendingForConversation = useMemo(() => {
    if (!threadId || pendingQuery.data === undefined) return undefined
    const set = new Set<string>()
    for (const item of pendingQuery.data) {
      if (item.conversation_id === threadId) set.add(item.tool_call_id)
    }
    return set
  }, [threadId, pendingQuery.data])
  const proposalState = useMemo(
    () =>
      latestProposalState(
        proposalCandidates,
        threadId ? resolutionsQuery.data : undefined,
        threadId ? pendingForConversation : undefined,
      ),
    [proposalCandidates, threadId, resolutionsQuery.data, pendingForConversation],
  )
  const pendingCandidate: ProposalCandidate | null =
    proposalState.state === 'pending' ? proposalState.candidate : null
  const latestResolution =
    proposalState.state === 'applied' ||
    proposalState.state === 'dismissed' ||
    proposalState.state === 'undone'
      ? proposalState
      : null
  const pendingProposalInfo = pendingCandidate
    ? {
        toolCallId: pendingCandidate.toolCallId,
        title: t('agents.workspace.context.proposalTitle', {
          kind: proposalKindLabel(pendingCandidate.data.kind, t),
          defaultValue: `${proposalKindLabel(pendingCandidate.data.kind, t)} proposal`,
        }),
        detail: proposalSummaryLine(pendingCandidate.data, displayLocale),
      }
    : null
  const resolutionInfo = latestResolution
    ? {
        status: latestResolution.resolution.status,
        detail: proposalSummaryLine(latestResolution.candidate.data, displayLocale),
      }
    : null

  const lastAnswer = useMemo(() => lastAnswerFacts(chat.history), [chat.history])
  const stoppedState = !!chat.stopped || !!lastAnswer?.stopped

  const workingLabel = t('agents.workspace.status.working', {
    time: formatClock(elapsedSeconds),
    defaultValue: `Working · ${formatClock(elapsedSeconds)}`,
  })
  const shelf = activeConversation ? threadShelf(activeConversation, activeStreaming) : null
  const lifecycleStatus: ThreadHeaderStatus | null =
    shelf === 'archived' || shelf === 'snoozed' || shelf === 'settled' || shelf === 'needsYou'
      ? {
          tone: shelf === 'needsYou' ? 'warn' : 'neutral',
          label: threadShelfLabel(shelf, t),
          icon: ({ archived: 'archive', snoozed: 'moon', settled: 'check', needsYou: 'clock' } as const)[shelf],
        }
      : null
  const headerStatus: ThreadHeaderStatus | null = lifecycleStatus ?? (activeStreaming
    ? { tone: 'run', label: workingLabel, spinning: true }
    : proposalState.state === 'pending'
      ? {
          tone: 'warn',
          label: t('agents.workspace.status.waiting', { defaultValue: 'Waiting for you' }),
          icon: 'clock',
        }
      : stoppedState
        ? { tone: 'neutral', label: t('agents.workspace.status.stopped', { defaultValue: 'Stopped' }), icon: 'stop' }
        : proposalState.state === 'applied'
          ? { tone: 'ok', label: t('agents.workspace.status.applied', { defaultValue: 'Applied' }), icon: 'check' }
          : proposalState.state === 'dismissed'
            ? { tone: 'neutral', label: t('agents.workspace.status.dismissed', { defaultValue: 'Dismissed' }), icon: 'x' }
            : proposalState.state === 'undone'
              ? { tone: 'neutral', label: t('agents.workspace.status.undone', { defaultValue: 'Undone' }), icon: 'x' }
              : lastAnswer && (lastAnswer.seconds != null || lastAnswer.steps > 0)
              ? {
                  tone: 'ok',
                  label:
                    lastAnswer.seconds != null
                      ? t('agents.workspace.status.answered', {
                          time: formatWorkedDuration(lastAnswer.seconds, displayLocale),
                          defaultValue: `Answered in ${formatWorkedDuration(lastAnswer.seconds, displayLocale)}`,
                        })
                      : t('agents.workspace.status.answeredShort', { defaultValue: 'Answered' }),
                  icon: 'check',
                }
              : null)

  const contextStatus = activeStreaming
    ? { tone: 'run' as const, label: workingLabel }
    : stoppedState
      ? { tone: 'neutral' as const, label: t('agents.workspace.status.stopped', { defaultValue: 'Stopped' }) }
      : null

  const draftStep = currentDraftStep(chat.draft, activeRun, t)

  const reportResolved = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['agent-pending-proposals'] })
    void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
    if (threadId) void qc.invalidateQueries({ queryKey: ['agent-proposals', threadId] })
    void qc.invalidateQueries({ queryKey: ACTIVE_RUNS_KEY })
    void qc.invalidateQueries({ queryKey: MY_QUOTAS_KEY })
  }, [qc, threadId])

  const focusProposal = useCallback(() => {
    if (!pendingCandidate) return
    setContextSheetOpen(false)
    const element = document.getElementById(proposalAnchorId(pendingCandidate.toolCallId))
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    ;(element as HTMLElement | null)?.focus({ preventScroll: true })
  }, [pendingCandidate])

  const askAgain = useCallback(
    (prompt?: string) => {
      if (prompt) setComposerInput(prompt)
      focusComposer()
    },
    [focusComposer, setComposerInput],
  )

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => agents.conversations.rename(id, title.trim()),
    onSuccess: (updated) => {
      qc.setQueryData(['agent-conversations', 'detail', updated.id], updated)
      void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
      setRenameId(null)
    },
    onError: () => {
      toast.error(t('agents.workspace.header.renameFailed', { defaultValue: "Couldn't rename the thread" }))
    },
  })
  const deleteMutation = useMutation({
    mutationFn: (id: string) => agents.conversations.remove(id),
    onSuccess: (_, id) => {
      setDeleteId(null)
      void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
      void qc.invalidateQueries({ queryKey: ['agent-pending-proposals'] })
      if (id === threadId) onNewThread(undefined, { replace: true })
    },
    onError: () => {
      toast.error(t('agents.workspace.header.deleteFailed', { defaultValue: "Couldn't delete the thread" }))
    },
  })

  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      isAtBottomRef.current = true
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [])

  useEffect(() => {
    scrollToBottom()
    if (activeAgent) chat.focusInput()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId])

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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setRailOpen(true)
        requestAnimationFrame(() => searchInputRef.current?.focus())
      } else if (event.key === 'Escape') {
        if (railOpen) setRailOpen(false)
        else if (contextSheetOpen) setContextSheetOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [railOpen, contextSheetOpen])

  const copyLink = async (id: string) => {
    const base = typeof window !== 'undefined' ? window.location.origin : ''
    const params = new URLSearchParams({ thread: id })
    const threadAgent = id === threadId ? activeAgent?.id : conversations.find((item) => item.id === id)?.agent_id
    if (threadAgent) params.set('agent', threadAgent)
    try {
      await navigator.clipboard.writeText(`${base}/assistant?${params.toString()}`)
      toast.success(t('agents.workspace.header.linkCopied', { defaultValue: 'Thread link copied' }))
    } catch {
      toast.error(t('agents.workspace.header.linkCopyFailed', { defaultValue: "Couldn't copy the link" }))
    }
  }

  const openRename = (conversation: AgentConversation) => {
    setRenameDraft(conversation.title ?? '')
    setRenameId(conversation.id)
  }

  const pickAgent = (id: string) => {
    if (isDraftView) {
      onChangeAgent(id)
    } else if (id !== activeAgent?.id) {
      setSearchInput('')
      setDebouncedSearch('')
      onNewThread(id)
    }
  }

  const pickPrompt = useCallback(
    (text: string) => {
      setComposerInput(text)
      requestAnimationFrame(() => focusComposer())
    },
    [focusComposer, setComposerInput],
  )

  const selectThread = (id: string, threadAgentId?: string) => {
    setSearchInput('')
    setDebouncedSearch('')
    setRailOpen(false)
    onSelectThread(id, threadAgentId ?? agentsById[id]?.id ?? null)
  }

  const startNewThread = () => {
    setSearchInput('')
    setDebouncedSearch('')
    setRailOpen(false)
    onNewThread(activeAgent && !activeAgent.is_archived ? activeAgent.id : undefined)
  }

  const toggleContext = () => {
    if (isWide) setContextWideOpen((value) => !value)
    else setContextSheetOpen((value) => !value)
  }
  const contextPressed = isWide ? contextWideOpen : contextSheetOpen
  const closeContext = () => {
    if (isWide) setContextWideOpen(false)
    else setContextSheetOpen(false)
  }

  if (agentsLoading && agentsList.length === 0) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground" data-testid="assistant-loading">
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">{t('common.loading', { defaultValue: 'Loading…' })}</span>
      </div>
    )
  }

  if (agentsError && agentsList.length === 0) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-background px-6 text-center" role="alert">
        <AlertCircle className="size-5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        <h1 className="text-base font-semibold text-foreground">
          {t('agents.workspace.loadFailed', { defaultValue: "Couldn't load your agents." })}
        </h1>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (managedInstance) void defaultAgentQuery.refetch()
            else void agentsQuery.refetch()
          }}
        >
          {t('agents.workspace.retry', { defaultValue: 'Try again' })}
        </Button>
        <Link to="/" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          {t('agents.workspace.rail.back', { defaultValue: 'Back to Securo' })}
        </Link>
      </div>
    )
  }

  return (
    <AttachmentPreviews.Provider value={chat.previewOf}>
      <OpenPageContext.Provider value={openPage}>
        <div
          className={cn(
            'grid h-dvh w-full grid-cols-1 overflow-hidden bg-background text-foreground lg:grid-cols-[304px_minmax(0,1fr)]',
            contextWideOpen
              ? 'xl:grid-cols-[304px_minmax(0,1fr)_316px]'
              : 'xl:grid-cols-[304px_minmax(0,1fr)]',
          )}
        >
          {railOpen ? (
            <div
              className="fixed inset-0 z-40 bg-black/50 lg:hidden"
              onClick={() => setRailOpen(false)}
              aria-hidden="true"
            />
          ) : null}
          <ThreadRail
            workspace={workspace ? { id: workspace.id, name: workspace.name } : null}
            workspaces={workspaces}
            onSwitchWorkspace={(id) => {
              void switchWorkspace(id)
              setRailOpen(false)
            }}
            agents={agentsList}
            agentsById={agentsById}
            conversations={conversations}
            activeRuns={activeRuns}
            unreadIds={unreadIds}
            locale={dateLocale}
            threadActions={{
              onCopy: (id) => void copyLink(id),
              onRename: canWrite ? openRename : undefined,
              onDelete: canWrite ? (thread) => setDeleteId(thread.id) : undefined,
              onOrganize: canWrite ? organization.organize : undefined,
              onCustomSnooze: canWrite ? organization.setCustomThread : undefined,
              busy: organization.busy,
            }}
            activeThreadId={isDraftView && !threadId ? null : threadId}
            newThreadActive={!threadId}
            loadingConversations={conversationsQuery.isLoading || archivedQuery.isLoading}
            searching={searchInput.trim() !== debouncedSearch || (!!debouncedSearch && (conversationsQuery.isFetching || archivedQuery.isFetching))}
            searchInput={searchInput}
            onSearchInputChange={setSearchInput}
            searchInputRef={searchInputRef}
            onSelectThread={selectThread}
            onNewThread={startNewThread}
            open={railOpen}
            onClose={() => setRailOpen(false)}
          />

          <main className="relative flex min-h-0 min-w-0 flex-col overflow-hidden">
            <ThreadHeader
              agent={activeAgent}
              title={
                activeConversation?.title?.trim() ||
                t('agents.workspace.rail.newThread', { defaultValue: 'New thread' })
              }
              status={isDraftView ? null : headerStatus}
              threadId={threadId}
              railOpen={railOpen}
              onOpenRail={() => setRailOpen(true)}
              onCopyLink={threadId ? () => void copyLink(threadId) : undefined}
              contextOpen={contextPressed}
              onToggleContext={toggleContext}
              readOnly={!canWrite}
              conversation={activeConversation}
              working={activeStreaming}
              organizing={organization.busy}
              onOrganize={canWrite ? organization.organize : undefined}
              onCustomSnooze={canWrite ? organization.setCustomThread : undefined}
              onRename={canWrite && !archived && activeConversation ? () => openRename(activeConversation) : undefined}
              onDelete={canWrite && activeConversation ? () => setDeleteId(activeConversation.id) : undefined}
            />

            {!activeAgent ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center" data-testid="no-agents-state">
                <span className="mb-3 grid size-10 place-items-center rounded-xl border border-border bg-card text-muted-foreground">
                  <Sparkles className="size-5" aria-hidden="true" />
                </span>
                <h1 className="text-lg font-semibold text-foreground">
                  {t('agents.workspace.noAgents.title', { defaultValue: 'No agents yet' })}
                </h1>
                <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {t('agents.workspace.noAgents.subtitle', {
                    defaultValue: 'Create an agent to start a thread with your money.',
                  })}
                </p>
                <Button asChild className="mt-4">
                  <Link to="/agents">
                    {t('agents.workspace.noAgents.action', { defaultValue: 'Go to Agents' })}
                  </Link>
                </Button>
              </div>
            ) : isDraftView ? (
              <div className="assistant-scroll flex min-h-0 flex-1 flex-col items-center justify-center gap-7 overflow-y-auto px-4 pb-12 pt-7 sm:px-6">
                <div className="w-full max-w-[720px]">
                  <DraftHero
                    agent={activeAgent}
                    agents={agentsList}
                    connections={connectionsQuery.data}
                    onPickAgent={pickAgent}
                    onPickPrompt={pickPrompt}
                  />
                </div>
                <div className="w-full max-w-[720px]">
                  <AssistantComposer
                    agent={activeAgent}
                    agents={agentsList}
                    connections={connectionsQuery.data}
                    onPickAgent={pickAgent}
                    input={chat.input}
                    onInputChange={chat.setInput}
                    inputRef={chat.inputRef}
                    onSend={() => void chat.send()}
                    onStop={chat.stop}
                    streaming={chat.streaming}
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
                      <ComposerContextChips
                        workspaceName={workspace?.name}
                        currency={workspace?.default_currency}
                      />
                    }
                  />
                </div>
              </div>
            ) : (
              <>
                <div
                  ref={scrollRef}
                  onScroll={handleScroll}
                  className="assistant-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-56 pt-7 sm:px-6"
                >
                  <div className="mx-auto w-full max-w-[720px]">
                    <ThreadTimeline
                      agent={activeAgent}
                      conversationId={threadId}
                      history={chat.history}
                      pendingUser={chat.pendingUser}
                      draft={chat.draft}
                      streaming={chat.streaming}
                      activeRun={activeRun}
                      startedAtMs={
                        activeRun ? activeRun.started_at * 1000 : chat.turnStartedAtMs
                      }
                      stopped={chat.stopped}
                      onStop={chat.stop}
                      canStop={!!chat.runId}
                      loading={
                        chat.historyLoading ||
                        (!!threadId && threadQuery.isLoading && !activeConversation)
                      }
                      loadingFailed={!!chat.historyError && !isNotFound(chat.historyError)}
                      onRetry={() => void chat.refetchHistory()}
                      onResolved={reportResolved}
                      onAskAgain={archived ? undefined : askAgain}
                      onFollowUp={archived ? undefined : pickPrompt}
                      onRegenerate={archived ? undefined : () => void chat.regenerate()}
                      regenerating={chat.regenerating}
                      onFeedback={archived ? undefined : (messageId, rating) => void chat.setFeedback(messageId, rating)}
                      feedbackBusyId={chat.feedbackBusyId}
                      showRaw={!managedInstance}
                      readOnly={!canWrite || archived}
                      locale={displayLocale}
                    />
                  </div>
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-background via-background/85 to-transparent px-4 pb-3 pt-9 sm:px-6">
                  <div className="pointer-events-auto mx-auto w-full max-w-[720px]">
                    {archived ? (
                      <ArchivedThreadNotice
                        busy={organization.busy}
                        onUnarchive={canWrite && threadId ? () => organization.organize(threadId, 'unarchive') : undefined}
                      />
                    ) : null}
                    <AssistantComposer
                      disabled={archived || !activeConversation}
                      agent={activeAgent}
                      agents={agentsList}
                      connections={connectionsQuery.data}
                      onPickAgent={pickAgent}
                      input={chat.input}
                      onInputChange={chat.setInput}
                      inputRef={chat.inputRef}
                      onSend={() => { if (!archived && activeConversation) void chat.send() }}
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
                        <ComposerContextChips
                          workspaceName={workspace?.name}
                          currency={workspace?.default_currency}
                        />
                      }
                    />
                  </div>
                </div>
              </>
            )}
          </main>

          {activeAgent ? (
            <>
              {!isWide && contextSheetOpen ? (
                <div
                  className="fixed inset-0 z-40 bg-black/50 xl:hidden"
                  onClick={() => setContextSheetOpen(false)}
                  aria-hidden="true"
                />
              ) : null}
              <aside
                aria-label={t('agents.workspace.context.label', { defaultValue: 'Thread context' })}
                data-testid="assistant-context-pane"
                className={cn(
                  'assistant-scroll fixed inset-y-0 end-0 z-50 flex w-[316px] max-w-[90vw] flex-col overflow-y-auto border-s border-border bg-background p-3 transition-transform duration-200 ease-out motion-reduce:transition-none xl:static xl:z-auto xl:w-[316px] xl:max-w-none xl:translate-x-0',
                  contextWideOpen ? 'xl:flex' : 'xl:hidden',
                  contextSheetOpen
                    ? 'translate-x-0'
                    : 'max-xl:invisible max-xl:translate-x-full max-xl:rtl:-translate-x-full',
                )}
              >
                <ContextCard
                  agent={activeAgent}
                  newThread={isDraftView}
                  providerLabel={agentProviderLabel(activeAgent, connectionsQuery.data)}
                  modelLabel={agentModelLabel(activeAgent, connectionsQuery.data)}
                  startedAt={activeConversation?.created_at}
                  lastAnswer={lastAnswer}
                  status={contextStatus}
                  pageContextLabel={activeConversation?.page_context_label ?? null}
                  readOnly={!canWrite}
                  activeRun={activeRun}
                  activeStepLabel={draftStep.label}
                  activeStepsDone={draftStep.done}
                  activeStepsTotal={draftStep.total}
                  stopped={stoppedState && !activeStreaming}
                  pendingProposal={pendingProposalInfo}
                  latestResolution={resolutionInfo}
                  knowledgeCount={knowledgeCount}
                  memoryCount={memoryCount}
                  toolsEnabled={toolsEnabled}
                  routinesCount={routinesCount}
                  quota={quotas}
                  locale={dateLocale}
                  onFocusProposal={pendingProposalInfo ? focusProposal : undefined}
                  onClose={closeContext}
                />
              </aside>
            </>
          ) : null}
        </div>

        {canWrite ? (
          <>
        {organization.customThread ? (
          <CustomSnoozeDialog
            busy={organization.busy}
            onClose={() => organization.setCustomThread(null)}
            onSnooze={(wake) => {
              if (organization.customThread) organization.organize(organization.customThread, 'snooze', wake)
            }}
          />
        ) : null}
        <Dialog open={!!renameId} onOpenChange={(open) => { if (!open) setRenameId(null) }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {t('agents.workspace.header.renameTitle', { defaultValue: 'Rename thread' })}
              </DialogTitle>
              <DialogDescription>
                {t('agents.workspace.header.renameDescription', {
                  defaultValue: 'Give this thread a short name.',
                })}
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (!renameId || !renameDraft.trim()) return
                renameMutation.mutate({ id: renameId, title: renameDraft })
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="assistant-rename-input">
                  {t('agents.workspace.header.renameLabel', { defaultValue: 'Thread title' })}
                </Label>
                <Input
                  id="assistant-rename-input"
                  value={renameDraft}
                  onChange={(event) => setRenameDraft(event.target.value)}
                  placeholder={t('agents.workspace.header.renamePlaceholder', { defaultValue: 'New thread' })}
                  maxLength={120}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRenameId(null)}>
                  {t('agents.workspace.header.cancel', { defaultValue: 'Cancel' })}
                </Button>
                <Button type="submit" disabled={!renameDraft.trim() || renameMutation.isPending}>
                  {t('agents.workspace.header.save', { defaultValue: 'Save' })}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={!!deleteId} onOpenChange={(open) => { if (!open) setDeleteId(null) }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {t('agents.workspace.header.deleteTitle', { defaultValue: 'Delete this thread?' })}
              </DialogTitle>
              <DialogDescription>
                {t('agents.workspace.header.deleteBody', {
                  defaultValue: 'This removes the thread and its messages for everyone in this workspace.',
                })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteId(null)}>
                {t('agents.workspace.header.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (deleteId) deleteMutation.mutate(deleteId)
                }}
              >
                {t('agents.workspace.header.deleteConfirm', { defaultValue: 'Delete thread' })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
          </>
        ) : null}
      </OpenPageContext.Provider>
    </AttachmentPreviews.Provider>
  )
}
