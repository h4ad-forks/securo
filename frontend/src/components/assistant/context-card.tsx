import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  Book,
  Brain,
  Check,
  ChevronRight,
  Clock,
  Layers,
  Settings,
  Square,
  Undo2,
  Wrench,
  X,
} from 'lucide-react'
import type { Agent, AgentRunNow } from '@/lib/api'
import type { MyQuotas } from '@/types'
import { agentLabel } from '@/lib/agent-label'
import type { StatusTone } from '@/components/assistant/status-chip'
import { AgentMark } from '@/components/assistant/agent-mark'
import { stepCountLabel } from '@/components/assistant/work-labels'
import { Hint } from '@/components/ui/tooltip'
import {
  formatClock,
  formatQuotaReset,
  formatStartedAt,
  formatWorkedDuration,
} from '@/components/assistant/format'
import { useNowSeconds } from '@/components/assistant/use-now'
import { cn } from '@/lib/utils'

export function ContextSection({
  label,
  children,
  className,
}: {
  label?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('border-b border-border px-2.5 py-2.5 last:border-b-0', className)}>
      {label ? (
        <h2 className="flex items-center justify-between px-1.5 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          {label}
        </h2>
      ) : null}
      {children}
    </section>
  )
}

export function ContextKv({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1.5 py-1 text-[12.5px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn('min-w-0 text-end text-muted-foreground/90', className)}>{children}</span>
    </div>
  )
}

const ROW_CLASS =
  'flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-start text-[13px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

function ContextRow({
  icon,
  label,
  right,
  href,
  onClick,
  tone = 'neutral',
  testId,
}: {
  icon: ReactNode
  label: string
  right?: ReactNode
  href?: string
  onClick?: () => void
  tone?: 'neutral' | 'warn' | 'ok' | 'run'
  testId?: string
}) {
  const toneClass =
    tone === 'warn'
      ? 'text-amber-800 hover:bg-amber-500/10 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200'
      : tone === 'ok'
        ? 'text-muted-foreground'
        : tone === 'run'
          ? 'text-sky-700 dark:text-sky-300'
          : ''
  const iconClass =
    tone === 'warn'
      ? 'text-amber-600 dark:text-amber-400'
      : tone === 'ok'
        ? 'text-emerald-600 dark:text-emerald-400'
        : tone === 'run'
          ? 'text-sky-600 dark:text-sky-400'
          : 'text-muted-foreground'
  const content = (
    <>
      <span className={cn('inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-4', iconClass)} aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {right !== undefined && right !== null ? (
        <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{right}</span>
      ) : null}
    </>
  )
  if (href) {
    return (
      <Link to={href} className={cn(ROW_CLASS, toneClass)} data-testid={testId}>
        {content}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn(ROW_CLASS, toneClass, 'cursor-pointer')} data-testid={testId}>
        {content}
      </button>
    )
  }
  return (
    <div className={cn('flex items-center gap-2 px-1.5 py-1.5 text-[13px] text-muted-foreground', toneClass)} data-testid={testId}>
      {content}
    </div>
  )
}

/** The quiet line shown when an agent has nothing set up yet. */
export function NotSetUpLine({
  agentId,
  missing,
  managed = false,
}: {
  agentId: string
  missing: ('knowledge' | 'memory' | 'tools' | 'routines')[]
  managed?: boolean
}) {
  const { t } = useTranslation()
  const labels: Record<(typeof missing)[number], string> = {
    knowledge: t('agents.workspace.context.knowledge', { defaultValue: 'Knowledge' }),
    memory: t('agents.workspace.context.memory', { defaultValue: 'Memory' }),
    tools: t('agents.workspace.context.tools', { defaultValue: 'Tools' }),
    routines: t('agents.workspace.context.routinesLabel', { defaultValue: 'Routines' }),
  }
  const tabFor: Record<(typeof missing)[number], string> = {
    knowledge: 'knowledge',
    memory: 'knowledge',
    tools: 'tools',
    routines: 'routines',
  }
  const hrefFor = (item: (typeof missing)[number]) =>
    managed && (item === 'knowledge' || item === 'memory')
      ? '/assistant/knowledge'
      : `/agents/${agentId}?tab=${tabFor[item]}`
  return (
    <p className="px-1.5 pb-0.5 text-[12px] leading-relaxed text-muted-foreground" data-testid="context-not-set-up">
      {t('agents.workspace.context.notSetUp', { defaultValue: 'Not set up:' })}{' '}
      {missing.map((item, index) => (
        <span key={item}>
          {index > 0 ? ' · ' : null}
          <Link
            to={hrefFor(item)}
            className="underline decoration-muted-foreground/50 underline-offset-2 hover:text-foreground"
          >
            {labels[item]}
          </Link>
        </span>
      ))}
      {' · '}
      <Link
        to={`/agents/${agentId}?tab=profile`}
        className="underline decoration-muted-foreground/50 underline-offset-2 hover:text-foreground"
      >
        {t('agents.workspace.context.setUp', { defaultValue: 'Set up' })}
      </Link>
    </p>
  )
}

