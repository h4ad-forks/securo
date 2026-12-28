import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Layers,
  Plus,
  Puzzle,
  RefreshCw,
  Server,
  Settings2,
  Trash2,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Hint } from '@/components/ui/tooltip'
import { ConfirmDialog, StatusChip, Tag } from '@/components/agents/management/primitives'
import { useWorkspace } from '@/contexts/workspace-context'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { usePluginIcons } from '@/hooks/use-plugin-icons'
import { PluginAvatar } from '@/components/plugin-avatar'
import { agents } from '@/lib/api'
import type { McpServer } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { formatRelative } from '@/lib/relative-time'

const MCP_SERVERS_KEY = ['agent-mcp-servers'] as const

const SOURCE_LABELS: Record<McpServer['source'], string> = {
  builtin: 'Built in',
  instance: 'Instance',
  manual: 'Workspace',
  plugin: 'Plugin',
}

function serverStatus(server: McpServer) {
  if (!server.enabled) return { tone: 'neutral' as const, labelKey: 'off', fallback: 'Off' }
  if (!server.ready) return { tone: 'warn' as const, labelKey: 'needsSetup', fallback: 'Needs setup' }
  if (server.last_error) return { tone: 'warn' as const, labelKey: 'unreachable', fallback: 'Unreachable' }
  if (server.tool_count !== null || server.source === 'builtin' || server.source === 'instance') {
    return { tone: 'ok' as const, labelKey: 'ready', fallback: 'Ready' }
  }
  return { tone: 'neutral' as const, labelKey: 'unchecked', fallback: 'Not checked yet' }
}

/**
 * The MCP servers this workspace's agents can use (ADR 0069): Securo's own,
 * any the instance sets, and the workspace's, added by hand or brought by a
 * plugin. Each agent then picks which of their tools it may call.
 */
