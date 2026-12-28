import { AlertTriangle, Check, Loader2, MessageSquare, Mic, MoreHorizontal, Pencil, ScanText, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/ui/tooltip'
import { StatusChip, Tag } from '@/components/agents/management/primitives'
import { providerCapabilities, type ProviderCapability } from '@/lib/provider-capabilities'
import type { LlmConnection } from '@/lib/api'
import { formatRelative } from '@/lib/relative-time'
import { providerKindLabel } from './provider-kind'

export type ProviderUsage =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; names: string[] }

export interface ProviderRowProps {
  connection: LlmConnection
  usage: ProviderUsage
  modelsInUse: Record<ProviderCapability, string[]>
  capabilitiesInUse: Record<ProviderCapability, boolean>
  canWrite: boolean
  canManage: boolean
  testing: boolean
  onTest: () => void
  onEdit: () => void
  onDelete: () => void
  onSetDefault: () => void
  readingDocuments: boolean
  readingPending: boolean
  onToggleReading: () => void
}

const KIND_MARKS: Record<string, { text: string; className: string }> = {
  openai: { text: 'O', className: 'bg-emerald-700' },
  anthropic: { text: 'A', className: 'bg-orange-700' },
  ollama: { text: 'Ol', className: 'bg-slate-600' },
  openai_compatible: { text: 'AI', className: 'bg-indigo-700' },
}

function ProviderMark({ kind }: { kind: string }) {
  const mark = KIND_MARKS[kind] ?? { text: 'AI', className: 'bg-slate-600' }
  return (
    <span
      aria-hidden="true"
      className={`mt-px grid size-8 shrink-0 place-items-center rounded-[9px] text-xs font-semibold tracking-tight text-white ${mark.className}`}
    >
      {mark.text}
    </span>
  )
}

const CAPABILITY_ICONS: Record<ProviderCapability, typeof MessageSquare> = {
  chat: MessageSquare,
  documents: ScanText,
  voice: Mic,
}

/**
 * What a provider can do, from its kind, and which of those this workspace
 * uses it for. One key serves every capability; each feature picks its model.
 */
