import type { ReactNode } from 'react'
import {
  ArrowLeftRight,
  ArrowRight,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock,
  FileText,
  Info,
  Link2,
  MessageSquare,
  Shield,
  Sparkles,
  Tag,
  Target,
  TrendingUp,
  TriangleAlert,
  Users,
  Wallet,
  Zap,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { InboxItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import { inboxSourceBucket } from './helpers'

function inboxItemIconElement(item: InboxItem): ReactNode {
  if (item.type === 'category_suggestion') return <Sparkles />
  if (item.type === 'reconciliation') return <Link2 />
  const kind = item.kind
  if (kind === 'categorize') return <Sparkles />
  if (kind.includes('budget')) return <Wallet />
  if (kind.includes('rule')) return <Zap />
  if (kind.includes('routine')) return <CalendarClock />
  if (kind.includes('goal')) return <Target />
  if (kind.includes('asset')) return <TrendingUp />
  if (kind.includes('payee')) return <Users />
  if (kind.includes('category')) return <Tag />
  if (kind.includes('recurring')) return <CalendarClock />
  if (kind === 'link_transfer' || kind === 'unlink_transfer') return <Link2 />
  if (kind.includes('transaction')) return <ArrowLeftRight />
  return <FileText />
}

export function InboxKindTile({
  item,
  className,
}: {
  item: InboxItem
  className?: string
}) {
  const bucket = inboxSourceBucket(item)
  const tone =
    item.type === 'category_suggestion' || item.kind === 'categorize'
      ? 'border-transparent bg-primary/10 text-primary'
      : bucket === 'rules'
        ? 'border-border bg-muted text-muted-foreground'
        : 'border-border bg-muted text-muted-foreground'
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-5 shrink-0 place-items-center rounded-md border [&>svg]:size-3',
        tone,
        className,
      )}
    >
      {inboxItemIconElement(item)}
    </span>
  )
}

export function AgentBadge({
  name,
  color,
  className,
}: {
  name: string
  color?: string | null
  className?: string
}) {
  const initial = (name.trim()[0] ?? 'A').toUpperCase()
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid size-[22px] shrink-0 place-items-center rounded-md text-[10.5px] font-semibold text-white',
        className,
      )}
      style={{ backgroundColor: color || 'var(--primary)' }}
    >
      {initial}
    </span>
  )
}

export function InboxCard({
  title,
  aside,
  children,
  className,
}: {
  title?: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('overflow-hidden rounded-2xl border border-border bg-card', className)}>
      {title && (
        <div className="flex items-center gap-2 border-b border-border px-3.5 py-3">
          <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">{title}</h2>
          {aside && <div className="ms-auto flex shrink-0 items-center gap-2">{aside}</div>}
        </div>
      )}
      <div className="p-3.5">{children}</div>
    </section>
  )
}

export function SectionHeading({
  title,
  subtitle,
  aside,
}: {
  title: string
  subtitle?: string
  aside?: ReactNode
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">{title}</h2>
      {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
      {aside && <div className="ms-auto flex shrink-0 items-center gap-2">{aside}</div>}
    </div>
  )
}

export function DetailRow({
  label,
  before,
  after,
  stacked = false,
}: {
  label: string
  before?: string
  after: ReactNode
  stacked?: boolean
}) {
  return (
    <div
      className={cn(
        'flex gap-4 border-b border-border py-2.5 text-[13px] last:border-b-0',
        stacked ? 'flex-col gap-1' : 'items-start justify-between',
      )}
    >
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'min-w-0 break-words font-medium text-foreground',
          !stacked && 'text-end',
        )}
      >
        {before !== undefined ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span className="font-normal text-muted-foreground line-through decoration-muted-foreground/50">
              {before}
            </span>
            <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{after}</span>
          </span>
        ) : (
          after
        )}
      </dd>
    </div>
  )
}

export function DetailList({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <dl
      aria-label={label}
      className={cn(
        'rounded-xl border border-border bg-background/60 px-3',
        className,
      )}
    >
      {children}
    </dl>
  )
}

export function QuietRow({
  icon,
  title,
  children,
  className,
}: {
  icon?: ReactNode
  title?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5', className)}>
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary [&>svg]:size-3.5"
      >
        {icon ?? <Info />}
      </span>
      <div className="min-w-0 flex-1">
        {title && <div className="text-[12.5px] font-medium leading-snug text-foreground">{title}</div>}
        <div className="text-[12.5px] leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}

export function ReasonList({
  title,
  reasons,
  evidence = [],
}: {
  title: string
  reasons: string[]
  evidence?: string[]
}) {
  if (reasons.length === 0 && evidence.length === 0) return null
  return (
    <section aria-label={title}>
      <SectionHeading title={title} />
      {reasons.length > 0 && (
        <ul className="space-y-1.5">
          {reasons.map((reason, index) => (
            <li key={`${reason}-${index}`} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
              <Shield className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}
      {evidence.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {evidence.map((line, index) => (
            <li key={`${line}-${index}`} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function EvidenceClaimList({
  claims,
}: {
  claims: { label: string; good: boolean }[]
}) {
  if (claims.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5">
      {claims.map((claim) => (
        <li key={claim.label} className="flex items-start gap-2 text-[12.5px] leading-snug text-muted-foreground">
          {claim.good ? (
            <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : (
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          )}
          <span>{claim.label}</span>
        </li>
      ))}
    </ul>
  )
}

export function JsonDisclosure({ value }: { value: unknown }) {
  const { t } = useTranslation()
  return (
    <details className="group rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3 shrink-0 group-open:hidden" aria-hidden="true" />
        <ChevronDown className="hidden size-3 shrink-0 group-open:block" aria-hidden="true" />
        {t('inbox.detail.showRaw', 'Show raw payload')}
      </summary>
      <pre className="max-h-72 overflow-auto border-t border-border bg-background/60 px-3 py-2 font-mono text-[11px] leading-snug text-foreground">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  )
}

export function OffNotice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2.5 text-[12.5px] leading-relaxed text-muted-foreground">
      <Info className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  )
}

export function InboxLinkRow({
  href,
  icon,
  children,
  className,
}: {
  href: string
  icon?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <Link
      to={href}
      className={cn(
        'flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3.5 [&>svg]:shrink-0',
        className,
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight className="ms-auto size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  )
}

export function InboxOriginIcon({ item }: { item: InboxItem }) {
  const bucket = inboxSourceBucket(item)
  return (
    <>
      {bucket === 'thread' ? <MessageSquare /> : bucket === 'routine' ? <Bot /> : bucket === 'external' ? <Bot /> : <Zap />}
    </>
  )
}

export function InboxClockIcon() {
  return <Clock aria-hidden="true" />
}
