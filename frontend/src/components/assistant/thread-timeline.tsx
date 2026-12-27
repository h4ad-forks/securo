import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Agent, AgentMessage, AgentRunNow } from '@/lib/api'
import { coalesceRounds, type Round } from '@/lib/agent-rounds'
import { isProposalData, isProposalToolName } from '@/lib/agent-proposals'
import { isNavigateResult } from '@/lib/agent-navigation'
import { isMemoryResult } from '@/lib/agent-memory'
import { Markdown } from '@/components/agents/markdown'
import { ProposalCard } from '@/components/agents/proposal-card'
import { MemoryReceipt } from '@/components/agents/memory-receipt'
import { NavigateCard } from '@/components/agents/navigate-card'
import { AttachmentChips } from '@/components/agents/attachment-chips'
import { Hint } from '@/components/ui/tooltip'
import type { DraftReply, PendingUserMessage, StoppedInfo } from '@/components/assistant/use-assistant-chat'
import { formatClock, formatWorkedDuration, secondsBetween, turnDurationSeconds } from '@/components/assistant/format'
import {
  WorkFold,
  WorkLive,
  WorkPendingAnswer,
  type WorkStepData,
} from '@/components/assistant/work-fold'
import { activityLabel, stepCountLabel, stepLabel } from '@/components/assistant/work-labels'
import { attachQuestions, groupTurns, proposalAnchorId, upToLastQuestion } from '@/components/assistant/timeline-model'
import '@/components/assistant/assistant.css'

function isProposalCall(name: string, data: unknown): boolean {
  return isProposalToolName(name) && Boolean(data) && isProposalData(data)
}

interface ToolMeta {
  calledAt?: string | null
  resultAt?: string | null
}

function buildToolMeta(history: AgentMessage[]): Map<string, ToolMeta> {
  const meta = new Map<string, ToolMeta>()
  for (const message of history) {
    if (message.role === 'assistant' && message.tool_calls) {
      for (const call of message.tool_calls) {
        meta.set(call.id, { calledAt: message.created_at })
      }
    }
  }
  for (const message of history) {
    if (message.role === 'tool' && message.tool_result?.tool_call_id) {
      const current = meta.get(message.tool_result.tool_call_id)
      meta.set(message.tool_result.tool_call_id, {
        calledAt: current?.calledAt,
        resultAt: message.created_at,
      })
    }
  }
  return meta
}

function resultsById(history: AgentMessage[]): Map<string, AgentMessage> {
  const map = new Map<string, AgentMessage>()
  for (const message of history) {
    if (message.role !== 'tool') continue
    const id = message.tool_result?.tool_call_id
    if (id) map.set(id, message)
  }
  return map
}

function roundsFromMessages(messages: AgentMessage[], results: Map<string, AgentMessage>): Round[] {
  return messages.map((message) => ({
    key: message.id,
    text: message.content?.trim() ?? '',
    tools: (message.tool_calls ?? []).map((call) => {
      const resultMessage = results.get(call.id)
      return {
        key: call.id,
        name: call.name,
        args: call.arguments,
        result: resultMessage
          ? {
              ok: resultMessage.tool_result?.ok ?? false,
              data: resultMessage.tool_result?.data,
              text: resultMessage.content,
            }
          : null,
      }
    }),
  }))
}

