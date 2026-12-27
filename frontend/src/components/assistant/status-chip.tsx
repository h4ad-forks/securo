import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type StatusTone = 'neutral' | 'run' | 'warn' | 'ok' | 'danger' | 'primary'

const TONES: Record<StatusTone, string> = {
  neutral: 'border-border bg-muted/50 text-muted-foreground',
  run: 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  ok: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  danger: 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  primary: 'border-primary/30 bg-primary/10 text-primary',
}

/**
 * A state shown as a word plus a dot or icon, never colour alone. The run
 * tone carries a slow ring, the one motion the working state uses.
 */
export function StatusChip({
  tone = 'neutral',
  children,
  dot = false,
  icon,
  spinning = false,
  className,
  ...rest
}: {
  tone?: StatusTone
  children: ReactNode
  dot?: boolean
  icon?: ReactNode
  spinning?: boolean
  className?: string
  'data-testid'?: string
  role?: 'status'
  'aria-live'?: 'polite' | 'off'
}) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium whitespace-nowrap tabular-nums',
        TONES[tone],
        className,
      )}
      {...rest}
    >
      {spinning ? (
        <span className="assistant-spin-ring" aria-hidden="true" />
      ) : icon ? (
        <span className="inline-flex shrink-0 items-center [&>svg]:size-3" aria-hidden="true">
          {icon}
        </span>
      ) : dot ? (
        <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      ) : null}
      {children}
    </span>
  )
}