export interface ContextCardProps {
  agent: Agent
  newThread?: boolean
  providerLabel?: string | null
  modelLabel?: string | null
  startedAt?: string | null
  lastAnswer?: { seconds: number | null; steps: number; stopped?: boolean } | null
  status?: { tone: StatusTone; label: string } | null
  activeRun?: AgentRunNow | null
  pageContextLabel?: string | null
  readOnly?: boolean
  activeStepLabel?: string | null
  activeStepsDone?: number
  activeStepsTotal?: number
  stopped?: boolean
  pendingProposal?: { title: string; detail?: string | null } | null
  latestResolution?: { status: 'applied' | 'dismissed' | 'undone'; detail?: string | null } | null
  knowledgeCount?: number
  memoryCount?: number
  toolsEnabled?: number | null
  routinesCount?: number | null
  quota?: MyQuotas
  locale: string
  onFocusProposal?: () => void
  onClose?: () => void
  className?: string
}

function countLabel(
  count: number | undefined,
  t: (key: string, options?: Record<string, unknown>) => string,
  key: string,
  manyDefault: string,
): string {
  if (count === undefined) return '…'
  return t(key, { count, defaultValue: manyDefault })
}

/** The quiet card beside the thread: agent, thread facts, context and usage. */
export function ContextCard({
  agent,
  newThread = false,
  providerLabel,
  modelLabel,
  startedAt,
  lastAnswer,
  status,
  activeRun,
  pageContextLabel,
  readOnly = false,
  activeStepLabel,
  activeStepsDone = 0,
  activeStepsTotal = 0,
  stopped = false,
  pendingProposal,
  latestResolution,
  knowledgeCount,
  memoryCount,
  toolsEnabled,
  routinesCount,
  quota,
  locale,
  onFocusProposal,
  onClose,
  className,
}: ContextCardProps) {
  const { t } = useTranslation()
  const name = agentLabel(agent, t)
  const now = useNowSeconds(!!activeRun)
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)
  const quotaCounter = quota?.counters.find((counter) => counter.counter === 'max_assistant_messages_per_month')
  const percent = quotaCounter && quotaCounter.maximum > 0
    ? Math.min(100, Math.max(0, Math.round((quotaCounter.current / quotaCounter.maximum) * 100)))
    : 0
  const missingBase: ('knowledge' | 'memory' | 'routines')[] = []
  if (knowledgeCount === 0) missingBase.push('knowledge')
  if (memoryCount === 0) missingBase.push('memory')
  if (routinesCount === 0) missingBase.push('routines')
  const notSetUp = knowledgeCount === 0 && memoryCount === 0
  const notSetUpNew = knowledgeCount === 0 && memoryCount === 0 && (toolsEnabled === 0 || toolsEnabled === undefined) && (routinesCount === 0 || routinesCount === undefined)
  const missingNew: ('knowledge' | 'memory' | 'tools' | 'routines')[] = [
    ...(knowledgeCount === 0 ? (['knowledge'] as const) : []),
    ...(memoryCount === 0 ? (['memory'] as const) : []),
    ...(routinesCount === 0 ? (['routines'] as const) : []),
    ...(toolsEnabled === 0 ? (['tools'] as const) : []),
  ]

  const diffSeconds = activeRun ? Math.max(0, Math.floor(now / 1000 - activeRun.started_at)) : 0
  const lastAnswerParts: string[] = []
  if (lastAnswer?.seconds != null) lastAnswerParts.push(formatWorkedDuration(lastAnswer.seconds, locale))
  if (lastAnswer && lastAnswer.steps > 0) lastAnswerParts.push(stepCountLabel(lastAnswer.steps, t))

  return (
    <div
      className={cn('assistant-glass assistant-elevated overflow-hidden rounded-2xl border border-border', className)}
      data-testid="assistant-context-card"
    >
      <ContextSection
        label={
          <span className="flex w-full items-center justify-between">
            <span>{t('agents.workspace.context.agent', { defaultValue: 'Agent' })}</span>
            {onClose ? (
              <Hint label={t('agents.workspace.context.closeContext', { defaultValue: 'Close context' })}>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('agents.workspace.context.closeContext', { defaultValue: 'Close context' })}
                  className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </Hint>
            ) : null}
          </span>
        }
      >
        <div className="flex items-start gap-2.5 px-1.5 pb-2 pt-0.5">
          <AgentMark agent={agent} size="md" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium leading-tight text-foreground">{name}</div>
            <div className="mt-0.5 truncate text-[11.5px] leading-snug text-muted-foreground">
              {[
                agent.is_default
                  ? t('agents.workspace.context.defaultAgent', { defaultValue: 'Default agent' })
                  : t('agents.workspace.context.customAgent', { defaultValue: 'Custom agent' }),
                providerLabel,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
          {agent.is_default ? (
            <span className="shrink-0 rounded border border-transparent bg-accent px-1.5 py-0.5 text-[10.5px] font-medium text-accent-foreground">
              {t('agents.workspace.context.defaultTag', { defaultValue: 'Default' })}
            </span>
          ) : null}
        </div>
        <ContextRow
          icon={<Settings />}
          label={t('agents.workspace.context.agentSettings', { defaultValue: 'Agent settings' })}
          href={`/agents/${agent.id}`}
          right={<ChevronRight className="size-3.5" aria-hidden="true" />}
          testId="context-agent-settings"
        />
        {readOnly ? (
          <p
            className="px-1.5 pt-1 text-[11.5px] leading-snug text-muted-foreground"
            data-testid="context-read-only"
          >
            {t('agents.workspace.readOnly.note', {
              defaultValue: 'Read only: the assistant can answer questions but cannot change your data.',
            })}
          </p>
        ) : null}
      </ContextSection>

      {pendingProposal ? (
        <ContextSection label={t('agents.workspace.context.waitingForYou', { defaultValue: 'Waiting for you' })}>
          <ContextRow
            icon={<Clock />}
            label={pendingProposal.title}
            right={pendingProposal.detail || undefined}
            tone="warn"
            onClick={onFocusProposal}
            testId="context-waiting"
          />
          <p className="px-1.5 pt-0.5 text-[11.5px] leading-snug text-muted-foreground">
            {t('agents.workspace.context.waitingNote', { defaultValue: 'One decision is waiting in the thread.' })}
          </p>
        </ContextSection>
      ) : latestResolution ? (
        <ContextSection
          label={
            latestResolution.status === 'applied' || latestResolution.status === 'undone'
              ? t('agents.workspace.context.lastChange', { defaultValue: 'Last change' })
              : t('agents.workspace.context.proposal', { defaultValue: 'Proposal' })
          }
        >
          <ContextRow
            icon={
              latestResolution.status === 'applied'
                ? <Check />
                : latestResolution.status === 'undone'
                  ? <Undo2 />
                  : <X />
            }
            label={
              latestResolution.status === 'applied'
                ? t('agents.workspace.context.applied', { defaultValue: 'Change applied' })
                : latestResolution.status === 'undone'
                  ? t('agents.proposal.undone', { defaultValue: 'Undone' })
                  : t('agents.workspace.context.dismissed', { defaultValue: 'Dismissed' })
            }
            right={latestResolution.detail || undefined}
            tone={latestResolution.status === 'applied' ? 'ok' : 'neutral'}
            testId="context-resolution"
          />
          <p className="px-1.5 pt-0.5 text-[11.5px] leading-snug text-muted-foreground">
            {latestResolution.status === 'applied'
              ? t('agents.workspace.context.appliedNote', { defaultValue: 'The change was applied.' })
              : latestResolution.status === 'undone'
                ? t('agents.proposal.undoneDetail', { defaultValue: 'Changes reversed' })
                : t('agents.workspace.context.dismissedNote', { defaultValue: 'No changes were made.' })}
          </p>
        </ContextSection>
      ) : null}

      {newThread ? (
        <>
          <ContextSection label={t('agents.workspace.context.thisAgentCanUse', { defaultValue: 'This agent can use' })}>
            {notSetUpNew ? (
              <NotSetUpLine agentId={agent.id} missing={missingNew} />
            ) : (
              <>
                <ContextRow
                  icon={<Book />}
                  label={t('agents.workspace.context.knowledge', { defaultValue: 'Knowledge' })}
                  href={agent.is_managed ? '/assistant/knowledge' : `/agents/${agent.id}?tab=knowledge`}
                  right={
                    knowledgeCount === undefined
                      ? '…'
                      : knowledgeCount === 0
                        ? t('agents.workspace.context.setUp', { defaultValue: 'Set up' })
                        : countLabel(
                            knowledgeCount,
                            t,
                            'agents.workspace.context.files',
                            '{{count}} files',
                          )
                  }
                />
                <ContextRow
                  icon={<Brain />}
                  label={t('agents.workspace.context.memory', { defaultValue: 'Memory' })}
                  href={agent.is_managed ? '/assistant/knowledge' : `/agents/${agent.id}?tab=knowledge`}
                  right={
                    memoryCount === undefined
                      ? '…'
                      : memoryCount === 0
                        ? t('agents.workspace.context.setUp', { defaultValue: 'Set up' })
                        : countLabel(
                            memoryCount,
                            t,
                            'agents.workspace.context.notes',
                            '{{count}} notes',
                          )
                  }
                />
                <ContextRow
                  icon={<Wrench />}
                  label={t('agents.workspace.context.tools', { defaultValue: 'Tools' })}
                  href={`/agents/${agent.id}?tab=tools`}
                  right={
                    toolsEnabled == null
                      ? '…'
                      : toolsEnabled === 0
                        ? t('agents.workspace.context.setUp', { defaultValue: 'Set up' })
                        : t('agents.workspace.context.enabledTools', {
                            count: toolsEnabled,
                            defaultValue: `${toolsEnabled} enabled`,
                          })
                  }
                />
                <ContextRow
                  icon={<Clock />}
                  label={t('agents.workspace.context.routinesLabel', { defaultValue: 'Routines' })}
                  href={`/agents/${agent.id}?tab=routines`}
                  right={
                    routinesCount == null
                      ? '…'
                      : routinesCount === 0
                        ? t('agents.workspace.context.setUp', { defaultValue: 'Set up' })
                        : countLabel(
                            routinesCount,
                            t,
                            'agents.workspace.context.routines',
                            '{{count}} routines',
                          )
                  }
                />
              </>
            )}
          </ContextSection>
          <ContextSection label={t('agents.workspace.context.newThread', { defaultValue: 'New thread' })}>
            <p className="px-1.5 pb-0.5 text-[11.5px] leading-snug text-muted-foreground">
              {t('agents.workspace.context.newThreadNote', {
                defaultValue: 'Every thread keeps its own work, proposals and answers.',
              })}
            </p>
          </ContextSection>
        </>
      ) : (
        <>
          <ContextSection label={t('agents.workspace.context.thisThread', { defaultValue: 'This thread' })}>
            {startedAt ? (
              <ContextKv label={t('agents.workspace.context.started', { defaultValue: 'Started' })}>
                {formatStartedAt(startedAt, locale, t, new Date(now))}
              </ContextKv>
            ) : null}
            {status ? (
              <ContextKv
                label={t('agents.workspace.context.status', { defaultValue: 'Status' })}
                className={cn(
                  'font-medium',
                  status.tone === 'run' && 'text-sky-700 dark:text-sky-300',
                  status.tone === 'warn' && 'text-amber-800 dark:text-amber-300',
                  status.tone === 'ok' && 'text-emerald-700 dark:text-emerald-300',
                  status.tone === 'danger' && 'text-rose-700 dark:text-rose-300',
                )}
              >
                {status.label}
              </ContextKv>
            ) : lastAnswerParts.length > 0 ? (
              <ContextKv label={t('agents.workspace.context.lastAnswer', { defaultValue: 'Last answer' })}>
                {lastAnswerParts.join(' · ')}
              </ContextKv>
            ) : null}
            {modelLabel ? (
              <ContextKv
                label={t('agents.workspace.context.model', { defaultValue: 'Model' })}
                className="font-mono text-[11.5px]"
              >
                {modelLabel}
              </ContextKv>
            ) : null}
          </ContextSection>

          {activeRun ? (
            <ContextSection label={t('agents.workspace.context.work', { defaultValue: 'Work' })}>
              <ContextRow
                icon={<span className="assistant-spin-ring" />}
                label={activeStepLabel || t('agents.workspace.timeline.work.thinking', { defaultValue: 'Thinking' })}
                right={formatClock(diffSeconds)}
                tone="run"
                testId="context-work-current"
              />
              {activeStepsTotal > 0 ? (
                <ContextKv label={t('agents.workspace.context.steps', { defaultValue: 'Steps' })}>
                  {t('agents.workspace.context.stepsDone', {
                    done: activeStepsDone,
                    total: activeStepsTotal,
                    defaultValue: `${activeStepsDone} of ${activeStepsTotal} done`,
                  })}
                </ContextKv>
              ) : null}
              <ContextKv label={t('agents.workspace.context.runsInBackground', { defaultValue: 'Runs in background' })}>
                {t('agents.workspace.context.yes', { defaultValue: 'Yes' })}
              </ContextKv>
              <p className="px-1.5 pt-1 text-[11.5px] leading-snug text-muted-foreground">
                {t('agents.workspace.context.backgroundNote', {
                  defaultValue: 'You can close this and come back. The answer stays in this thread.',
                })}
              </p>
            </ContextSection>
          ) : stopped ? (
            <ContextSection label={t('agents.workspace.context.work', { defaultValue: 'Work' })}>
              <ContextRow
                icon={<Square />}
                label={t('agents.workspace.context.stoppedByYou', { defaultValue: 'Stopped by you' })}
                testId="context-work-stopped"
              />
              <p className="px-1.5 pt-1 text-[11.5px] leading-snug text-muted-foreground">
                {t('agents.workspace.context.stoppedNote', {
                  defaultValue: 'No changes were made. Ask again to start over in this thread.',
                })}
              </p>
            </ContextSection>
          ) : null}

          <ContextSection label={t('agents.workspace.context.context', { defaultValue: 'Context' })}>
            {notSetUp ? (
              <NotSetUpLine agentId={agent.id} missing={missingBase} managed={agent.is_managed} />
            ) : (
              <>
                <ContextRow
                  icon={<Book />}
                  label={t('agents.workspace.context.knowledge', { defaultValue: 'Knowledge' })}
                  href={agent.is_managed ? '/assistant/knowledge' : `/agents/${agent.id}?tab=knowledge`}
                  right={
                    knowledgeCount === undefined
                      ? '…'
                      : knowledgeCount === 0
                        ? t('agents.workspace.context.setUp', { defaultValue: 'Set up' })
                        : countLabel(
                            knowledgeCount,
                            t,
                            'agents.workspace.context.files',
                            '{{count}} files',
                          )
                  }
                />
                <ContextRow
                  icon={<Brain />}
                  label={t('agents.workspace.context.memory', { defaultValue: 'Memory' })}
                  href={agent.is_managed ? '/assistant/knowledge' : `/agents/${agent.id}?tab=knowledge`}
                  right={
                    memoryCount === undefined
                      ? '…'
                      : memoryCount === 0
                        ? t('agents.workspace.context.setUp', { defaultValue: 'Set up' })
                        : countLabel(
                            memoryCount,
                            t,
                            'agents.workspace.context.notes',
                            '{{count}} notes',
                          )
                  }
                />
                <ContextRow
                  icon={<Layers />}
                  label={t('agents.workspace.context.pageContext', { defaultValue: 'Page context' })}
                  right={
                    pageContextLabel?.trim()
                      ? pageContextLabel.trim()
                      : t('agents.workspace.context.none', { defaultValue: 'None' })
                  }
                  testId="context-page-context"
                />
              </>
            )}
          </ContextSection>
        </>
      )}

      {quotaCounter ? (
        <ContextSection label={t('agents.workspace.context.usage', { defaultValue: 'Usage' })}>
          <div className="px-1.5 pb-1 pt-0.5">
            <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] tabular-nums text-muted-foreground">
              <span>
                {t('agents.workspace.context.usageCount', {
                  current: quotaCounter.current,
                  maximum: quotaCounter.maximum,
                  count: quotaCounter.maximum,
                  defaultValue: `${quotaCounter.current} of ${quotaCounter.maximum} messages`,
                })}
              </span>
              <span>
                {t('agents.workspace.context.resets', {
                  date: formatQuotaReset(locale, new Date(now)),
                  defaultValue: `Resets ${formatQuotaReset(locale, new Date(now))}`,
                })}
              </span>
            </div>
          </div>
        </ContextSection>
      ) : null}

      <ContextSection>
        <div className="flex items-center gap-1.5 px-1 pb-0.5 text-[11.5px] text-muted-foreground">
          <kbd className="rounded border border-border px-1 py-px font-mono text-[10px]">
            {isMac ? '⌘J' : 'Ctrl J'}
          </kbd>
          <span>{t('agents.workspace.context.shortcut', { defaultValue: 'Ask the assistant on any page' })}</span>
        </div>
      </ContextSection>
    </div>
  )
}