function UserTurn({
  message,
  className,
}: {
  message: Pick<AgentMessage, 'content' | 'attachments'> | PendingUserMessage
  className?: string
}) {
  const attachments = 'attachments' in message ? message.attachments : undefined
  const content = 'text' in message ? message.text : message.content
  return (
    <div className={`flex justify-end ${className ?? ''}`} data-testid="user-turn">
      <div className="ms-auto min-w-0 max-w-[80%] space-y-1.5 rounded-2xl rounded-ee-[5px] border border-border bg-secondary px-3.5 py-2.5 text-[14px] leading-[1.5] text-secondary-foreground">
        {attachments && attachments.length > 0 ? <AttachmentChips items={attachments} /> : null}
        {content ? (
          <div dir="auto" className="whitespace-pre-wrap break-words">
            {content}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function CopyAnswer({ text }: { text: string }) {
  const { t } = useTranslation()
  const label = t('agents.workspace.timeline.copy', { defaultValue: 'Copy answer' })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t('agents.workspace.timeline.copied', { defaultValue: 'Answer copied' }))
    } catch {
      toast.error(t('agents.workspace.timeline.copyFailed', { defaultValue: "Couldn't copy the answer" }))
    }
  }
  return (
    <div className="flex items-center gap-0.5 pt-0.5 opacity-70 transition-opacity focus-within:opacity-100 hover:opacity-100">
      <Hint label={label}>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={label}
          data-testid="copy-answer"
          className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Copy className="size-3.5" aria-hidden="true" />
        </button>
      </Hint>
    </div>
  )
}

export interface ThreadTimelineProps {
  agent: Agent
  conversationId: string | null
  history: AgentMessage[]
  pendingUser?: PendingUserMessage | null
  draft?: DraftReply | null
  streaming?: boolean
  activeRun?: AgentRunNow | null
  startedAtMs?: number | null
  stopped?: StoppedInfo | null
  onStop?: () => void
  canStop?: boolean
  loading?: boolean
  loadingFailed?: boolean
  onRetry?: () => void
  onResolved?: () => void
  onAskAgain?: (prompt?: string) => void
  showRaw?: boolean
}

/**
 * The thread's turns: right-aligned questions, folded work on finished
 * answers, prose in the reading lane, live work while an answer arrives,
 * and the cards beside the prose (proposal, page, memory receipt).
 */
export function ThreadTimeline({
  agent,
  conversationId,
  history,
  pendingUser,
  draft,
  streaming = false,
  activeRun,
  startedAtMs,
  stopped,
  onStop,
  canStop = true,
  loading = false,
  loadingFailed = false,
  onRetry,
  onResolved,
  onAskAgain,
  showRaw = false,
}: ThreadTimelineProps) {
  const { t } = useTranslation()
  const [fallbackStartedAt] = useState(() => Date.now())
  const results = useMemo(() => resultsById(history), [history])
  const toolMeta = useMemo(() => buildToolMeta(history), [history])

  const userCount = history.filter((message) => message.role === 'user').length
  const trimForDraft = !!draft && (!pendingUser || userCount > pendingUser.userMessagesBefore)
  const visibleHistory = useMemo(
    () => (trimForDraft ? upToLastQuestion(history) : history),
    [trimForDraft, history],
  )
  const entries = useMemo(() => attachQuestions(groupTurns(visibleHistory)), [visibleHistory])

  if (loadingFailed) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground" role="alert" data-testid="thread-load-failed">
        <p className="font-medium text-foreground">
          {t('agents.workspace.timeline.loadFailed', { defaultValue: "Couldn't load this thread." })}
        </p>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('agents.workspace.timeline.retry', { defaultValue: 'Try again' })}
          </button>
        ) : null}
      </div>
    )
  }

  if (loading && visibleHistory.length === 0 && !pendingUser && !draft) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground" data-testid="thread-loading" role="status">
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">
          {t('agents.workspace.timeline.loading', { defaultValue: 'Loading thread…' })}
        </span>
      </div>
    )
  }

  const renderCards = (round: Round, draftCards: boolean) => {
    const cards = round.tools.filter((tool) =>
      isProposalCall(tool.name, tool.result?.data) ||
      isNavigateResult(tool.name, tool.result?.data) ||
      isMemoryResult(tool.name, tool.result?.data),
    )
    if (cards.length === 0) return null
    return (
      <div className="space-y-2.5">
        {cards.map((tool) => {
          if (isProposalCall(tool.name, tool.result?.data)) {
            const toolCallId = draftCards ? `draft-${tool.key}` : tool.key
            return (
              <div
                key={tool.key}
                id={proposalAnchorId(toolCallId)}
                tabIndex={-1}
                className="scroll-mt-24 outline-none"
              >
                <ProposalCard
                  toolCallId={toolCallId}
                  data={tool.result!.data as Record<string, unknown>}
                  conversationId={conversationId ?? undefined}
                  showRaw={showRaw}
                  onResolved={onResolved}
                  onAskAgain={onAskAgain}
                />
              </div>
            )
          }
          if (isNavigateResult(tool.name, tool.result?.data)) {
            return <NavigateCard key={tool.key} data={tool.result!.data} />
          }
          if (isMemoryResult(tool.name, tool.result?.data)) {
            return (
              <MemoryReceipt
                key={tool.key}
                agentId={agent.id}
                changes={tool.result!.data.changes}
                full={tool.result!.data.full}
              />
            )
          }
          return null
        })}
      </div>
    )
  }

  const renderProse = (text: string, cursor: boolean) => (
    <div dir="auto" className="assistant-prose min-w-0 text-[14px] leading-[1.65] text-foreground">
      <Markdown>{text + (cursor ? ' ▍' : '')}</Markdown>
    </div>
  )

  const showPendingUser = Boolean(pendingUser) && userCount <= (pendingUser?.userMessagesBefore ?? 0)

  const draftTools = draft ? draft.rounds.flatMap((round) => round.tools) : []
  const draftShown = draft ? coalesceRounds(draft.rounds) : []
  const draftHasText = draftShown.some((round) => round.text.trim().length > 0)
  const liveActive = !!draft && !draft.error && (draft.pending || streaming)
  const liveSteps: WorkStepData[] = []
  if (draft) {
    let currentSeen = false
    for (const tool of draftTools) {
      if (tool.result) {
        liveSteps.push({
          key: tool.key,
          label: stepLabel(tool.name, t),
          state: tool.result.ok === false ? 'failed' : 'done',
        })
      } else {
        const state = currentSeen ? 'queued' : 'current'
        currentSeen = true
        liveSteps.push({ key: tool.key, label: stepLabel(tool.name, t), state })
      }
    }
    if (liveActive && !currentSeen) {
      liveSteps.push({
        key: 'draft-activity',
        label: activityLabel(activeRun?.activity, t),
        state: 'current',
      })
    }
  }
  const draftLastTextRound = draftShown.reduce((at, round, index) => (round.text.trim() ? index : at), -1)

  const stoppedSteps: WorkStepData[] = stopped
    ? stopped.steps.map((name, index) => ({
        key: `${name}-${index}`,
        label: stepLabel(name, t),
        state: index === stopped.steps.length - 1 ? 'stopped' : 'done',
      }))
    : []

  return (
    <div className="flex flex-col gap-7" data-testid="thread-timeline">
      {entries.map(({ turn, question }, index) => {
        if (turn.kind === 'user') {
          return <UserTurn key={turn.message.id} message={turn.message} />
        }
        const rounds = roundsFromMessages(turn.messages, results)
        const shown = coalesceRounds(rounds)
        const allTools = rounds.flatMap((round) => round.tools)
        const questionMessage = question
        const durationSeconds = turnDurationSeconds(questionMessage, turn.messages)
        const steps: WorkStepData[] = allTools.map((tool, toolIndex) => {
          const meta = toolMeta.get(tool.key)
          const duration = meta?.resultAt && meta?.calledAt
            ? secondsBetween(meta.calledAt, meta.resultAt)
            : null
          return {
            key: `${tool.key}-${toolIndex}`,
            label: stepLabel(tool.name, t),
            state: tool.result ? (tool.result.ok === false ? 'failed' : 'done') : 'queued',
            duration: duration != null ? formatWorkedDuration(duration) : undefined,
          }
        })
        const lastText = [...turn.messages].reverse().find((message) => message.content?.trim())?.content?.trim() ?? ''
        const firstMessageId = turn.messages[0]?.id ?? `assistant-${index}`
        return (
          <article key={firstMessageId} className="flex min-w-0 flex-col gap-3" data-testid="assistant-turn">
            {steps.length > 0 ? (
              <WorkFold
                title={
                  durationSeconds != null
                    ? t('agents.workspace.timeline.work.workedFor', {
                        time: formatWorkedDuration(durationSeconds),
                        defaultValue: 'Worked for {{time}}',
                      })
                    : t('agents.workspace.timeline.work.worked', { defaultValue: 'Worked' })
                }
                countLabel={stepCountLabel(steps.length, t)}
                steps={steps}
              />
            ) : null}
            {shown.map((round) => (
              <div key={round.key} className="flex min-w-0 flex-col gap-3">
                {round.text ? renderProse(round.text, false) : null}
                {renderCards(round, false)}
              </div>
            ))}
            {lastText ? <CopyAnswer text={lastText} /> : null}
          </article>
        )
      })}

      {showPendingUser && pendingUser ? (
        <UserTurn
          message={pendingUser}
          className="animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none"
        />
      ) : null}

      {draft ? (
        <article className="flex min-w-0 flex-col gap-3" aria-busy={liveActive || undefined} data-testid="draft-turn">
          {liveActive ? (
            <WorkLive
              startedAtMs={startedAtMs ?? fallbackStartedAt}
              steps={liveSteps}
              onStop={onStop}
              canStop={canStop}
            />
          ) : null}
          {!liveActive && draftTools.length > 0 && !draft.error ? (
            <WorkFold
              title={t('agents.workspace.timeline.work.worked', { defaultValue: 'Worked' })}
              countLabel={stepCountLabel(draftTools.length, t)}
              steps={draftTools.map((tool, toolIndex) => ({
                key: `${tool.key}-${toolIndex}`,
                label: stepLabel(tool.name, t),
                state: tool.result ? (tool.result.ok === false ? 'failed' : 'done') : 'queued',
              }))}
            />
          ) : null}
          {draftShown.map((round, roundIndex) => (
            <div key={round.key} className="flex min-w-0 flex-col gap-3">
              {round.text.trim()
                ? renderProse(round.text, liveActive && roundIndex === draftLastTextRound)
                : null}
              {renderCards(round, true)}
            </div>
          ))}
          {liveActive && !draftHasText ? <WorkPendingAnswer /> : null}
          {draft.error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-800 dark:text-rose-200"
              data-testid="draft-error"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{draft.error}</span>
            </div>
          ) : null}
        </article>
      ) : null}

      {stopped && !draft && !streaming ? (
        <article className="flex min-w-0 flex-col gap-3" data-testid="stopped-turn">
          <WorkFold
            title={t('agents.workspace.timeline.work.stoppedAfter', {
              time: formatClock(stopped.seconds),
              defaultValue: 'Stopped after {{time}}',
            })}
            countLabel={stoppedSteps.length > 0 ? stepCountLabel(stoppedSteps.length, t) : undefined}
            steps={stoppedSteps}
          />
          <p className="assistant-prose text-[14px] leading-[1.65] text-muted-foreground">
            {t('agents.workspace.timeline.stoppedBody', {
              defaultValue: 'Stopped before the summary was ready. Nothing was changed. Ask again whenever you want to pick it up.',
            })}
          </p>
        </article>
      ) : null}
    </div>
  )
}
