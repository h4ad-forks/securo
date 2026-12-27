import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertCircle, AlertTriangle, Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { agents } from '@/lib/api'
import type { AgentToolHandle } from '@/lib/api'
import { useWorkspace } from '@/contexts/workspace-context'
import { EmptyLine, Tag } from '@/components/agents/management/primitives'

function bareToolName(id: string): string {
  return id.includes('__') ? id.slice(id.lastIndexOf('__') + 2) : id
}

/** list_budgets -> "List budgets" */
function toolTitle(id: string): string {
  const words = bareToolName(id).replace(/[_-]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : id
}

function serverTitle(server: string, builtinLabel: string): string {
  if (server === 'securo') return builtinLabel
  const words = server.replace(/[_-]+/g, ' ').trim()
  return words ? words.split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : server
}

export function ToolsSection({ agentId }: { agentId: string }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const { canWrite } = useWorkspace()
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['agent-tools', agentId],
    queryFn: () => agents.tools(agentId),
  })

  const [draft, setDraft] = useState<AgentToolHandle[]>([])
  const [filter, setFilter] = useState('')
  useEffect(() => {
    setDraft(data?.tools ?? [])
  }, [data?.tools])

  const save = useMutation({
    mutationFn: () => agents.setTools(agentId, draft.map((tool) => ({ server: tool.server, tool_name: tool.name, enabled: tool.enabled }))),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent-tools', agentId] })
      toast.success(t('agents.tools.saved', 'Tools updated'))
    },
    onError: () => toast.error(t('agents.tools.saveFailed', 'Failed to save tool selection')),
  })

  const originalEnabled = useMemo(() => {
    const map = new Map<string, boolean>()
    for (const tool of data?.tools ?? []) map.set(`${tool.server}.${tool.name}`, tool.enabled)
    return map
  }, [data?.tools])

  const enabledCount = draft.filter((tool) => tool.enabled).length
  const dirty = draft.some((tool) => (originalEnabled.get(`${tool.server}.${tool.name}`) ?? true) !== tool.enabled)

  const filtered = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!query) return draft
    return draft.filter((tool) => {
      const haystack = [tool.name, bareToolName(tool.name), toolTitle(tool.name), tool.description ?? '', tool.server]
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
  }, [draft, filter])

  const grouped = useMemo(() => {
    return filtered.reduce<Record<string, AgentToolHandle[]>>((acc, tool) => {
      ;(acc[tool.server] ||= []).push(tool)
      return acc
    }, {})
  }, [filtered])

  if (isLoading) return <div className="text-sm text-muted-foreground">{t('agents.tools.loading', 'Loading tools…')}</div>
  if (isError && !data) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
        <AlertCircle className="size-4 shrink-0" />
        <span className="flex-1">{t('agents.tools.loadFailed', "Couldn't load the tools.")}</span>
        <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => refetch()}>
          {t('common.retry', 'Retry')}
        </Button>
      </div>
    )
  }

  const builtinLabel = t('agents.tools.builtinServer', 'Built-in Securo MCP')

  return (
    <div className="space-y-4">
      {draft.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="whitespace-nowrap text-[12.5px] text-muted-foreground" data-testid="tools-enabled-count">
            {t('agents.tools.enabledCount', {
              defaultValue: '{{enabled}} of {{total}} enabled',
              enabled: enabledCount,
              total: draft.length,
            })}
          </span>
          <div className="relative ms-auto w-full max-w-[220px] sm:w-[180px]">
            <LabelSearch />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t('agents.tools.filter', 'Filter tools')}
              aria-label={t('agents.tools.filter', 'Filter tools')}
              className="h-8 ps-8 text-xs"
            />
          </div>
          {canWrite && (
            <>
              {enabledCount < draft.length && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs text-muted-foreground"
                  onClick={() => setDraft((d) => d.map((x) => ({ ...x, enabled: true })))}
                >
                  {t('agents.tools.enableAll', 'Enable all')}
                </Button>
              )}
              {enabledCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs text-muted-foreground"
                  onClick={() => setDraft((d) => d.map((x) => ({ ...x, enabled: false })))}
                >
                  {t('agents.tools.disableAll', 'Disable all')}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {(data?.unreachable?.length ?? 0) > 0 && (
        <div
          className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
          data-testid="tools-unreachable"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {t('agents.tools.unreachable', 'These servers didn\'t answer, so their tools are missing below: {{servers}}', {
              servers: data?.unreachable?.join(', ') ?? '',
            })}
          </span>
        </div>
      )}

      {draft.length === 0 ? (
        <EmptyLine
          action={
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 px-3 text-xs">
              <Link to="/agents/providers#mcp-servers">{t('agents.mcpServers.manage', 'Manage MCP servers')}</Link>
            </Button>
          }
        >
          {t(
            'agents.tools.emptyQuiet',
            'No tools discovered. Connect an MCP server to let this agent use more of Securo.',
          )}
        </EmptyLine>
      ) : Object.keys(grouped).length === 0 ? (
        <EmptyLine>{t('agents.tools.noMatches', 'No tools match this filter.')}</EmptyLine>
      ) : (
        <div className="space-y-5">
          {Object.entries(grouped).map(([server, items]) => (
            <section key={server} aria-label={serverTitle(server, builtinLabel)}>
              <div className="mb-1.5 flex items-center gap-2 px-0.5">
                <h3 className="text-[13px] font-semibold tracking-tight">{serverTitle(server, builtinLabel)}</h3>
                <span className="ms-auto text-[11.5px] text-muted-foreground">
                  {t('agents.tools.groupCount', {
                    defaultValue: '{{count}} tools',
                    count: items.length,
                  })}
                </span>
              </div>
              <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {items.map((tool) => {
                  const title = toolTitle(tool.name)
                  const inputId = `tool-switch-${tool.server}-${tool.name}`
                  return (
                    <div key={`${tool.server}.${tool.name}`} className="flex items-center gap-3 px-4 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span id={`${inputId}-label`} className="text-[13px] font-medium leading-snug">
                            {title}
                          </span>
                          {tool.is_proposal && (
                            <Tag tone="warn">{t('agents.tools.proposeTag', 'Proposal')}</Tag>
                          )}
                          <code className="font-mono text-[11px] tracking-tight text-muted-foreground">
                            {tool.name}
                          </code>
                        </div>
                        {tool.description && (
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                            {tool.description}
                          </p>
                        )}
                      </div>
                      <Switch
                        checked={tool.enabled}
                        disabled={!canWrite}
                        aria-labelledby={`${inputId}-label`}
                        onCheckedChange={(v) => {
                          setDraft((d) =>
                            d.map((x) =>
                              x.server === tool.server && x.name === tool.name ? { ...x, enabled: !!v } : x,
                            ),
                          )
                        }}
                      />
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
        <p className="max-w-[430px] text-[11.5px] leading-relaxed text-muted-foreground">
          {t(
            'agents.tools.footNote',
            'Tools come from your MCP servers. Proposal tools only draft a change until you approve it.',
          )}{' '}
          {draft.length > 0 && (
            <Link
              to="/agents/providers#mcp-servers"
              className="font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('agents.mcpServers.manage', 'Manage MCP servers')}
            </Link>
          )}
        </p>
        {canWrite && draft.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-3 text-xs"
              disabled={!dirty || save.isPending}
              onClick={() => setDraft(data?.tools ?? [])}
            >
              {t('agents.tools.reset', 'Reset')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 px-3 text-xs"
              disabled={!dirty || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending && <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
              {save.isPending ? t('agents.tools.saving', 'Saving…') : t('agents.tools.save', 'Save changes')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

function LabelSearch() {
  return <Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
}
