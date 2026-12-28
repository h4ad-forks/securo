import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Copy, Loader2, RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { toast } from 'sonner'
import type { Agent, AgentMessage, AgentMessageFeedback, AgentRunNow } from '@/lib/api'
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
import { cn } from '@/lib/utils'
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

function CopyAnswerButton({ text }: { text: string }) {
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
    <Hint label={label}>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={label}
        data-testid="copy-answer"
        className="grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-8"
      >
        <Copy className="size-3.5" aria-hidden="true" />
      </button>
    </Hint>
  )
}

interface TokenUsage {
  input: number | null
  output: number | null
}

function turnTokenUsage(messages: AgentMessage[]): TokenUsage | null {
  let input: number | null = null
  let output: number | null = null
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    if (typeof message.input_tokens === 'number' && Number.isFinite(message.input_tokens)) {
      input = (input ?? 0) + message.input_tokens
    }
    if (typeof message.output_tokens === 'number' && Number.isFinite(message.output_tokens)) {
      output = (output ?? 0) + message.output_tokens
    }
  }
  return input != null || output != null ? { input, output } : null
}

function formatTokenCount(value: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale).format(value)
  } catch {
    return new Intl.NumberFormat().format(value)
  }
}

function TurnTokenUsage({ usage, locale }: { usage: TokenUsage; locale: string }) {
  const { t } = useTranslation()
  const input = usage.input != null ? formatTokenCount(usage.input, locale) : null
  const output = usage.output != null ? formatTokenCount(usage.output, locale) : null
  const compact =
    input && output
      ? t('agents.workspace.timeline.tokens.compactBoth', {
          input,
          output,
          defaultValue: '{{input}} in · {{output}} out',
        })
      : input
        ? t('agents.workspace.timeline.tokens.compactInput', {
            input,
            defaultValue: '{{input}} in',
          })
        : t('agents.workspace.timeline.tokens.compactOutput', {
            output: output ?? '',
            defaultValue: '{{output}} out',
          })
  const hint =
    input && output
      ? t('agents.workspace.timeline.tokens.usage', {
          input,
          output,
          defaultValue: 'Tokens used by this answer: {{input}} input and {{output}} output.',
        })
      : input
        ? t('agents.workspace.timeline.tokens.usageInput', {
            input,
            defaultValue: 'Tokens used by this answer: {{input}} input.',
          })
        : t('agents.workspace.timeline.tokens.usageOutput', {
            output: output ?? '',
            defaultValue: 'Tokens used by this answer: {{output}} output.',
          })
  return (
    <Hint label={hint}>
      <span
        tabIndex={0}
        data-testid="turn-token-usage"
        className="inline-flex h-8 items-center rounded-sm px-1 text-[11.5px] tabular-nums text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {compact}
      </span>
    </Hint>
  )
}

const ACTION_BUTTON =
  'grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 md:size-8'
const ACTIVE_FEEDBACK_BUTTON = 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'

