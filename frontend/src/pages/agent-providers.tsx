import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Plus, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, ManagementPageHeader } from '@/components/agents/management/primitives'
import { ManagementShell } from '@/components/agents/management/shell'
import { ConnectionFormDialog } from '@/components/agents/connection-form-dialog'
import { McpExternalPanel } from '@/components/agents/mcp-external-panel'
import { McpServersSection } from '@/components/agents/mcp-servers-section'
import { AtAGlanceCard } from '@/components/agents/providers/at-a-glance-card'
import { ProviderRow, type ProviderUsage } from '@/components/agents/providers/provider-row'
import { VoiceInputSection } from '@/components/agents/providers/voice-input-section'
import { useWorkspace } from '@/contexts/workspace-context'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { agents, documentAi } from '@/lib/api'
import type { Agent, LlmConnection } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'

const MCP_SERVERS_KEY = ['agent-mcp-servers'] as const

export default function AgentProvidersPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const workspace = useWorkspace()
  const { canWrite, canManage } = workspace
  const workspaceName = workspace.current?.name
  const { voiceInputEnabled } = useFeatureFlags()

  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<LlmConnection | null>(null)
  const [deleting, setDeleting] = useState<LlmConnection | null>(null)

  const {
    data: list,
    isLoading,
    isError,
    refetch,
  } = useQuery({ queryKey: ['agent-connections'], queryFn: () => agents.connections.list() })
  const {
    data: agentList,
    isError: agentsError,
  } = useQuery({ queryKey: ['agents'], queryFn: () => agents.list() })

  // The document reading setting uses one of these connections per workspace;
  // an owner picks it here or in the workspace settings (the same setting).
  const { data: documentSettings } = useQuery({
    queryKey: ['document-ai', 'settings'],
    queryFn: () => documentAi.getSettings(),
    enabled: canManage,
  })
  const readingConnectionId = documentSettings?.connection_id ?? null
  const readingMut = useMutation({
    mutationFn: (connection: LlmConnection | null) =>
      documentAi.updateSettings({
        connection_id: connection?.id ?? null,
        // A model picked for another connection may not exist on this one.
        model: null,
        vision: documentSettings?.vision ?? 'auto',
      }),
    onSuccess: (_data, connection) => {
      qc.invalidateQueries({ queryKey: ['document-ai'] })
      toast.success(
        connection
          ? t('documentAi.agents.turnedOn', "{{name}} now reads this workspace's documents", {
              name: connection.name,
            })
          : t('documentAi.agents.turnedOff', 'Document reading turned off'),
      )
    },
    onError: () => toast.error(t('documentAi.settings.saveError', 'The settings could not be saved')),
  })

  // Voice input works the same way: one provider per workspace, picked here
  // or in the workspace settings (ADR 0066).
  const {
    data: voiceStatus,
    isLoading: voiceStatusLoading,
    isError: voiceStatusError,
  } = useQuery({
    queryKey: ['voice-input', 'status'],
    queryFn: () => agents.voiceInput.status(),
    enabled: voiceInputEnabled,
  })
  const {
    data: voiceSettings,
    isLoading: voiceSettingsLoading,
    isError: voiceSettingsError,
  } = useQuery({
    queryKey: ['voice-input', 'settings'],
    queryFn: () => agents.voiceInput.getSettings(),
    enabled: voiceInputEnabled && canManage,
  })
  const voiceSettingsOwned = canManage && voiceSettings !== undefined
  const voiceOn =
    voiceInputEnabled &&
    (voiceSettingsOwned ? Boolean(voiceSettings?.connection_id) : Boolean(voiceStatus?.enabled))
  const voiceLoading =
    voiceInputEnabled &&
    ((voiceStatusLoading && !voiceStatus) || (canManage && voiceSettingsLoading && !voiceSettings))
  const voiceUnavailable =
    voiceInputEnabled &&
    ((voiceStatusError && !voiceStatus) || (canManage && voiceSettingsError && !voiceSettings))

  // The MCP section owns the same query; sharing its key keeps the glance
  // counts in step with the list and with checks.
  const { data: mcpServers, isSuccess: mcpLoaded } = useQuery({
    queryKey: MCP_SERVERS_KEY,
    queryFn: () => agents.mcpServers.list(),
  })

  const testMut = useMutation({
    mutationFn: (id: string) => agents.connections.test(id),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['agent-connections'] })
      if (result.ok) {
        toast.success(t('agents.providers.testOk', 'The provider answered.'))
      } else {
        toast.error(
          result.detail || t('agents.providers.testFailedGeneric', 'The provider did not answer.'),
        )
      }
    },
    onError: (err: unknown) => {
      qc.invalidateQueries({ queryKey: ['agent-connections'] })
      toast.error(extractApiError(err, t('agents.providers.testFailed', 'Could not test the provider')))
    },
  })

  const removeMut = useMutation({
    mutationFn: (id: string) => agents.connections.remove(id),
    onSuccess: () => {
      setDeleting(null)
      qc.invalidateQueries({ queryKey: ['agent-connections'] })
      toast.success(t('agents.connections.deleted', 'Provider removed'))
    },
    onError: (err: unknown) => {
      toast.error(extractApiError(err, t('agents.providers.deleteFailed', 'Could not delete the provider')))
    },
  })

  const defaultMut = useMutation({
    mutationFn: (id: string) => agents.connections.update(id, { is_default: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent-connections'] })
      toast.success(t('agents.providers.defaultSet', 'Default provider updated'))
    },
    onError: (err: unknown) => {
      toast.error(extractApiError(err, t('agents.providers.saveFailed', 'Could not save the provider')))
    },
  })

  const agentsOf = (connection: LlmConnection): Agent[] =>
    (agentList ?? []).filter(
      (agent) => agent.connection_id === connection.id || (!agent.connection_id && connection.is_default),
    )

  const usageOf = (connection: LlmConnection): ProviderUsage => {
    if (agentsError) return { state: 'error' }
    if (!agentList) return { state: 'loading' }
    return { state: 'ready', names: agentsOf(connection).map((agent) => agent.name) }
  }

  // The model each feature runs on this provider: one provider can serve a
  // chat model, a reading model and a transcription model at once.
  const modelsInUse = (connection: LlmConnection) => ({
    chat: [
      ...new Set(
        agentsOf(connection)
          .map((agent) => agent.model || connection.default_model)
          .filter((model): model is string => !!model),
      ),
    ],
    documents:
      readingConnectionId === connection.id
        ? [documentSettings?.model || connection.default_model].filter((model): model is string => !!model)
        : [],
    voice:
      voiceSettings?.connection_id === connection.id
        ? [
            voiceSettings.model ||
              (connection.kind === 'openai' ? 'whisper-1' : null) ||
              voiceStatus?.model,
          ].filter((model): model is string => !!model)
        : [],
  })

  const capabilitiesInUse = (connection: LlmConnection) => ({
    chat: agentsOf(connection).length > 0,
    documents: readingConnectionId === connection.id,
    voice: voiceSettings?.connection_id === connection.id,
  })

  const counts = useMemo(() => {
    const loaded = mcpLoaded && mcpServers !== undefined
    return {
      providers: list ? list.length : null,
      mcpReady: loaded
        ? mcpServers.filter((server) => server.enabled && server.ready && !server.last_error).length
        : null,
      toolsAvailable: loaded
        ? mcpServers.reduce(
            (total, server) =>
              total +
              (server.enabled && server.ready && !server.last_error ? (server.tool_count ?? 0) : 0),
            0,
          )
        : null,
      voiceConnections: !voiceInputEnabled ? 0 : voiceLoading || voiceUnavailable ? null : voiceOn ? 1 : 0,
    }
  }, [list, mcpLoaded, mcpServers, voiceInputEnabled, voiceLoading, voiceUnavailable, voiceOn])

  const testingId = testMut.isPending ? testMut.variables : null
  const providerCount = list?.length ?? 0

  return (
    <ManagementShell
      active="providers"
      workspaceName={workspaceName}
      contentMaxWidth={1044}
      navCounts={{
        agents: agentList ? agentList.length : undefined,
        providers: list ? list.length : undefined,
      }}
      breadcrumbs={[
        { label: t('app.name', 'Securo') },
        { label: t('agents.connections.title', 'AI providers') },
      ]}
    >
      <ManagementPageHeader
        title={t('agents.connections.title', 'AI providers')}
        description={t(
          'agents.providers.pageDescription',
          'Model connections, voice input and MCP servers available to your agents.',
        )}
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              className="h-11 gap-1.5 px-3 text-[13px] sm:h-9"
              onClick={() => setCreateOpen(true)}
            >
              <Plus aria-hidden="true" className="size-3.5" />
              {t('agents.connections.add', 'Add provider')}
            </Button>
          ) : undefined
        }
      />

      <div className="mt-5 grid items-start gap-7 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-labelledby="model-providers-title" data-testid="model-providers-section">
            <div className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 id="model-providers-title" className="text-sm font-semibold tracking-tight text-foreground">
                {t('agents.providers.modelProviders', 'Model providers')}
              </h2>
              <p className="text-xs text-muted-foreground">
                {t(
                  'agents.providers.modelProvidersHint',
                  'Where answers come from. Add each service once, then pick a model per agent.',
                )}
              </p>
            </div>

            {isLoading && !list ? (
              <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground shadow-sm">
                {t('agents.loading', 'Loading…')}
              </div>
            ) : isError && !list ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground shadow-sm">
                <span className="min-w-0 flex-1">
                  {t('agents.providers.loadFailed', "Couldn't load your AI providers.")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-11 px-2.5 text-xs sm:h-8"
                  onClick={() => refetch()}
                >
                  {t('common.retry', 'Retry')}
                </Button>
              </div>
            ) : providerCount === 0 ? (
              <div className="flex flex-wrap items-center gap-3 px-0.5 py-2 text-[13px] leading-relaxed text-muted-foreground">
                <p className="min-w-0 flex-1">
                  {t(
                    'agents.providers.emptyLine',
                    'No model providers yet. Add one so agents can answer.',
                  )}
                </p>
                {canWrite && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-11 gap-1.5 px-3 text-xs sm:h-8"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    {t('agents.connections.add', 'Add provider')}
                  </Button>
                )}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                <div className="divide-y divide-border">
                  {(list ?? []).map((connection) => (
                    <ProviderRow
                      key={connection.id}
                      connection={connection}
                      usage={usageOf(connection)}
                      modelsInUse={modelsInUse(connection)}
                      capabilitiesInUse={capabilitiesInUse(connection)}
                      canWrite={canWrite}
                      canManage={canManage}
                      testing={testingId === connection.id}
                      onTest={() => testMut.mutate(connection.id)}
                      onEdit={() => setEditing(connection)}
                      onDelete={() => setDeleting(connection)}
                      onSetDefault={() => defaultMut.mutate(connection.id)}
                      readingDocuments={readingConnectionId === connection.id}
                      readingPending={readingMut.isPending}
                      onToggleReading={() =>
                        readingMut.mutate(readingConnectionId === connection.id ? null : connection)
                      }
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2 border-t border-border bg-muted/20 px-4 py-2.5 text-[12px] text-muted-foreground">
                  <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                  <span>
                    {t(
                      'agents.providers.keysNote',
                      'Keys stay on this server. They are never shown again after saving.',
                    )}
                  </span>
                </div>
              </div>
            )}
          </section>

          <VoiceInputSection
            enabled={voiceInputEnabled}
            connections={list ?? []}
            canManage={canManage}
            status={voiceStatus}
            settings={voiceSettings}
            loading={voiceLoading}
            unavailable={voiceUnavailable}
          />

          <McpServersSection />
        </div>

        <aside
          aria-label={t('agents.providers.aside', 'External access and summary')}
          className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[68px]"
        >
          <McpExternalPanel canWrite={canWrite} />
          <AtAGlanceCard {...counts} />
          <Link
            to="/agents"
            className="flex h-11 items-center justify-between gap-2 rounded-xl border border-border px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
          >
            {t('agents.providers.manageAgents', 'Manage agents')}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </aside>
      </div>

      <ConnectionFormDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ConnectionFormDialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        connection={editing}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('agents.providers.deleteTitle', 'Delete {{name}}?', { name: deleting?.name ?? '' })}
        description={t(
          'agents.providers.deleteHint',
          'Agents using it will fall back to the instance default.',
        )}
        confirmLabel={t('agents.providers.deleteProvider', 'Delete provider')}
        pending={removeMut.isPending}
        onConfirm={() => deleting && removeMut.mutate(deleting.id)}
      />
    </ManagementShell>
  )
}
