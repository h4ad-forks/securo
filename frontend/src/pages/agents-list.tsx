import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plug,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/ui/tooltip'
import { AgentFormDialog } from '@/components/agents/agent-form-dialog'
import { AgentTemplatesSection } from '@/components/agents/agent-templates'
import {
  AgentMark,
  ConfirmDialog,
  EmptyLine,
  ManagementPageHeader,
  StatusChip,
  Tag,
} from '@/components/agents/management/primitives'
import { ManagementShell } from '@/components/agents/management/shell'
import { BUILTIN_MCP_SERVER, type AgentTemplate } from '@/lib/agent-templates'
import { agents } from '@/lib/api'
import type { Agent, AgentConversation, LlmConnection } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { useWorkspace } from '@/contexts/workspace-context'

function sameLocalDay(iso: string, now = new Date()): boolean {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  )
}

export default function AgentsListPage() {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const workspace = useWorkspace()
  const { canWrite } = workspace
  const workspaceName = workspace.current?.name
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<Agent | null>(null)
  const [deleting, setDeleting] = useState<Agent | null>(null)
  const [formPreset, setFormPreset] = useState<AgentTemplate | null>(null)
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const { data: info } = useQuery({ queryKey: ['agents-info'], queryFn: () => agents.info() })
  const { data: list, isLoading, isError, refetch } = useQuery({
    queryKey: ['agents'],
    queryFn: () => agents.list(),
  })
  const { data: conversations } = useQuery({
    queryKey: ['agent-conversations-all'],
    queryFn: () => (agents.conversations?.list ? agents.conversations.list(undefined, 100) : Promise.resolve([])),
  })
  const { data: connections } = useQuery({
    queryKey: ['agent-connections'],
    queryFn: () => agents.connections.list(),
  })

  const latestByAgent = useMemo(() => {
    const map = new Map<string, string>()
    for (const conversation of (conversations ?? []) as AgentConversation[]) {
      const previous = map.get(conversation.agent_id)
      if (!previous || conversation.updated_at > previous) map.set(conversation.agent_id, conversation.updated_at)
    }
    return map
  }, [conversations])

  const createFromTemplateMut = useMutation({
    mutationFn: async (tpl: AgentTemplate) => {
      const conn = connections?.find((c) => c.is_default) ?? connections?.[0]
      if (!conn) throw new Error('no connection')
      // The tool scope goes in the create call itself, so the agent and its
      // whitelist are saved together: there is no window where it exists
      // without one (which the backend reads as "every tool allowed").
      return agents.create({
        name: t(tpl.nameKey),
        description: t(tpl.descriptionKey),
        system_prompt: tpl.systemPrompt,
        connection_id: conn.id,
        auto_context: true,
        tools: tpl.tools.map((tool) => ({ server: BUILTIN_MCP_SERVER, tool_name: tool, enabled: true })),
      })
    },
    onMutate: (tpl) => setCreatingId(tpl.id),
    onSettled: () => setCreatingId(null),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agents'] })
      toast.success(t('agents.form.created', 'Agent created'))
    },
    onError: () => toast.error(t('agents.form.saveFailed', 'Save failed')),
  })

  /**
   * One click on a template card. With an AI provider connection available
   * the agent is created right away; without one, the form opens prefilled
   * so the user picks a provider and finishes the setup in one place.
   */
  const handleTemplateCreate = (tpl: AgentTemplate) => {
    const conn = connections?.find((c) => c.is_default) ?? connections?.[0]
    if (conn) {
      createFromTemplateMut.mutate(tpl)
    } else {
      setFormPreset(tpl)
      setCreateOpen(true)
    }
  }

  // Setting an agent as default clears the flag on every other agent
  // server-side; we still need to refresh both queries so the badge
  // and the global-chat picker pick up the change immediately.
  const setDefaultMut = useMutation({
    mutationFn: ({ id, value }: { id: string; value: boolean }) =>
      agents.update(id, { is_default: value }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agents'] })
      qc.invalidateQueries({ queryKey: ['agents-default'] })
    },
    onError: (err) => toast.error(extractApiError(err, t('agents.form.saveFailed', 'Save failed'))),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => agents.remove(id),
    onSuccess: () => {
      setDeleting(null)
      qc.invalidateQueries({ queryKey: ['agents'] })
      qc.invalidateQueries({ queryKey: ['agents-default'] })
      qc.invalidateQueries({ queryKey: ['agent-conversations-all'] })
      toast.success(t('agents.detail.deleted', 'Agent removed'))
    },
    onError: (err) => toast.error(extractApiError(err, t('agents.detail.deleteFailed', 'Could not delete the agent'))),
  })

  const modelLine = (agent: Agent): string => {
    const conn = agent.connection_id ? connections?.find((c: LlmConnection) => c.id === agent.connection_id) : undefined
    if (conn) {
      const model = agent.model || conn.default_model
      return model ? `${conn.name} · ${model}` : conn.name
    }
    if (agent.provider) return agent.model ? `${agent.provider} · ${agent.model}` : agent.provider
    return t('agents.instanceDefault', 'instance default')
  }

  const threadsLabel = (count: number) =>
    count === 1
      ? t('agents.directory.oneThread', '1 thread')
      : t('agents.directory.threadsCount', '{{count}} threads', { count })

  const filesLabel = (count: number) =>
    count === 1
      ? t('agents.directory.oneFile', '1 file')
      : t('agents.directory.filesCount', '{{count}} files', { count })

  const statusFor = (agent: Agent): { tone: 'ok' | 'neutral'; label: string } => {
    const latest = latestByAgent.get(agent.id)
    if (latest) {
      if (sameLocalDay(latest)) return { tone: 'ok', label: t('agents.directory.answeredToday', 'Answered today') }
      const date = new Date(latest)
      if (!Number.isNaN(date.getTime())) {
        let formatted = latest
        try {
          formatted = new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(date)
        } catch {
          formatted = date.toLocaleDateString()
        }
        return { tone: 'ok', label: t('agents.directory.answeredDate', 'Answered {{date}}', { date: formatted }) }
      }
      return { tone: 'ok', label: t('agents.directory.answeredToday', 'Answered today') }
    }
    if ((agent.conversation_count ?? 0) > 0) return { tone: 'ok', label: t('agents.directory.active', 'Active') }
    return { tone: 'neutral', label: t('agents.directory.noThreads', 'No threads yet') }
  }

  const count = list?.length ?? 0

  return (
    <ManagementShell
      active="agents"
      workspaceName={workspaceName}
      contentMaxWidth={980}
      navCounts={{ agents: list ? count : undefined }}
      breadcrumbs={[{ label: t('app.name', 'Securo') }, { label: t('agents.title', 'Agents') }]}
    >
      <ManagementPageHeader
        title={t('agents.directory.title', 'Your agents')}
        description={t(
          'agents.directory.subtitle',
          'Each agent has its own instructions, knowledge, tools and model.',
        )}
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="h-9 gap-1.5 px-3 text-[13px]">
              <Link to="/agents/providers">
                <Plug aria-hidden="true" className="size-3.5" />
                {t('agents.directory.aiProviders', 'AI providers')}
              </Link>
            </Button>
            {canWrite && (
              <Button size="sm" className="h-9 gap-1.5 px-3 text-[13px]" onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden="true" className="size-3.5" />
                {t('agents.newAgent', 'New agent')}
              </Button>
            )}
          </>
        }
      />

      {canWrite && (
        <AgentTemplatesSection
          onCreate={handleTemplateCreate}
          busyId={creatingId}
          disabled={connections === undefined}
        />
      )}

      <section className="mt-7" aria-labelledby="configured-agents-title">
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <h2 id="configured-agents-title" className="text-sm font-semibold tracking-tight">
            {t('agents.directory.listTitle', 'Agents')}
          </h2>
          <span className="inline-grid h-5 min-w-5 place-items-center rounded-full border border-border bg-muted px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">
            {count}
          </span>
          {count > 0 && (
            <p className="ms-auto text-[12.5px] text-muted-foreground">
              {t('agents.directory.defaultNote', 'The default agent opens with ⌘J on any page.')}
            </p>
          )}
        </div>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t('agents.loading', 'Loading…')}</p>
        ) : isError && !list ? (
          <EmptyLine
            action={
              <Button size="sm" variant="outline" className="h-8 px-3 text-xs" onClick={() => refetch()}>
                {t('common.retry', 'Retry')}
              </Button>
            }
          >
            {t('agents.directory.loadFailed', "Couldn't load your agents.")}
          </EmptyLine>
        ) : count === 0 ? (
          <EmptyLine
            action={
              canWrite ? (
                <Button size="sm" variant="outline" className="h-8 gap-1.5 px-3 text-xs" onClick={() => setCreateOpen(true)}>
                  <Plus aria-hidden="true" className="size-3.5" />
                  {t('agents.empty.create', 'Create agent')}
                </Button>
              ) : undefined
            }
          >
            {t(
              'agents.directory.emptyLine',
              'No agents yet. Start from a template above or create one from scratch.',
            )}
          </EmptyLine>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {list!.map((agent) => {
              const status = statusFor(agent)
              return (
                <article
                  key={agent.id}
                  data-testid={`agent-row-${agent.id}`}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors sm:flex-row sm:items-center sm:gap-3.5 sm:px-[18px] hover:bg-muted/40"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <AgentMark
                      name={agent.name}
                      color={agent.color}
                      icon={agent.icon}
                      size="md"
                      className="mt-px"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to={`/agents/${agent.id}`}
                          className="truncate text-[14.5px] font-semibold leading-snug tracking-[-0.015em] text-foreground hover:underline"
                        >
                          {agent.name}
                        </Link>
                        {agent.is_default && (
                          <Tag tone="primary">{t('agents.defaultBadge', 'Default')}</Tag>
                        )}
                      </div>
                      {agent.description && (
                        <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                          {agent.description}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-medium text-muted-foreground">{modelLine(agent)}</span>
                        <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                        <span className="tabular-nums">{threadsLabel(agent.conversation_count ?? 0)}</span>
                        <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                        <span className="tabular-nums">{filesLabel(agent.knowledge_count ?? 0)}</span>
                        <span className="ms-auto">
                          <StatusChip tone={status.tone}>{status.label}</StatusChip>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:justify-end">
                    {canWrite && (
                      <div className="inline-flex items-center gap-1.5 pe-1">
                        <span
                          id={`default-label-${agent.id}`}
                          aria-hidden="true"
                          className="text-xs font-medium text-muted-foreground"
                        >
                          {t('agents.defaultLabel', 'Default')}
                        </span>
                        <Hint
                          label={t(
                            'agents.directory.defaultHint',
                            'Only one agent can be the default. It opens with ⌘J on any page.',
                          )}
                        >
                          <Switch
                            checked={agent.is_default}
                            disabled={setDefaultMut.isPending}
                            aria-label={t('agents.directory.defaultSwitch', 'Default for {{name}}', {
                              name: agent.name,
                            })}
                            onCheckedChange={(value) =>
                              setDefaultMut.mutate({ id: agent.id, value: !!value })
                            }
                          />
                        </Hint>
                      </div>
                    )}
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-9 gap-1.5 bg-accent px-2.5 text-xs text-accent-foreground hover:bg-accent/80 sm:h-8"
                    >
                      <Link
                        to={`/assistant?agent=${encodeURIComponent(agent.id)}`}
                        aria-label={t('agents.directory.openChatAria', 'Open chat with {{name}}', {
                          name: agent.name,
                        })}
                      >
                        <MessageSquare aria-hidden="true" className="size-3.5" />
                        {t('agents.directory.openChat', 'Open chat')}
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline" className="h-9 gap-1.5 px-2.5 text-xs sm:h-8">
                      <Link
                        to={`/agents/${agent.id}`}
                        aria-label={t('agents.directory.settingsAria', 'Settings for {{name}}', {
                          name: agent.name,
                        })}
                      >
                        <Settings aria-hidden="true" className="size-3.5" />
                        {t('agents.directory.settings', 'Settings')}
                      </Link>
                    </Button>
                    {canWrite && (
                      <DropdownMenu>
                        <Hint label={t('agents.directory.moreActionsHint', 'Edit or delete this agent')}>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-11 text-muted-foreground sm:size-8"
                              aria-label={t('agents.directory.moreActions', 'More actions for {{name}}', {
                                name: agent.name,
                              })}
                            >
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                        </Hint>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onSelect={() => setEditing(agent)}>
                            <Pencil className="size-4" />
                            {t('agents.directory.editAgent', 'Edit agent')}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(agent)}>
                            <Trash2 className="size-4" />
                            {t('agents.directory.deleteAgent', 'Delete agent')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <AgentFormDialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open) setFormPreset(null)
        }}
        providers={info?.providers ?? []}
        preset={formPreset}
      />
      <AgentFormDialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        agent={editing}
        providers={info?.providers ?? []}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        title={t('agents.studio.deleteTitle', 'Delete {{name}}?', { name: deleting?.name ?? '' })}
        description={t(
          'agents.detail.deleteConfirm',
          'Delete this agent? Conversations and uploaded knowledge will also be removed.',
        )}
        confirmLabel={t('agents.directory.deleteAgent', 'Delete agent')}
        pending={deleteMut.isPending}
        onConfirm={() => deleting && deleteMut.mutate(deleting.id)}
      />
    </ManagementShell>
  )
}
