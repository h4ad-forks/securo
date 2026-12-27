import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/assistant/status-chip'

interface DecisionBarProps {
  ariaLabel: string
  title: string
  subtitle?: string
  secondaryLabel: string
  primaryLabel: string
  primaryIcon?: ReactNode
  onSecondary: () => void
  onPrimary: () => void
  pending?: boolean
  primaryDisabled?: boolean
  readOnly?: boolean
  readOnlyNote?: string
}

export function DecisionBar({
  ariaLabel,
  title,
  subtitle,
  secondaryLabel,
  primaryLabel,
  primaryIcon,
  onSecondary,
  onPrimary,
  pending = false,
  primaryDisabled = false,
  readOnly = false,
  readOnlyNote,
}: DecisionBarProps) {
  const { t } = useTranslation()
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur lg:px-5"
    >
      <div className="min-w-0 flex-1 basis-48">
        <div className="truncate text-[12.5px] font-medium text-foreground">{title}</div>
        {subtitle && (
          <div className="line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">
            {subtitle}
          </div>
        )}
      </div>
      {readOnly && (
        <div className="flex min-w-0 items-center gap-2 text-[11.5px] leading-snug text-muted-foreground">
          <StatusChip tone="neutral" dot>
            {t('inbox.readOnly.badge', 'Read only')}
          </StatusChip>
          <span className="max-w-[220px]">
            {readOnlyNote ?? t('inbox.readOnly.note', 'Viewers can review items but cannot decide them.')}
          </span>
        </div>
      )}
      <div className="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-3 text-[13px]"
          disabled={readOnly || pending}
          onClick={onSecondary}
        >
          {secondaryLabel}
        </Button>
        <Button
          type="button"
          variant="default"
          size="sm"
          className="h-8 px-3 text-[13px]"
          disabled={readOnly || pending || primaryDisabled}
          onClick={onPrimary}
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : primaryIcon}
          {primaryLabel}
        </Button>
      </div>
    </div>
  )
}