export function McpServersSection() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  // The servers get what the agents send them: only the owner changes them.
  const { canManage } = useWorkspace()
  // Plugins are optional: with them off, nothing here points at them.
  const { pluginsEnabled } = useFeatureFlags()
  const { data: servers, isLoading, isError, refetch } = useQuery({
    queryKey: MCP_SERVERS_KEY,
    queryFn: () => agents.mcpServers.list(),
  })
  // A plugin's server shows its plugin's icon, as the catalog lists it and
  // Securo serves it; read only when such a server is on screen.
  const pluginIcons = usePluginIcons(pluginsEnabled && (servers ?? []).some((s) => s.source === 'plugin'))
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<McpServer | null>(null)
  const [removing, setRemoving] = useState<McpServer | null>(null)
  const [found, setFound] = useState<Record<string, { name: string; description: string }[]>>({})

  // Linked from an agent's Tools tab: scroll here once the list is in.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === '#mcp-servers' && servers) document.getElementById('mcp-servers')?.scrollIntoView({ block: 'start' })
  }, [hash, servers])

  const refresh = () => qc.invalidateQueries({ queryKey: MCP_SERVERS_KEY })
  const failed = (fallback: string) => (err: unknown) => toast.error(extractApiError(err, fallback))

  const toggle = useMutation({
    mutationFn: (s: McpServer) => agents.mcpServers.update(s.id!, { enabled: !s.enabled }),
    onSuccess: refresh,
    onError: failed(t('agents.mcpServers.saveFailed', "Couldn't save the server")),
  })
  const check = useMutation({
    mutationFn: (s: McpServer) => agents.mcpServers.check(s.id!),
    onSuccess: (result) => {
      setFound((f) => ({ ...f, [result.server.name]: result.tools }))
      refresh()
    },
    onError: failed(t('agents.mcpServers.checkFailed', "Couldn't check the server")),
  })
  const remove = useMutation({
    mutationFn: (s: McpServer) => agents.mcpServers.remove(s.id!),
    onSuccess: () => {
      setRemoving(null)
      refresh()
      toast.success(t('agents.mcpServers.removed', 'Server removed'))
    },
    onError: failed(t('agents.mcpServers.saveFailed', "Couldn't save the server")),
  })

  return (
    <section id="mcp-servers" className="scroll-mt-20" data-testid="mcp-servers">
      <div className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {t('agents.mcpServers.title', 'MCP servers')}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            'agents.providers.mcp.subtitle',
            "Tools beyond Securo's own, built in or added to this workspace.",
          )}
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {isLoading ? (
          <p className="p-4 text-sm text-muted-foreground">{t('agents.loading', 'Loading…')}</p>
        ) : isError && !servers ? (
          <div className="flex flex-wrap items-center gap-3 p-4 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1">
              {t('agents.providers.mcp.loadFailed', "Couldn't load the MCP servers.")}
            </span>
            <Button type="button" size="sm" variant="outline" className="h-11 px-2.5 text-xs sm:h-8" onClick={() => refetch()}>
              {t('common.retry', 'Retry')}
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {(servers ?? []).map((s) => {
              const status = serverStatus(s)
              const checking = check.isPending && check.variables?.id === s.id
              const toggling = toggle.isPending && toggle.variables?.id === s.id
              const displayName = s.source === 'builtin'
                ? t('agents.providers.mcp.builtinName', 'Built-in Securo MCP')
                : s.label
              const description = s.source === 'builtin'
                ? t('agents.mcpServers.builtinHint', 'Your accounts, transactions, budgets and the rest of this workspace.')
                : s.description
              const checkedWhen = s.checked_at ? formatRelative(s.checked_at) : ''
              return (
                <li key={s.name} className="px-4 py-3" data-testid={`mcp-server-${s.name}`}>
                  <div className="flex flex-wrap items-start gap-3">
                    {s.source === 'plugin' && s.plugin_id ? (
                      <PluginAvatar
                        seed={s.plugin_id}
                        label={s.label}
                        src={pluginIcons.get(s.plugin_id)}
                        className="size-8 shrink-0 text-xs"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="grid size-8 shrink-0 place-items-center rounded-[9px] border border-border bg-muted/50 text-muted-foreground"
                      >
                        {s.source === 'builtin' ? <Layers className="size-4" /> : <Server className="size-4" />}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          id={`mcp-server-label-${s.name}`}
                          className="text-sm font-semibold tracking-tight text-foreground"
                        >
                          {displayName}
                        </span>
                        <Tag tone="neutral">
                          {t(`agents.providers.mcp.source.${s.source}`, SOURCE_LABELS[s.source])}
                        </Tag>
                        <StatusChip tone={status.tone}>
                          {t(`agents.providers.mcp.status.${status.labelKey}`, status.fallback)}
                        </StatusChip>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        {description && <span className="min-w-0">{description}</span>}
                        {description && s.source !== 'builtin' && s.address && (
                          <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                        )}
                        {s.source !== 'builtin' && s.address && (
                          <span dir="ltr" className="min-w-0 max-w-full truncate font-mono text-[11.5px]">
                            {s.address}
                          </span>
                        )}
                        {s.tool_count !== null && (
                          <>
                            {(description || s.address) && (
                              <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                            )}
                            <span className="tabular-nums">
                              {t('agents.providers.mcp.tools', '{{count}} tools', { count: s.tool_count })}
                            </span>
                          </>
                        )}
                        {checkedWhen && (
                          <>
                            {(description || s.address || s.tool_count !== null) && (
                              <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                            )}
                            <span>
                              {t('agents.providers.mcp.lastChecked', 'Last checked {{when}}', { when: checkedWhen })}
                            </span>
                          </>
                        )}
                      </div>
                      {s.last_error && (
                        <p className="mt-1 flex items-start gap-1.5 text-xs leading-snug text-amber-700 dark:text-amber-300">
                          <AlertTriangle aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                          <span className="min-w-0 break-words">{s.last_error}</span>
                        </p>
                      )}
                      {found[s.name] && <ToolList tools={found[s.name]} />}
                    </div>
                    {canManage && s.id && (
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-11 gap-1.5 px-2.5 text-xs sm:h-8"
                          disabled={checking}
                          onClick={() => check.mutate(s)}
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={checking ? 'size-3.5 animate-spin motion-reduce:animate-none' : 'size-3.5'}
                          />
                          {t('agents.mcpServers.check', 'Check')}
                        </Button>
                        {/* A plugin server with nothing to fill in has nothing to edit. */}
                        {(s.source === 'manual' || s.fields.length > 0) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-11 gap-1.5 px-2.5 text-xs sm:h-8"
                            onClick={() => setEditing(s)}
                          >
                            <Settings2 aria-hidden="true" className="size-3.5" />
                            {s.source === 'plugin' && !s.ready
                              ? t('agents.mcpServers.setUp', 'Set up')
                              : t('agents.mcpServers.edit', 'Edit')}
                          </Button>
                        )}
                        {s.source === 'manual' && (
                          <Hint label={t('agents.mcpServers.remove', 'Remove')}>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-11 text-muted-foreground hover:text-destructive sm:size-8"
                              aria-label={t('agents.mcpServers.remove', 'Remove')}
                              onClick={() => setRemoving(s)}
                            >
                              <Trash2 aria-hidden="true" className="size-4" />
                            </Button>
                          </Hint>
                        )}
                        <Switch
                          checked={s.enabled}
                          disabled={toggling}
                          onCheckedChange={() => toggle.mutate(s)}
                          // The Switch passes aria-labelledby through (not aria-label): named by the server's label.
                          aria-labelledby={`mcp-server-label-${s.name}`}
                        />
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {canManage && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/20 px-4 py-2.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-11 gap-1.5 px-3 text-xs sm:h-8"
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" className="size-3.5" />
              {t('agents.providers.mcp.add', 'Add MCP server')}
            </Button>
            {pluginsEnabled && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-11 gap-1.5 px-2.5 text-xs sm:h-8"
                onClick={() => navigate('/plugins')}
              >
                <Puzzle aria-hidden="true" className="size-3.5" />
                {t('agents.mcpServers.browsePlugins', 'Browse plugins')}
              </Button>
            )}
          </div>
        )}
      </div>

      <ManualServerDialog open={adding} onOpenChange={setAdding} onSaved={refresh} />
      {editing?.source === 'manual' && (
        <ManualServerDialog open server={editing} onOpenChange={(o) => !o && setEditing(null)} onSaved={refresh} />
      )}
      {editing?.source === 'plugin' && (
        <PluginServerDialog server={editing} onClose={() => setEditing(null)} onSaved={refresh} />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('agents.mcpServers.removeTitle', 'Remove {{name}}?', { name: removing?.label ?? '' })}
        description={t('agents.mcpServers.removeHint', 'The agents stop using its tools. You can add it again later.')}
        confirmLabel={t('agents.mcpServers.remove', 'Remove')}
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </section>
  )
}

function ToolList({ tools }: { tools: { name: string; description: string }[] }) {
  const { t } = useTranslation()
  if (tools.length === 0) {
    return <p className="mt-2 text-xs text-muted-foreground">{t('agents.mcpServers.noTools', 'It answered, with no tools.')}</p>
  }
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" data-testid="mcp-server-tools">
      {tools.map((tool) => (
        <Hint key={tool.name} label={tool.description}>
          <li
            tabIndex={0}
            className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Wrench aria-hidden="true" className="size-3" /> {tool.name}
          </li>
        </Hint>
      ))}
    </ul>
  )
}

function ManualServerDialog({
  open,
  server,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  server?: McpServer
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [label, setLabel] = useState(server?.label ?? '')
  const [url, setUrl] = useState('')
  const [headerName, setHeaderName] = useState(server?.header_name ?? '')
  const [headerValue, setHeaderValue] = useState('')
  const editing = !!server
  const save = useMutation({
    mutationFn: async () => {
      if (!server) {
        return agents.mcpServers.create({
          label: label.trim(),
          url: url.trim(),
          header_name: headerName.trim() || undefined,
          header_value: headerValue || undefined,
        })
      }
      return agents.mcpServers.update(server.id!, {
        label: label.trim(),
        ...(url.trim() ? { url: url.trim() } : {}),
        ...(headerName.trim()
          ? { header_name: headerName.trim(), header_value: headerValue }
          : server.header_name
            ? { clear_header: true }
            : {}),
      })
    },
    onSuccess: () => {
      onSaved()
      onOpenChange(false)
      toast.success(t('agents.mcpServers.saved', 'Saved'))
      if (!editing) {
        setLabel('')
        setUrl('')
        setHeaderName('')
        setHeaderValue('')
      }
    },
    onError: (err) => toast.error(extractApiError(err, t('agents.mcpServers.saveFailed', "Couldn't save the server"))),
  })
  const canSave = label.trim() && (editing || url.trim()) && !save.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t('agents.mcpServers.editTitle', 'Edit MCP server')
              : t('agents.mcpServers.addTitle', 'Add an MCP server')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'agents.mcpServers.addHint',
              'An MCP server reachable over HTTP. It gets what the agents send it, and only the header you set here.',
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) save.mutate()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="mcp-label">{t('agents.mcpServers.fields.label', 'Name')}</Label>
            <Input id="mcp-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mcp-url">{t('agents.mcpServers.fields.url', 'Address')}</Label>
            <Input
              id="mcp-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={editing ? server?.address : 'https://example.com/mcp'}
              dir="ltr"
            />
            {editing && (
              <p className="text-[11px] text-muted-foreground">
                {t('agents.mcpServers.keepUrl', 'Leave blank to keep the current address.')}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="mcp-header">{t('agents.mcpServers.fields.header', 'Header')}</Label>
              <Input
                id="mcp-header"
                value={headerName}
                onChange={(e) => setHeaderName(e.target.value)}
                placeholder={t('agents.mcpServers.fields.headerPlaceholder', 'Authorization')}
                dir="ltr"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-header-value">{t('agents.mcpServers.fields.headerValue', 'Header value')}</Label>
              <Input
                id="mcp-header-value"
                type="password"
                autoComplete="off"
                value={headerValue}
                onChange={(e) => setHeaderValue(e.target.value)}
                placeholder={server?.has_secret ? t('agents.mcpServers.kept', 'Filled in, kept as is') : t('agents.mcpServers.fields.headerValuePlaceholder', 'Bearer …')}
                disabled={!headerName.trim()}
                dir="ltr"
              />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t(
              'agents.mcpServers.headerHint',
              'For a key the server asks for, such as Authorization: Bearer <key>. Kept encrypted, never shown again.',
            )}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {t('agents.mcpServers.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PluginServerDialog({ server, onClose, onSaved }: { server: McpServer; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(server.fields.map((f) => [f.key, f.secret ? '' : (f.value ?? '')])),
  )
  const save = useMutation({
    mutationFn: () => agents.mcpServers.update(server.id!, { values }),
    onSuccess: () => {
      onSaved()
      onClose()
      toast.success(t('agents.mcpServers.saved', 'Saved'))
    },
    onError: (err) => toast.error(extractApiError(err, t('agents.mcpServers.saveFailed', "Couldn't save the server"))),
  })
  const missing = server.fields.some((f) => f.required && !f.filled && !values[f.key]?.trim())

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('agents.mcpServers.setUpTitle', 'Set up {{name}}', { name: server.label })}</DialogTitle>
          <DialogDescription>
            {t(
              'agents.mcpServers.setUpHint',
              'What you fill in is kept encrypted and sent only to {{host}}.',
              { host: server.address },
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!missing) save.mutate()
          }}
        >
          {server.fields.map((f) => (
            <div key={f.key} className="space-y-1.5">
              <Label htmlFor={`mcp-field-${f.key}`}>
                {f.label}
                {!f.required && (
                  <span className="ms-1 text-muted-foreground">({t('agents.mcpServers.optional', 'optional')})</span>
                )}
              </Label>
              <Input
                id={`mcp-field-${f.key}`}
                type={f.secret ? 'password' : 'text'}
                autoComplete="off"
                value={values[f.key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                placeholder={f.secret && f.filled ? t('agents.mcpServers.kept', 'Filled in, kept as is') : undefined}
                dir="ltr"
              />
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={missing || save.isPending}>
              {t('agents.mcpServers.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
