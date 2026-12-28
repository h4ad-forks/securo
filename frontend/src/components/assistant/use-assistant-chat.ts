import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { agents } from '@/lib/api'
import type { Agent, AgentMessage, AgentMessageFeedback } from '@/lib/api'
import { chatErrorText, followRun, streamChat, streamRegenerate, type AgentStreamEvent } from '@/lib/agents-stream'
import { ACTIVE_RUNS_KEY, UNREAD_ANSWERS_KEY } from '@/hooks/use-active-runs'
import { MY_QUOTAS_KEY, useQuotaNotice } from '@/hooks/use-quota'
import { isVoiceRecordingSupported, type VoiceRecorderState } from '@/hooks/use-voice-recorder'
import { appendText, appendTool, settleTool, type Round } from '@/lib/agent-rounds'
import { isNavigateResult } from '@/lib/agent-navigation'
import { randomUUID } from '@/lib/random-id'
import {
  addAttachments,
  encodeAttachments,
  type ChatAttachmentFile,
  type ChatAttachmentMeta,
} from '@/lib/chat-attachments'
import { extractApiError } from '@/lib/api-errors'
import { autoGrowTextarea } from '@/components/assistant/dom'
import { isAbort, isNotFound } from '@/components/assistant/format'

const RECONNECT_ATTEMPTS = 3
const EMPTY_MESSAGES: AgentMessage[] = []

export interface PendingUserMessage {
  id: string
  text: string
  attachments?: ChatAttachmentMeta[]
  userMessagesBefore: number
}

export interface DraftReply {
  id: string
  rounds: Round[]
  error?: string
  pending?: boolean
  writing?: boolean
}

export interface StoppedInfo {
  seconds: number
  /** The tool names the run had started, for the stopped work fold. */
  steps: string[]
}

interface TurnState {
  error: string | null
  convId: string | null
  aborted: boolean
  startedAt: number
  cancelled?: boolean
  toolNames: string[]
  runId?: string | null
  lastEventId?: string
  ended?: boolean
  pagesAlreadyOpened?: number
  pagesSeen?: number
}

export interface UseAssistantChatOptions {
  agent: Agent | null | undefined
  conversationId: string | null
  onConversationCreated?: (id: string) => void
  onConversationMissing?: (id: string) => void
  getPageContext?: () => Record<string, unknown> | null
  onOpenPage?: (url: string) => void
  /** A viewer can send and stop runs, but the server keeps title generation write-only. */
  readOnly?: boolean
}

/**
 * Everything a chat surface needs to show and send messages: the persisted
 * transcript, the live draft followed over SSE or a run already going, the
 * composer input with attachments and voice, Stop, read markers and the
 * queries to refresh afterwards. The workspace and the Ask panel both use it.
 */
