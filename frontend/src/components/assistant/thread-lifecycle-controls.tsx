import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, ArchiveRestore, Bell, Check, Clock, Mail, Moon, Pin, PinOff, Undo2 } from 'lucide-react'
import type { AgentConversation, AgentConversationOrganizeAction } from '@/lib/api'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  customSnoozeTime,
  effectiveSnooze,
  INDEFINITE_SNOOZE,
  isSettled,
  LIFECYCLE,
  snoozePresetDetail,
  snoozePresets,
  snoozePresetTime,
  snoozeWakeLabel,
  threadShelfLabel,
  type CustomSnooze,
  type LifecycleStatus,
  type SnoozeUnit,
} from '@/components/assistant/thread-lifecycle'
import type { OrganizeThread, OrganizeThreadOptions } from '@/components/assistant/use-thread-organization'
import { cn } from '@/lib/utils'

export function ThreadLifecycleItems({
  thread, working, busy, onOrganize, onCustom,
}: {
  thread: AgentConversation
  working: boolean
  busy?: boolean
  onOrganize: OrganizeThread
  onCustom: (id: string) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  const restriction = useId()
  const [presetClock, setPresetClock] = useState(() => new Date())
  const label = (key: string) => t(`${LIFECYCLE}.${key}`)
  const select = (action: AgentConversationOrganizeAction, wake?: string) =>
    wake === undefined ? onOrganize(thread.id, action) : onOrganize(thread.id, action, wake)
  const selectOptions = (action: AgentConversationOrganizeAction, options: OrganizeThreadOptions) =>
    onOrganize(thread.id, action, options)
  const mobileTarget = 'min-h-11 lg:min-h-8'

  if (thread.archived_at) {
    return (
      <DropdownMenuItem className={mobileTarget} disabled={busy} onSelect={() => select('unarchive')}>
        <ArchiveRestore aria-hidden="true" />
        {label('unarchive')}
      </DropdownMenuItem>
    )
  }

  const snoozed = effectiveSnooze(thread, presetClock.getTime())
  const settled = isSettled(thread)
  const autoSettleDisabled = Boolean(thread.auto_settle_disabled_at)
  return (
    <>
      <DropdownMenuSub onOpenChange={(open) => { if (open) setPresetClock(new Date()) }}>
        <DropdownMenuSubTrigger className={mobileTarget} disabled={busy} textValue={label('snooze')}>
          <Moon aria-hidden="true" />
          {label('snooze')}
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent className="max-h-(--radix-dropdown-menu-content-available-height) max-w-[min(20rem,85vw)] overflow-y-auto rounded-xl">
            {snoozePresets(presetClock).map((key) => {
              const detail = snoozePresetDetail(key, presetClock, locale)
              return (
                <DropdownMenuItem
                  key={key}
                  className={cn(mobileTarget, 'justify-between gap-4')}
                  onSelect={() => {
                    const wake = snoozePresetTime(key, new Date())
                    if (wake) select('snooze', wake)
                  }}
                >
                  <span>{label(key)}</span>
                  {detail ? (
                    <span
                      className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground"
                      data-testid={`snooze-detail-${key}`}
                    >
                      {detail}
                    </span>
                  ) : null}
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuItem className={mobileTarget} onSelect={() => select('snooze', INDEFINITE_SNOOZE)}>
              {label('indefinitely')}
            </DropdownMenuItem>
            <DropdownMenuItem className={mobileTarget} onSelect={() => onCustom(thread.id)}>
              {label('custom')}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
      {snoozed ? (
        <DropdownMenuItem className={mobileTarget} disabled={busy} onSelect={() => select('unsnooze')}>
          <Bell aria-hidden="true" />
          {label('unsnooze')}
        </DropdownMenuItem>
      ) : null}
      {thread.pinned_at ? (
        <DropdownMenuItem className={mobileTarget} disabled={busy} onSelect={() => select('unpin')}>
          <PinOff aria-hidden="true" />
          {label('unpin')}
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem className={mobileTarget} disabled={busy} onSelect={() => select('pin')}>
          <Pin aria-hidden="true" />
          {label('pin')}
        </DropdownMenuItem>
      )}
      {settled ? (
        <DropdownMenuItem className={mobileTarget} disabled={busy} onSelect={() => select('unsettle')}>
          <Undo2 aria-hidden="true" />
          {label('unsettle')}
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem
          className={mobileTarget}
          disabled={busy || working}
          aria-describedby={working ? restriction : undefined}
          onSelect={() => select('settle')}
        >
          <Check aria-hidden="true" />
          {label('settle')}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        className={mobileTarget}
        disabled={busy || working}
        aria-describedby={working ? restriction : undefined}
        onSelect={() => select('archive')}
      >
        <Archive aria-hidden="true" />
        {label('archive')}
      </DropdownMenuItem>
      <DropdownMenuItem
        className={mobileTarget}
        disabled={busy}
        onSelect={() => selectOptions('auto_settle', { auto_settle: autoSettleDisabled })}
      >
        <Clock aria-hidden="true" />
        {label(autoSettleDisabled ? 'enableAutoSettle' : 'disableAutoSettle')}
      </DropdownMenuItem>
      <DropdownMenuItem className={mobileTarget} disabled={busy} onSelect={() => select('mark_unread')}>
        <Mail aria-hidden="true" />
        {label('markUnread')}
      </DropdownMenuItem>
      {working ? (
        <DropdownMenuLabel id={restriction} className="max-w-56 text-xs font-normal text-muted-foreground">
          {label('workingRestriction')}
        </DropdownMenuLabel>
      ) : null}
    </>
  )
}

export function ThreadLifecycleCue({
  thread, status, className, locale,
}: {
  thread: AgentConversation
  status: LifecycleStatus
  className?: string
  locale?: string
}) {
  const { t } = useTranslation()
  const Icon = { archived: Archive, needsYou: Bell, snoozed: Moon, settled: Check, working: Clock, pinned: Pin }[status]
  const wake = status === 'snoozed' && thread.snoozed_until
    ? snoozeWakeLabel(thread.snoozed_until, locale, t)
    : null
  return (
    <span
      data-testid={status === 'needsYou' ? 'thread-waiting' : status === 'pinned' ? 'thread-pinned' : undefined}
      className={cn(
        'inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground',
        status === 'needsYou' && 'text-amber-800 dark:text-amber-300',
        className,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {wake ? <>
        <span aria-hidden="true">{wake.short}</span>
        <span className="sr-only">{wake.full}</span>
      </> : threadShelfLabel(status, t)}
    </span>
  )
}

export function ArchivedThreadNotice({ onUnarchive, busy }: { onUnarchive?: () => void; busy?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
      <p>{t(`${LIFECYCLE}.${onUnarchive ? 'archivedNotice' : 'archivedNoticeReadOnly'}`)}</p>
      {onUnarchive ? (
        <Button type="button" variant="outline" size="sm" className="min-h-11 lg:min-h-8" onClick={onUnarchive} disabled={busy}>
          {t(`${LIFECYCLE}.unarchive`)}
        </Button>
      ) : null}
    </div>
  )
}

export function CustomSnoozeDialog({
  onClose, onSnooze, busy = false,
}: {
  onClose: () => void
  onSnooze: (wake: string) => void
  busy?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const errorId = `${id}-error`
  const label = (key: string) => t(`${LIFECYCLE}.${key}`)
  const [mode, setMode] = useState<CustomSnooze['mode']>('duration')
  const [amount, setAmount] = useState('1')
  const [unit, setUnit] = useState<SnoozeUnit>('hours')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{label('customTitle')}</DialogTitle>
          <DialogDescription>{label('customDescription')}</DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-4" onChange={() => setError(null)} onSubmit={(event) => {
          event.preventDefault()
          const input: CustomSnooze = mode === 'duration' ? { mode, amount, unit } : { mode, date, time }
          const result = customSnoozeTime(input, new Date())
          if ('error' in result) setError(result.error)
          else onSnooze(result.wake)
        }}>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-mode`}>{label('mode')}</Label>
            <Select value={mode} onValueChange={(value: CustomSnooze['mode']) => {
              setMode(value)
              setError(null)
            }}>
              <SelectTrigger id={`${id}-mode`} className="min-h-11 sm:min-h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="duration">{label('duration')}</SelectItem>
                <SelectItem value="dateTime">{label('dateTime')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {mode === 'duration' ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-amount`}>{label('amount')}</Label>
                  <Input
                    id={`${id}-amount`}
                    className="min-h-11 sm:min-h-9"
                    inputMode="decimal"
                    required
                    aria-invalid={!!error}
                    aria-describedby={error ? errorId : undefined}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-unit`}>{label('unit')}</Label>
                  <Select value={unit} onValueChange={(value: SnoozeUnit) => {
                    setUnit(value)
                    setError(null)
                  }}>
                    <SelectTrigger id={`${id}-unit`} className="min-h-11 sm:min-h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['minutes', 'hours', 'days'] as const).map((name) => (
                        <SelectItem key={name} value={name}>{label(name)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : (['date', 'time'] as const).map((field) => (
              <div className="min-w-0 space-y-1.5" key={field}>
                <Label htmlFor={`${id}-${field}`}>{label(field)}</Label>
                <Input
                  id={`${id}-${field}`}
                  className="min-h-11 sm:min-h-9"
                  type={field}
                  required
                  aria-invalid={!!error}
                  aria-describedby={error ? errorId : undefined}
                  value={field === 'date' ? date : time}
                  onChange={(event) => (field === 'date' ? setDate : setTime)(event.target.value)}
                />
              </div>
            ))}
          </div>
          {error ? <p id={errorId} role="alert" className="text-sm text-destructive">{label(error)}</p> : null}
          <DialogFooter>
            <Button type="button" className="min-h-11 sm:min-h-9" variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11 sm:min-h-9" disabled={busy}>
              {label('snooze')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
