import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock,
  Loader2,
  Square,
} from 'lucide-react'
import { formatClock } from '@/components/assistant/format'
import { useNowSeconds } from '@/components/assistant/use-now'
import { stepCountLabel } from '@/components/assistant/work-labels'
import { cn } from '@/lib/utils'
import '@/components/assistant/assistant.css'

export type WorkStepState = 'done' | 'current' | 'queued' | 'failed' | 'stopped'

export interface WorkStepData {
  key: string
  label: string
  state: WorkStepState
  /** A measured or timestamp-derived duration, when there is one. */
  duration?: string
}

export function WorkStep({ step }: { step: WorkStepData }) {
  const icon = (() => {
    if (step.state === 'done') {
      return <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
    }
    if (step.state === 'current') {
      return <span className="assistant-spin-ring text-sky-600 dark:text-sky-400" aria-hidden="true" />
    }
    if (step.state === 'failed') {
      return <AlertCircle className="size-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
    }
    if (step.state === 'stopped') {
      return <Square className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
    }
    return <Clock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
  })()
  return (
    <div
      className={cn(
        'flex items-center gap-2 text-[12.5px]',
        step.state === 'done' && 'text-muted-foreground',
        step.state === 'current' && 'font-medium text-sky-700 dark:text-sky-300',
        step.state === 'failed' && 'text-rose-700 dark:text-rose-300',
        (step.state === 'queued' || step.state === 'stopped') && 'text-muted-foreground/80',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{step.label}</span>
      {step.duration ? (
        <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{step.duration}</span>
      ) : null}
    </div>
  )
}

/**
 * A finished turn's work, folded into one calm line that expands into the
 * real steps the agent took. It never invents a step the transcript lacks.
 */
export function WorkFold({
  title,
  steps,
  countLabel,
  defaultOpen = false,
}: {
  title: string
  steps: WorkStepData[]
  countLabel?: string
  defaultOpen?: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(defaultOpen)
  const summary = countLabel ?? (steps.length > 0 ? stepCountLabel(steps.length, t) : undefined)

  if (steps.length === 0) {
    return (
      <div className="flex items-center gap-2 border-b border-border pb-2.5 text-[13px] text-muted-foreground">
        <span>{title}</span>
        {summary ? <span className="ms-auto text-xs font-normal text-muted-foreground">{summary}</span> : null}
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`${title}, ${summary ?? ''}`.trim()}
        className="flex w-full items-center gap-1.5 border-b border-border pb-2.5 text-start text-[13px] font-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
      >
        <ChevronRight
          className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          aria-hidden="true"
        />
        <span>{title}</span>
        {summary ? <span className="ms-auto text-xs font-normal text-muted-foreground">{summary}</span> : null}
      </button>
      {open ? (
        <div className="mt-2.5 flex flex-col gap-1.5 border-s border-border ps-3.5" data-testid="work-steps">
          {steps.map((step) => (
            <WorkStep key={step.key} step={step} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Work in progress: elapsed clock, Stop, the steps done and the current one.
 * The elapsed time reads the run's real started_at through `startedAtMs`.
 */
export function WorkLive({
  startedAtMs,
  steps,
  onStop,
  canStop = true,
}: {
  startedAtMs: number
  steps: WorkStepData[]
  onStop?: () => void
  canStop?: boolean
}) {
  const { t } = useTranslation()
  const now = useNowSeconds(true)
  const elapsed = Math.max(0, Math.floor((now - startedAtMs) / 1000))
  const activeStep = steps.find((step) => step.state !== 'done')
  return (
    <div className="flex flex-col gap-2.5 border-b border-border pb-3" data-testid="work-live">
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Loader2
          className="size-3.5 shrink-0 animate-spin text-sky-600 motion-reduce:animate-none dark:text-sky-400"
          aria-hidden="true"
        />
        <span className="sr-only" role="status" aria-live="polite">
          {activeStep
            ? t('agents.workspace.timeline.work.stepStatus', {
                step: activeStep.label,
                defaultValue: 'Working on {{step}}',
              })
            : t('agents.workspace.timeline.work.working', { defaultValue: 'Working' })}
        </span>
        <span className="assistant-shimmer">
          {t('agents.workspace.timeline.work.workingFor', {
            time: formatClock(elapsed),
            defaultValue: 'Working for {{time}}',
          })}
        </span>
        {onStop ? (
          <button
            type="button"
            onClick={onStop}
            disabled={!canStop}
            aria-label={t('agents.workspace.timeline.work.stopAria', { defaultValue: 'Stop this work' })}
            className="ms-auto rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 dark:hover:text-rose-300"
          >
            {t('agents.workspace.timeline.work.stop', { defaultValue: 'Stop' })}
          </button>
        ) : null}
      </div>
      {steps.length > 0 ? (
        <div className="ms-1 flex flex-col gap-1.5 border-s border-border ps-3.5" data-testid="work-live-steps">
          {steps.map((step) => (
            <WorkStep key={step.key} step={step} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** The quiet placeholder under live work while no answer text has arrived. */
export function WorkPendingAnswer() {
  const { t } = useTranslation()
  return (
    <div className="space-y-2.5" data-testid="work-pending-answer">
      <p className="text-[13px] text-muted-foreground">
        {t('agents.workspace.timeline.work.pendingNote', {
          defaultValue: 'The summary will appear here when it finishes.',
        })}
      </p>
      <div className="space-y-2" aria-hidden="true">
        <span className="block h-2.5 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <span className="block h-2.5 w-[64%] animate-pulse rounded bg-muted motion-reduce:animate-none" />
      </div>
    </div>
  )
}