export function useAssistantChat({
  agent,
  conversationId,
  onConversationCreated,
  onConversationMissing,
  getPageContext,
  onOpenPage,
  readOnly = false,
}: UseAssistantChatOptions) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const { message: quotaMessage } = useQuotaNotice()

  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [scrollToBottomSignal, setScrollToBottomSignal] = useState(0)
  const [regenerating, setRegenerating] = useState(false)
  const [feedbackBusyId, setFeedbackBusyId] = useState<string | null>(null)
  const streamingRef = useRef(false)
  const [runId, setRunId] = useState<string | null>(null)
  const [turnStartedAtMs, setTurnStartedAtMs] = useState<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const turnRef = useRef<TurnState | null>(null)
  const newestTurnRef = useRef<TurnState | null>(null)
  const [draft, setDraft] = useState<DraftReply | null>(null)
  const [pendingUser, setPendingUser] = useState<PendingUserMessage | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const [stopped, setStopped] = useState<StoppedInfo | null>(null)
  const [recorderState, setRecorderState] = useState<VoiceRecorderState>('idle')
  const [attachments, setAttachments] = useState<ChatAttachmentFile[]>([])
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const previews = useRef(new Map<string, string>())

  // A page the assistant opens is opened the way the host wants it.
  const openPageNow = useRef(onOpenPage)
  useEffect(() => {
    openPageNow.current = onOpenPage
  }, [onOpenPage])

  const { data: voiceStatus } = useQuery({
    queryKey: ['voice-input', 'status'],
    queryFn: () => agents.voiceInput.status(),
    staleTime: 1000 * 60,
  })
  const voiceInputEnabled = !readOnly && !!voiceStatus?.enabled && isVoiceRecordingSupported()
  const voiceState: VoiceRecorderState = voiceInputEnabled ? recorderState : 'idle'

  const historyQuery = useQuery({
    queryKey: ['agent-conv-messages', conversationId],
    queryFn: () => (conversationId ? agents.conversations.messages(conversationId) : Promise.resolve([])),
    enabled: !!conversationId,
    staleTime: 1000 * 5,
    retry: (count, err) => !isNotFound(err) && count < 1,
  })
  const history = historyQuery.data ?? EMPTY_MESSAGES

  useEffect(() => {
    if (conversationId && isNotFound(historyQuery.error)) onConversationMissing?.(conversationId)
  }, [conversationId, historyQuery.error, onConversationMissing])

  useEffect(() => {
    const urls = previews.current
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  const previewOf = useCallback(
    (item: ChatAttachmentMeta) => (item.id ? previews.current.get(item.id) : undefined),
    [],
  )

  const attachFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return
      const { next, problem } = addAttachments(attachments, files)
      if (problem) {
        const fallback = problem === 'type'
          ? 'Only photos and PDFs can be attached.'
          : problem === 'count'
            ? 'Attach up to 3 files at a time.'
            : 'The files are too large.'
        setLastError(t(`agents.attachments.errors.${problem}`, { defaultValue: fallback }))
        return
      }
      setLastError(null)
      for (const item of next) {
        if (!previews.current.has(item.id)) previews.current.set(item.id, URL.createObjectURL(item.file))
      }
      setAttachments(next)
    },
    [attachments, t],
  )

  const detachAttachment = useCallback(
    (index: number) => {
      const removed = attachments[index]
      if (!removed) return
      setAttachments(attachments.filter((_, i) => i !== index))
      const url = previews.current.get(removed.id)
      if (url) {
        URL.revokeObjectURL(url)
        previews.current.delete(removed.id)
      }
    },
    [attachments],
  )

  const focusInput = useCallback(() => {
    inputRef.current?.focus()
  }, [])

  const appendTranscript = useCallback(
    (text: string) => {
      setLastError(null)
      setInput((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')} ${text}` : text))
      requestAnimationFrame(() => {
        const el = inputRef.current
        if (!el) return
        autoGrowTextarea(el)
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      })
    },
    [],
  )

  const send = async (text?: string): Promise<boolean> => {
    if (!agent) return false
    const trimmed = (text ?? input).trim()
    const files = text === undefined ? attachments : []
    if ((!trimmed && files.length === 0) || streaming || streamingRef.current) return false
    if (text === undefined && voiceState !== 'idle') return false
    if (text === undefined) {
      setInput('')
      setAttachments([])
    }
    setScrollToBottomSignal((value) => value + 1)
    setLastError(null)
    setStopped(null)
    streamingRef.current = true
    setStreaming(true)
    const startedAt = Date.now()
    setTurnStartedAtMs(startedAt)
    const startedFresh = !conversationId
    const localId = randomUUID()
    setPendingUser({
      id: 'pending-user-' + localId,
      text: trimmed,
      attachments: files.map((item) => ({ id: item.id, name: item.file.name, kind: item.kind, size: item.file.size })),
      userMessagesBefore: history.filter((m) => m.role === 'user').length,
    })
    const draftId = 'draft-' + localId
    setDraft({ id: draftId, rounds: [], pending: true })
    const turn: TurnState = { error: null, convId: conversationId, aborted: false, startedAt, toolNames: [] }
    turnRef.current = turn
    newestTurnRef.current = turn
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await streamChat({
        agentId: agent.id,
        content: trimmed,
        conversationId,
        pageContext: getPageContext?.() ?? null,
        attachments: files.length > 0 ? await encodeAttachments(files) : undefined,
        signal: controller.signal,
        onEvent: (ev: AgentStreamEvent, eventId?: string) => {
          if (eventId) turn.lastEventId = eventId
          if (ev.kind === 'conversation') {
            turn.convId = ev.conversation_id
            if (!conversationId) {
              onConversationCreated?.(ev.conversation_id)
              void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
            }
            return
          }
          applyEvent(ev, draftId, turn)
        },
      })
    } catch (err) {
      if (!turn.runId || isAbort(err)) noteFailure(err, turn)
    }
    try {
      if (!turn.aborted) await resumeIfDropped(draftId, turn, controller.signal)
    } finally {
      await finishTurn(turn, startedFresh)
    }
    return true
  }

  const regenerate = async () => {
    if (!conversationId || streaming || streamingRef.current) return
    setScrollToBottomSignal((value) => value + 1)
    setLastError(null)
    setStopped(null)
    setRegenerating(true)
    streamingRef.current = true
    setStreaming(true)
    const startedAt = Date.now()
    setTurnStartedAtMs(startedAt)
    // No optimistic user bubble: the question is already in the thread and
    // the server reuses it instead of appending another one (ADR 0105).
    setPendingUser(null)
    const draftId = 'draft-' + randomUUID()
    setDraft({ id: draftId, rounds: [], pending: true })
    const turn: TurnState = {
      error: null,
      convId: conversationId,
      aborted: false,
      startedAt,
      toolNames: [],
    }
    turnRef.current = turn
    newestTurnRef.current = turn
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await streamRegenerate({
        conversationId,
        signal: controller.signal,
        onEvent: (ev: AgentStreamEvent, eventId?: string) => {
          if (eventId) turn.lastEventId = eventId
          if (ev.kind === 'conversation') {
            turn.convId = ev.conversation_id
            return
          }
          applyEvent(ev, draftId, turn)
        },
      })
    } catch (err) {
      if (!turn.runId || isAbort(err)) noteFailure(err, turn)
    }
    try {
      if (!turn.aborted) await resumeIfDropped(draftId, turn, controller.signal)
    } finally {
      await finishTurn(turn, false)
    }
  }

  const setFeedback = async (messageId: string, rating: AgentMessageFeedback | null) => {
    if (!conversationId || feedbackBusyId) return
    const key = ['agent-conv-messages', conversationId]
    const current = qc.getQueryData<AgentMessage[]>(key)
    const previous = current?.find((message) => message.id === messageId)?.feedback ?? null
    setFeedbackBusyId(messageId)
    if (current) {
      qc.setQueryData<AgentMessage[]>(
        key,
        current.map((message) => (message.id === messageId ? { ...message, feedback: rating } : message)),
      )
    }
    try {
      const updated = await agents.messages.setFeedback(conversationId, messageId, rating)
      qc.setQueryData<AgentMessage[]>(key, (items) =>
        items ? items.map((message) => (message.id === updated.id ? { ...message, ...updated } : message)) : items,
      )
    } catch (err) {
      qc.setQueryData<AgentMessage[]>(key, (items) =>
        items
          ? items.map((message) => (message.id === messageId ? { ...message, feedback: previous } : message))
          : items,
      )
      toast.error(
        extractApiError(err, t('agents.workspace.timeline.feedbackFailed', {
          defaultValue: "Couldn't save your rating. Try again.",
        })),
      )
    } finally {
      setFeedbackBusyId((busy) => (busy === messageId ? null : busy))
    }
  }

  const resumeIfDropped = async (draftId: string, turn: TurnState, signal: AbortSignal) => {
    for (let attempt = 0; attempt < RECONNECT_ATTEMPTS && !turn.ended && turn.runId && !signal.aborted; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
      try {
        await followRun({
          runId: turn.runId,
          after: turn.lastEventId,
          signal,
          onEvent: (ev, eventId) => {
            if (eventId) turn.lastEventId = eventId
            applyEvent(ev, draftId, turn)
          },
        })
      } catch (err) {
        if (isAbort(err)) {
          turn.aborted = true
          return
        }
      }
    }
    if (turn.runId && !turn.ended && !signal.aborted && !turn.error) {
      turn.error = t('agents.chat.connectionLost', {
        defaultValue: 'Lost the connection to the answer. It keeps going: reopen the chat to follow it.',
      })
    }
  }

  const applyEvent = (ev: AgentStreamEvent, draftId: string, turn: TurnState) => {
    if (ev.kind === 'run') {
      turn.runId = ev.run_id
      setRunId(ev.run_id)
      void qc.invalidateQueries({ queryKey: ACTIVE_RUNS_KEY })
    } else if (ev.kind === 'text_delta') {
      setDraft((current) =>
        current ? { ...current, rounds: appendText(current.rounds, ev.text, draftId), writing: true } : current,
      )
    } else if (ev.kind === 'tool_call') {
      turn.toolNames.push(ev.tool_name)
      setDraft((current) =>
        current
          ? { ...current, writing: false, rounds: appendTool(current.rounds, ev.tool_name, ev.tool_args, draftId) }
          : current,
      )
    } else if (ev.kind === 'tool_result') {
      setDraft((current) =>
        current ? { ...current, rounds: settleTool(current.rounds, ev.tool_name, ev.tool_result) } : current,
      )
      const page = ev.tool_result?.data
      if (isNavigateResult(ev.tool_name, page)) {
        turn.pagesSeen = (turn.pagesSeen ?? 0) + 1
        if (page.open && turn.pagesSeen > (turn.pagesAlreadyOpened ?? 0)) openPageNow.current?.(page.url)
      }
    } else if (ev.kind === 'error') {
      if (ev.error_code === 'cancelled') {
        turn.cancelled = true
        return
      }
      turn.error = ev.quota
        ? quotaMessage(ev.quota)
        : chatErrorText(ev)
      setDraft((current) => (current ? { ...current, error: turn.error || undefined } : current))
    } else if (ev.kind === 'done') {
      turn.ended = true
      if (ev.finish_reason === 'cancelled') turn.cancelled = true
      setDraft((current) => (current ? { ...current, pending: false } : current))
    }
  }

  const noteFailure = (err: unknown, turn: TurnState) => {
    if (isAbort(err)) {
      turn.aborted = true
      return
    }
    turn.error = String(err)
    setDraft((current) => (current ? { ...current, error: String(err) } : current))
  }

  const finishTurn = async (turn: TurnState, startedFresh: boolean) => {
    if (turnRef.current !== turn) return
    turnRef.current = null
    abortRef.current = null
    streamingRef.current = false
    setRegenerating(false)
    if (turn.aborted) return
    setStreaming(false)
    setRunId(null)
    setTurnStartedAtMs(null)
    if (turn.convId) {
      try {
        await qc.refetchQueries({ queryKey: ['agent-conv-messages', turn.convId] })
      } catch {
        // The draft still clears below.
      }
      qc.invalidateQueries({ queryKey: ['agent-proposals', turn.convId] })
    }
    if (newestTurnRef.current !== turn) return
    qc.invalidateQueries({ queryKey: ['agent-conversations'] })
    qc.invalidateQueries({ queryKey: MY_QUOTAS_KEY })
    qc.invalidateQueries({ queryKey: ['agent-pending-proposals'] })
    qc.invalidateQueries({ queryKey: ACTIVE_RUNS_KEY })
    if (newestTurnRef.current === turn) {
      if (turn.cancelled) {
        setStopped({
          seconds: Math.max(0, Math.round((Date.now() - turn.startedAt) / 1000)),
          steps: turn.toolNames,
        })
      }
      setPendingUser(null)
      setDraft(null)
      if (turn.error && !turn.cancelled) setLastError(turn.error)
    }
    if (!readOnly && !turn.error && !turn.cancelled && startedFresh && turn.convId) {
      agents.conversations
        .generateTitle(turn.convId)
        .then(() => qc.invalidateQueries({ queryKey: ['agent-conversations'] }))
        .catch(() => {})
    }
  }

  // Opening another conversation lets go of the turn being followed: the run
  // goes on, and the new conversation may have one of its own.
  useEffect(() => {
    const newest = newestTurnRef.current
    if (newest && newest.convId !== conversationId) newestTurnRef.current = null
    const turn = turnRef.current
    if (!turn || turn.convId === conversationId) return
    newestTurnRef.current = null
    turn.aborted = true
    turnRef.current = null
    abortRef.current?.abort()
    abortRef.current = null
    streamingRef.current = false
    setRegenerating(false)
    setStreaming(false)
    setRunId(null)
    setTurnStartedAtMs(null)
    setDraft(null)
    setPendingUser(null)
  }, [conversationId])

  // A different thread starts clean; the draft of a new conversation that
  // just got its id stays, because the stream is still writing it.
  useEffect(() => {
    setStopped(null)
    if (!streamingRef.current) {
      setRegenerating(false)
      setDraft(null)
      setPendingUser(null)
      setLastError(null)
    }
  }, [conversationId])

  // A thread opened while its answer is still being written follows the run.
  useEffect(() => {
    if (!conversationId || !agent || streamingRef.current) return
    let cancelled = false
    const controller = new AbortController()
    agents.runs
      .active(conversationId)
      .then(async ({ run_id }) => {
        if (cancelled || !run_id || streamingRef.current) return
        let opened = 0
        try {
          const saved = await qc.fetchQuery({
            queryKey: ['agent-conv-messages', conversationId],
            queryFn: () => agents.conversations.messages(conversationId),
            staleTime: 0,
          })
          const lastQuestion = saved.map((m) => m.role).lastIndexOf('user')
          opened = saved
            .slice(lastQuestion + 1)
            .filter((m) => m.role === 'tool' && isNavigateResult(m.tool_result?.name ?? '', m.tool_result?.data)).length
        } catch {
          // Unknown: better a page opened again than one never opened.
        }
        if (cancelled || streamingRef.current) return
        streamingRef.current = true
        abortRef.current = controller
        setStreaming(true)
        setRunId(run_id)
        setStopped(null)
        setLastError(null)
        const startedAt = Date.now()
        setTurnStartedAtMs(startedAt)
        const draftId = 'draft-follow-' + run_id
        setDraft({ id: draftId, rounds: [], pending: true })
        const turn: TurnState = {
          error: null,
          convId: conversationId,
          aborted: false,
          startedAt,
          toolNames: [],
          runId: run_id,
          pagesAlreadyOpened: opened,
        }
        turnRef.current = turn
        newestTurnRef.current = turn
        try {
          await followRun({
            runId: run_id,
            signal: controller.signal,
            onEvent: (ev, eventId) => {
              if (eventId) turn.lastEventId = eventId
              applyEvent(ev, draftId, turn)
            },
          })
        } catch (err) {
          if (isAbort(err)) noteFailure(err, turn)
        }
        try {
          if (!turn.aborted) await resumeIfDropped(draftId, turn, controller.signal)
        } finally {
          await finishTurn(turn, false)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, agent?.id])

  // Mark the latest answer read when the person is actually looking at it.
  const lastSeen = useRef<string | null>(null)
  useEffect(() => {
    if (!conversationId || streaming || !history.length) return
    const latest = history[history.length - 1]?.id
    if (!latest || latest === lastSeen.current) return
    const mark = () => {
      if (document.visibilityState !== 'visible' || lastSeen.current === latest) return
      const previous = lastSeen.current
      lastSeen.current = latest
      agents.conversations
        .markRead(conversationId, latest)
        .then(() => qc.invalidateQueries({ queryKey: UNREAD_ANSWERS_KEY }))
        .catch(() => {
          if (lastSeen.current === latest) lastSeen.current = previous
        })
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [conversationId, streaming, history, qc])

  useEffect(() => () => abortRef.current?.abort(), [])

  const stop = () => {
    if (!runId) return
    agents.runs
      .cancel(runId)
      .then(() => qc.invalidateQueries({ queryKey: ACTIVE_RUNS_KEY }))
      .catch((err) => setLastError(extractApiError(err, t('agents.chat.stopFailed', { defaultValue: "Couldn't stop the answer. Try again." }))))
  }

  const dismissError = useCallback(() => setLastError(null), [])

  return {
    history,
    historyError: historyQuery.error,
    historyLoading: !!conversationId && historyQuery.isPending,
    refetchHistory: historyQuery.refetch,
    input,
    regenerating,
    feedbackBusyId,
    setInput,
    inputRef,
    focusInput,
    appendTranscript,
    attachments,
    attachFiles,
    detachAttachment,
    previewOf,
    voiceInputEnabled,
    voiceState,
    setVoiceRecorderState: setRecorderState,
    pendingUser,
    draft,
    streaming,
    scrollToBottomSignal,
    runId,
    turnStartedAtMs,
    lastError,
    dismissError,
    setLastError,
    stopped,
    send,
    regenerate,
    setFeedback,
    stop,
  }
}
