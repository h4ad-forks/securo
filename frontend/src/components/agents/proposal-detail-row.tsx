import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One label/value row inside a proposal's inset detail list. */
export function ProposalDetailRow({
  label,
  value,
  mono = false,
}: {
  label: string
  value: ReactNode
  mono?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-2 text-[13px] last:border-b-0">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'min-w-0 break-words text-end font-medium text-foreground tabular-nums',
          mono && 'font-mono text-xs font-normal',
        )}
      >
        {value}
      </dd>
    </div>
  )
}