function ProviderCapabilities({
  capabilities,
  inUse,
  models,
  agentCount,
}: {
  capabilities: ProviderCapability[]
  inUse: Record<ProviderCapability, boolean>
  models: Record<ProviderCapability, string[]>
  agentCount: number
}) {
  const { t } = useTranslation()
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="provider-capabilities">
      {capabilities.map((cap) => {
        const Icon = CAPABILITY_ICONS[cap]
        const active = inUse[cap]
        const used = models[cap]
        const hint = [
          cap === 'chat' && agentCount > 0
            ? t('agents.connections.capabilities.agentsUsing', 'Agents using this provider: {{count}}', {
                count: agentCount,
              })
            : null,
          active ? t('agents.providers.capabilityInUse', 'In use in this workspace') : null,
          used.length > 0 ? used.join(', ') : null,
        ]
          .filter(Boolean)
          .join(' · ')
        const chip = (
          <span
            className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] ${
              active
                ? 'border-primary/30 bg-accent text-accent-foreground'
                : 'border-border text-muted-foreground'
            }`}
          >
            <Icon aria-hidden="true" className="size-3 shrink-0" />
            {t(`agents.connections.capabilities.${cap}`, cap)}
            {active && <Check aria-hidden="true" className="size-3 shrink-0" />}
            {used.length > 0 && (
              // Which model this feature runs here, so it is clear each one
              // picks its own: a chat model, a reading model, a transcription model.
              <span className="max-w-[14rem] min-w-0 truncate font-mono text-[10px] opacity-80">
                {used.join(', ')}
              </span>
            )}
          </span>
        )
        return hint ? (
          <Hint key={cap} label={hint}>
            {chip}
          </Hint>
        ) : (
          <span key={cap}>{chip}</span>
        )
      })}
    </div>
  )
}

/**
 * One saved model connection: the facts an edit affects, the last persisted
 * test result, and the actions the person can take on it.
 */
export function ProviderRow({
  connection: c,
  usage,
  modelsInUse,
  capabilitiesInUse,
  canWrite,
  canManage,
  testing,
  onTest,
  onEdit,
  onDelete,
  onSetDefault,
  readingDocuments,
  readingPending,
  onToggleReading,
}: ProviderRowProps) {
  const { t } = useTranslation()
  const kindLabel = providerKindLabel(c.kind, t)
  const capabilities = providerCapabilities(c.kind)

  const status =
    c.last_test_ok === true
      ? { tone: 'ok' as const, label: t('agents.providers.status.connected', 'Connected') }
      : c.last_test_ok === false
        ? { tone: 'danger' as const, label: t('agents.providers.status.unreachable', 'Unreachable') }
        : { tone: 'neutral' as const, label: t('agents.providers.status.notTested', 'Not tested') }

  const testedWhen = c.last_tested_at ? formatRelative(c.last_tested_at) : ''
  const lastChecked = testedWhen
    ? t('agents.providers.lastChecked', 'Last checked {{when}}', { when: testedWhen })
    : ''
  const testDetail = c.last_test_detail?.trim() ?? ''

  const statusChip = (
    <span data-testid={`provider-status-${c.id}`}>
      <StatusChip tone={status.tone}>{status.label}</StatusChip>
    </span>
  )

  const modelText = c.default_model || t('agents.providers.noDefaultModel', 'No default model')
  const readingLabel = readingDocuments
    ? t('documentAi.agents.stop', 'Stop reading documents')
    : t('documentAi.agents.use', 'Use for document reading')

  const usageLine =
    usage.state === 'loading' ? (
      <p className="mt-1 text-xs text-muted-foreground">{t('agents.providers.usageLoading', 'Loading usage…')}</p>
    ) : usage.state === 'error' ? (
      <p className="mt-1 text-xs text-muted-foreground">
        {t('agents.providers.usageUnavailable', 'Could not load which agents use this provider.')}
      </p>
    ) : usage.names.length > 0 ? (
      <p className="mt-1 text-xs text-muted-foreground">
        {t('agents.providers.usedBy', 'Used by {{names}}', { names: usage.names.join(', ') })}
      </p>
    ) : (
      <p className="mt-1 text-xs text-muted-foreground">
        {t('agents.providers.notUsed', 'Not used by any agent yet')}
      </p>
    )

  return (
    <div
      data-testid={`provider-row-${c.id}`}
      className="grid grid-cols-[32px_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 transition-colors sm:grid-cols-[32px_minmax(0,1fr)_auto]"
    >
      <ProviderMark kind={c.kind} />
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">{c.name}</h3>
          <Tag tone="neutral">{kindLabel}</Tag>
          {c.is_default && <Tag tone="primary">{t('agents.providers.defaultTag', 'Default')}</Tag>}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <span>
            {t('agents.connections.defaultModel', 'Default model')}{' '}
            <span className="font-medium text-foreground/90">{modelText}</span>
          </span>
          {c.base_url && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <span dir="ltr" className="max-w-full truncate font-mono text-[11.5px]">
                {c.base_url}
              </span>
            </>
          )}
        </div>
        {usageLine}
        <ProviderCapabilities
          capabilities={capabilities}
          inUse={capabilitiesInUse}
          models={modelsInUse}
          agentCount={usage.state === 'ready' ? usage.names.length : 0}
        />
        {c.last_test_ok === false && (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-snug text-amber-700 dark:text-amber-300">
            <AlertTriangle aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0 break-words">
              {testDetail || t('agents.providers.testFailedGeneric', 'The provider did not answer.')}
              {lastChecked && ` · ${lastChecked}`}
            </span>
          </p>
        )}
        {c.last_test_ok !== false && (testDetail || lastChecked) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted-foreground">
            {testDetail && <span>{testDetail}</span>}
            {testDetail && lastChecked && <span aria-hidden="true">·</span>}
            {lastChecked && <span>{lastChecked}</span>}
          </p>
        )}
      </div>

      <div className="col-span-2 ms-auto flex flex-wrap items-center justify-end gap-1 sm:col-span-1 sm:ms-0">
        {statusChip}
        {canWrite && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-11 gap-1.5 px-3 text-xs sm:h-8"
            disabled={testing}
            aria-busy={testing || undefined}
            aria-label={`${t('agents.connections.test', 'Test')}: ${c.name}`}
            onClick={onTest}
          >
            {testing && <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />}
            {testing ? t('agents.providers.testing', 'Testing…') : t('agents.connections.test', 'Test')}
          </Button>
        )}
        {canManage && (
          <Hint label={readingLabel}>
            <Button
              type="button"
              size="icon"
              variant={readingDocuments ? 'secondary' : 'ghost'}
              className="size-11 text-muted-foreground sm:size-8"
              aria-label={readingLabel}
              aria-pressed={readingDocuments}
              disabled={readingPending}
              onClick={onToggleReading}
            >
              <ScanText aria-hidden="true" className="size-4" />
            </Button>
          </Hint>
        )}
        {canWrite && (
          <>
            <Hint label={t('agents.providers.editProvider', 'Edit {{name}} provider', { name: c.name })}>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-11 text-muted-foreground sm:size-8"
                aria-label={t('agents.providers.editProvider', 'Edit {{name}} provider', { name: c.name })}
                onClick={onEdit}
              >
                <Pencil aria-hidden="true" className="size-4" />
              </Button>
            </Hint>
            <DropdownMenu>
              <Hint label={t('agents.providers.moreActions', 'More actions for {{name}}', { name: c.name })}>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-11 text-muted-foreground sm:size-8"
                    aria-label={t('agents.providers.moreActions', 'More actions for {{name}}', { name: c.name })}
                  >
                    <MoreHorizontal aria-hidden="true" className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
              </Hint>
              <DropdownMenuContent align="end" className="w-44">
                {!c.is_default && (
                  <DropdownMenuItem onSelect={onSetDefault}>
                    <Check aria-hidden="true" className="size-4" />
                    {t('agents.providers.setDefault', 'Set as default')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 aria-hidden="true" className="size-4" />
                  {t('agents.providers.deleteProvider', 'Delete provider')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>
    </div>
  )
}