function TurnActions({
  text,
  tokenUsage,
  locale,
  feedbackMessageId,
  feedback,
  onFeedback,
  feedbackBusy = false,
  showRegenerate = false,
  onRegenerate,
  regenerating = false,
}: {
  text: string
  tokenUsage: TokenUsage | null
  locale: string
  feedbackMessageId?: string | null
  feedback?: AgentMessageFeedback | null
  onFeedback?: (messageId: string, rating: AgentMessageFeedback | null) => void
  feedbackBusy?: boolean
  showRegenerate?: boolean
  onRegenerate?: () => void
  regenerating?: boolean
}) {
  const { t } = useTranslation()
  const canRate = !!feedbackMessageId && !!onFeedback
  const canRegenerate = showRegenerate && !!onRegenerate
  if (!text && !tokenUsage && !canRate && !canRegenerate) return null
  const helpfulLabel = t('agents.workspace.timeline.feedback.up', { defaultValue: 'Helpful' })
  const notHelpfulLabel = t('agents.workspace.timeline.feedback.down', { defaultValue: 'Not helpful' })
  const regenerateLabel = t('agents.workspace.timeline.regenerate', { defaultValue: 'Regenerate answer' })
  return (
    <div
      className="flex flex-wrap items-center gap-1 pt-0.5 opacity-70 transition-opacity focus-within:opacity-100 hover:opacity-100"
      data-testid="turn-actions"
    >
      {text ? <CopyAnswerButton text={text} /> : null}
      {canRate ? (
        <>
          <Hint label={helpfulLabel}>
            <button
              type="button"
              onClick={() => onFeedback?.(feedbackMessageId, feedback === 'up' ? null : 'up')}
              aria-label={helpfulLabel}
              aria-pressed={feedback === 'up'}
              disabled={feedbackBusy}
              data-testid="feedback-up"
              className={cn(ACTION_BUTTON, feedback === 'up' && ACTIVE_FEEDBACK_BUTTON)}
            >
              <ThumbsUp
                className="size-3.5"
                fill={feedback === 'up' ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>
          </Hint>
          <Hint label={notHelpfulLabel}>
            <button
              type="button"
              onClick={() => onFeedback?.(feedbackMessageId, feedback === 'down' ? null : 'down')}
              aria-label={notHelpfulLabel}
              aria-pressed={feedback === 'down'}
              disabled={feedbackBusy}
              data-testid="feedback-down"
              className={cn(ACTION_BUTTON, feedback === 'down' && ACTIVE_FEEDBACK_BUTTON)}
            >
              <ThumbsDown
                className="size-3.5"
                fill={feedback === 'down' ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>
          </Hint>
        </>
      ) : null}
      {canRegenerate ? (
        <Hint label={regenerateLabel}>
          <button
            type="button"
            onClick={onRegenerate}
            aria-label={regenerateLabel}
            disabled={regenerating}
            data-testid="regenerate-answer"
            className={ACTION_BUTTON}
          >
            <RefreshCw
              className={cn('size-3.5', regenerating && 'animate-spin motion-reduce:animate-none')}
              aria-hidden="true"
            />
          </button>
        </Hint>
      ) : null}
      {tokenUsage ? <TurnTokenUsage usage={tokenUsage} locale={locale} /> : null}
    </div>
  )
}

function StoppedTurnArticle({
  seconds,
  steps,
  children,
}: {
  seconds: number | null
  steps: WorkStepData[]
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const title =
    seconds != null
      ? t('agents.workspace.timeline.work.stoppedAfter', {
          time: formatClock(seconds),
          defaultValue: 'Stopped after {{time}}',
        })
      : t('agents.workspace.status.stopped', { defaultValue: 'Stopped' })
  return (
    <article className="flex min-w-0 flex-col gap-3" data-testid="stopped-turn">
      <WorkFold
        title={title}
        countLabel={steps.length > 0 ? stepCountLabel(steps.length, t) : undefined}
        steps={steps}
      />
      {children}
      <p className="assistant-prose text-[14px] leading-[1.65] text-muted-foreground">
        {t('agents.workspace.timeline.stoppedBody', {
          defaultValue:
            'Stopped before the summary was ready. Nothing was changed. Ask again whenever you want to pick it up.',
        })}
      </p>
    </article>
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
  /** Fill the composer with a suggested follow-up; never sends it. */
  onFollowUp?: (prompt: string) => void
  onRegenerate?: () => void
  regenerating?: boolean
  onFeedback?: (messageId: string, rating: AgentMessageFeedback | null) => void
  feedbackBusyId?: string | null
  showRaw?: boolean
  readOnly?: boolean
  /** Display locale for localized numbers, such as token usage. */
  locale?: string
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
  onFollowUp,
  onRegenerate,
  regenerating = false,
  onFeedback,
  feedbackBusyId = null,
  showRaw = false,
  readOnly = false,
  locale,
}: ThreadTimelineProps) {
  const { t, i18n } = useTranslation()
  const numberLocale = locale ?? i18n.resolvedLanguage ?? i18n.language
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
                  readOnly={readOnly}
                  inboxOnly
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
                readOnly={readOnly}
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
      <Markdown onFollowUp={onFollowUp}>{text + (cursor ? ' ▍' : '')}</Markdown>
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

  const persistedStoppedAtEnd = (() => {
    const last = entries[entries.length - 1]
    if (!last) return false
    if (last.turn.kind === 'user') return last.turn.message.turn_stopped === true
    return last.question?.turn_stopped === true
  })()

  return (
    <div className="flex flex-col gap-7" data-testid="thread-timeline">
      {entries.map(({ turn, question }, index) => {
        if (turn.kind === 'user') {
          const next = entries[index + 1]
          const hasAssistantTurn =
            next?.turn.kind === 'assistant' && next.question?.id === turn.message.id
          if (turn.message.turn_stopped === true && !hasAssistantTurn) {
            return (
              <Fragment key={turn.message.id}>
                <UserTurn message={turn.message} />
                <StoppedTurnArticle
                  seconds={turnDurationSeconds(turn.message, [])}
                  steps={[]}
                />
              </Fragment>
            )
          }
          return <UserTurn key={turn.message.id} message={turn.message} />
        }
        const rounds = roundsFromMessages(turn.messages, results)
        const shown = coalesceRounds(rounds)
        const allTools = rounds.flatMap((round) => round.tools)
        const questionMessage = question
        const stoppedTurn = questionMessage?.turn_stopped === true
        const durationSeconds = turnDurationSeconds(questionMessage, turn.messages)
        const baseSteps: WorkStepData[] = allTools.map((tool, toolIndex) => {
          const meta = toolMeta.get(tool.key)
          const duration = meta?.resultAt && meta?.calledAt
            ? secondsBetween(meta.calledAt, meta.resultAt)
            : null
          return {
            key: `${tool.key}-${toolIndex}`,
            label: stepLabel(tool.name, t),
            state: tool.result ? (tool.result.ok === false ? 'failed' : 'done') : 'queued',
            duration: duration != null ? formatWorkedDuration(duration, numberLocale) : undefined,
          }
        })
        const steps = stoppedTurn && baseSteps.length > 0
          ? baseSteps.map((step, stepIndex) =>
              stepIndex === baseSteps.length - 1 ? { ...step, state: 'stopped' as const } : step,
            )
          : baseSteps
        const finalAssistantMessage = [...turn.messages]
          .reverse()
          .find((message) => message.role === 'assistant' && message.content?.trim())
        const lastText = finalAssistantMessage?.content?.trim() ?? ''
        const tokenUsage = stoppedTurn ? null : turnTokenUsage(turn.messages)
        const firstMessageId = turn.messages[0]?.id ?? `assistant-${index}`
        const isLatestTurn = index === entries.length - 1
        const canRegenerate =
          isLatestTurn &&
          !stoppedTurn &&
          !(questionMessage?.attachments && questionMessage.attachments.length > 0) &&
          !!onRegenerate &&
          !streaming &&
          !activeRun &&
          !draft &&
          !pendingUser
        const turnContent = shown.map((round) => (
          <div key={round.key} className="flex min-w-0 flex-col gap-3">
            {round.text ? renderProse(round.text, false) : null}
            {renderCards(round, false)}
          </div>
        ))
        if (stoppedTurn) {
          return (
            <StoppedTurnArticle key={firstMessageId} seconds={durationSeconds} steps={steps}>
              {turnContent}
            </StoppedTurnArticle>
          )
        }
        return (
          <article key={firstMessageId} className="flex min-w-0 flex-col gap-3" data-testid="assistant-turn">
            {steps.length > 0 ? (
              <WorkFold
                title={
                  durationSeconds != null
                    ? t('agents.workspace.timeline.work.workedFor', {
                        time: formatWorkedDuration(durationSeconds, numberLocale),
                        defaultValue: 'Worked for {{time}}',
                      })
                    : t('agents.workspace.timeline.work.worked', { defaultValue: 'Worked' })
                }
                countLabel={stepCountLabel(steps.length, t)}
                steps={steps}
              />
            ) : null}
            {turnContent}
            <TurnActions
              text={lastText}
              tokenUsage={tokenUsage}
              locale={numberLocale}
              feedbackMessageId={finalAssistantMessage?.id ?? null}
              feedback={finalAssistantMessage?.feedback ?? null}
              onFeedback={onFeedback}
              feedbackBusy={!!finalAssistantMessage && feedbackBusyId === finalAssistantMessage.id}
              showRegenerate={canRegenerate}
              onRegenerate={onRegenerate}
              regenerating={regenerating}
            />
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

      {stopped && !draft && !streaming && !persistedStoppedAtEnd ? (
        <StoppedTurnArticle seconds={stopped.seconds} steps={stoppedSteps} />
      ) : null}
    </div>
  )
}
