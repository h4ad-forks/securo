import { Bot, Home, MessageSquare, Search, Workflow, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Input } from '@/components/ui/input'
import { Hint } from '@/components/ui/tooltip'
import { ShellLogo } from '@/components/shell-logo'
import type { InboxItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatRelativeTime, groupInboxItems, localeFor, safeDecode, asString } from './helpers'
import { InboxKindTile } from './primitives'

interface InboxRailProps {
  items: InboxItem[]
  waiting: number
  selectedItemId: string | null
  onSelect: (item: InboxItem) => void
  search: string
  onSearchChange: (value: string) => void
  workspaceName: string
  className?: string
}

export function InboxRail({
  items,
  waiting,
  selectedItemId,
  onSelect,
  search,
  onSearchChange,
  workspaceName,
  className,
}: InboxRailProps) {
  const { t, i18n } = useTranslation()
  const locale = localeFor(i18n.resolvedLanguage ?? i18n.language)
  const query = search.trim().toLowerCase()
  const visible = query
    ? items.filter((item) =>
        [item.title, item.summary, item.source, item.kind, item.type]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query)),
      )
    : items
  const groups = groupInboxItems(visible, t)
  const workspaceInitial = (workspaceName.trim()[0] ?? 'W').toUpperCase()
  const selectedDecoded = selectedItemId ? safeDecode(selectedItemId) : null

  return (
    <aside
      aria-label={t('inbox.queue.label', 'Inbox queue')}
      className={cn(
        'min-h-0 shrink-0 flex-col border-b border-border bg-card lg:sticky lg:top-0 lg:h-dvh lg:border-b-0 lg:border-e',
        className,
      )}
    >
      <div className="flex h-[52px] shrink-0 items-center gap-2 px-3.5">
        <span
          aria-hidden="true"
          className="grid size-[25px] shrink-0 place-items-center rounded-[7px] bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
        >
          <ShellLogo size={15} />
        </span>
        <span className="text-sm font-semibold tracking-tight">
          {t('app.name', 'Securo')}
        </span>
        <Link
          to="/"
          aria-label={t('inbox.workspacePill', 'Workspace: {{name}}', { name: workspaceName })}
          className="ms-auto inline-flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden="true"
            className="grid size-[17px] shrink-0 place-items-center rounded-[5px] bg-muted text-[9.5px] font-semibold text-muted-foreground"
          >
            {workspaceInitial}
          </span>
          <span className="hidden max-w-[110px] truncate sm:inline">{workspaceName}</span>
        </Link>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2.5">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('inbox.search.placeholder', 'Search proposals')}
            aria-label={t('inbox.search.label', 'Search proposals')}
            className="h-9 bg-muted/60 ps-8 pe-8 text-[13px]"
          />
          {search && (
            <Hint label={t('inbox.search.clear', 'Clear search')}>
              <button
                type="button"
                aria-label={t('inbox.search.clear', 'Clear search')}
                onClick={() => onSearchChange('')}
                className="absolute end-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </Hint>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-0 pb-3 pt-0.5 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
        <div className="flex h-7 items-center justify-between gap-2 px-3.5 text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground">
          <span>{t('inbox.queue.title', 'Queue')}</span>
          <span>
            {waiting > 0
              ? t('inbox.queue.waiting', {
                  count: waiting,
                  defaultValue: '{{count}} waiting · newest first',
                })
              : t('inbox.queue.waitingZero', 'Waiting 0')}
          </span>
        </div>

        {items.length === 0 ? (
          <p className="px-3.5 pt-1 text-xs leading-relaxed text-muted-foreground">
            {t('inbox.queue.empty', 'Nothing waiting.')}
          </p>
        ) : visible.length === 0 ? (
          <p className="px-3.5 pt-1 text-xs leading-relaxed text-muted-foreground">
            {t('inbox.search.empty', 'No items match your search.')}
          </p>
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-label={group.label} className="mt-2.5">
              <div className="flex h-7 items-center gap-2 px-3.5 text-[11.5px] font-medium text-muted-foreground">
                <span className="truncate">{group.label}</span>
                <span className="ms-auto tabular-nums">{group.items.length}</span>
              </div>
              {group.items.map((item) => {
                const isSelected = selectedDecoded === item.id
                const time = formatRelativeTime(item.created_at, locale, t)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item)}
                    aria-current={isSelected ? 'page' : undefined}
                    className={cn(
                      'mx-2 my-0.5 flex w-[calc(100%-1rem)] flex-col gap-1 rounded-xl border px-2.5 py-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isSelected
                        ? 'border-border bg-muted'
                        : 'border-transparent hover:bg-muted/60',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <InboxKindTile item={item} />
                      <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                        {asString(item.source) ?? item.title}
                      </span>
                      {time && (
                        <span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
                          {time}
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        'text-[13px] font-medium leading-snug',
                        isSelected ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {item.title}
                    </span>
                    {item.summary && (
                      <span className="line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">
                        {item.summary}
                      </span>
                    )}
                  </button>
                )
              })}
            </section>
          ))
        )}
      </div>

      <nav
        aria-label={t('inbox.footer.label', 'Workspace links')}
        className="flex shrink-0 flex-col gap-px border-t border-border px-2 pb-2 pt-1.5"
      >
        <RailLink to="/routines" icon={<Workflow />}>
          {t('nav.routines', 'Routines')}
        </RailLink>
        <RailLink to="/agents" icon={<Bot />}>
          {t('nav.agents', 'Agents')}
        </RailLink>
        <RailLink to="/assistant" icon={<MessageSquare />}>
          {t('nav.assistant', 'Assistant')}
        </RailLink>
        <div className="my-1 h-px bg-border" aria-hidden="true" />
        <RailLink to="/" icon={<Home />}>
          {t('inbox.footer.backToSecuro', 'Back to Securo')}
        </RailLink>
      </nav>
    </aside>
  )
}

function RailLink({
  to,
  icon,
  children,
}: {
  to: string
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Link
      to={to}
      className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
    >
      {icon}
      <span>{children}</span>
    </Link>
  )
}
