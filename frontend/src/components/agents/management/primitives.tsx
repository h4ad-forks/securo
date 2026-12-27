import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export type StatusTone = 'ok' | 'warn' | 'danger' | 'run' | 'neutral' | 'primary'

const TONE_CLASSES: Record<StatusTone, string> = {
  ok: 'border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  warn: 'border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  danger: 'border-rose-600/30 bg-rose-500/10 text-rose-700 dark:text-rose-400',
  run: 'border-blue-600/30 bg-blue-500/10 text-blue-700 dark:text-blue-400',
  neutral: 'border-border bg-muted text-muted-foreground',
  primary: 'border-transparent bg-accent text-accent-foreground',
}

/** A small status word with a dot. Never colour alone. */
export function StatusChip({
  tone = 'neutral',
  children,
  className,
  dot = true,
}: {
  tone?: StatusTone
  children: ReactNode
  className?: string
  dot?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-none',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </span>
  )
}

/** A quiet tag: Default, Pinned, Proposal. */
export function Tag({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: 'neutral' | 'primary' | 'warn' | 'ok' | 'run'
  children: ReactNode
  className?: string
}) {
  const tones = {
    neutral: 'border-border text-muted-foreground',
    primary: 'border-transparent bg-accent text-accent-foreground',
    warn: 'border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
    ok: 'border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    run: 'border-blue-600/30 bg-blue-500/10 text-blue-700 dark:text-blue-400',
  }
  return (
    <span
      className={cn(
        'inline-flex h-[19px] items-center whitespace-nowrap rounded border px-1.5 text-[10.5px] font-medium leading-none',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

/**
 * The coloured tile that stands for an agent in lists and cards. Custom
 * emoji icons (anything that is not the default `bot`) are drawn as-is;
 * otherwise the first letter of the name is the mark.
 */
export function AgentMark({
  name,
  color,
  icon,
  size = 'md',
  className,
}: {
  name: string
  color?: string | null
  icon?: string | null
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const initial = (name.trim()[0] ?? 'A').toUpperCase()
  const customIcon = icon && icon !== 'bot' && !/^[a-z0-9_-]+$/i.test(icon) ? icon : null
  const sizes = {
    sm: 'size-7 rounded-lg text-[11px]',
    md: 'size-[34px] rounded-[10px] text-[13px]',
    lg: 'size-10 rounded-[11px] text-[15px]',
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid shrink-0 place-items-center font-semibold leading-none tracking-tight text-white',
        sizes[size],
        className,
      )}
      style={{ backgroundColor: color || '#4f46e5' }}
    >
      {customIcon ?? initial}
    </span>
  )
}

/** A titled group of settings rows inside one card. */
export function SettingGroup({
  title,
  description,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section className={cn('mt-3.5 first:mt-0', className)} aria-labelledby={id}>
      {(title || description || actions) && (
        <div className="mb-2 flex items-end justify-between gap-4 px-0.5">
          <div className="min-w-0">
            {title && (
              <h2 id={id} className="text-[13px] font-semibold leading-tight tracking-tight text-foreground">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-0.5 max-w-[560px] text-xs leading-relaxed text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {children}
      </div>
    </section>
  )
}

/**
 * One row in a SettingGroup.
 * `variant="field"` puts a fixed-width label beside an input; `variant="control"`
 * puts the explanation on the left and a switch or button on the right.
 */
export function SettingRow({
  label,
  hint,
  htmlFor,
  labelId,
  variant = 'control',
  children,
  control,
  className,
}: {
  label?: ReactNode
  hint?: ReactNode
  htmlFor?: string
  labelId?: string
  variant?: 'field' | 'control'
  children?: ReactNode
  control?: ReactNode
  className?: string
}) {
  if (variant === 'field') {
    return (
      <div className={cn('grid gap-2 px-4 py-3 sm:grid-cols-[112px_minmax(0,1fr)] sm:items-start sm:gap-4', className)}>
        {label && (
          <Label htmlFor={htmlFor} className="pt-2 text-[12.5px] font-medium text-muted-foreground sm:pt-2.5">
            {label}
          </Label>
        )}
        <div className="min-w-0">
          {children}
          {hint && <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">{hint}</p>}
        </div>
      </div>
    )
  }
  return (
    <div className={cn('flex items-start gap-4 px-4 py-3', className)}>
      <div className="min-w-0 flex-1">
        {label && (
          <span id={labelId} className="block text-[12.5px] font-medium leading-snug text-foreground">
            {label}
          </span>
        )}
        {hint && <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      {(control ?? children) && <div className="flex shrink-0 items-center pt-0.5">{control ?? children}</div>}
    </div>
  )
}

/** One quiet line for an empty list, optionally with one action. */
export function EmptyLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
      <span className="min-w-0 flex-1">{children}</span>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

/** The quiet destructive action (Delete agent, Remove routine). */
export function DangerButton({
  children,
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn(
        'h-9 gap-1.5 px-2.5 text-rose-700 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-300',
        className,
      )}
      {...props}
    >
      {children}
    </Button>
  )
}

/** Page title with optional description and right-aligned actions. */
export function ManagementPageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground">{title}</h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 pt-0.5">{actions}</div>}
    </div>
  )
}

/** A small panel title shown at the top of a studio tab. */
export function StudioPanelHead({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="mb-4">
      <h1 className="text-[22px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground">{title}</h1>
      {description && (
        <p className="mt-1 max-w-[560px] text-[13px] leading-relaxed text-muted-foreground">{description}</p>
      )}
    </div>
  )
}

/** A confirm dialog shared by the delete actions. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  pending,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel: string
  cancelLabel?: string
  pending?: boolean
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {cancelLabel ?? t('common.cancel', 'Cancel')}
          </Button>
          <Button variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
