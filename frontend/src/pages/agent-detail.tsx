import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { agents, quotas } from '@/lib/api'
import { KnowledgeSection } from '@/components/agents/knowledge-section'
import { MemorySection } from '@/components/agents/memory-section'
import { ToolsSection } from '@/components/agents/tools-section'
import { RoutinesSection } from '@/components/agents/routines-section'
import { ProfilePanel } from '@/components/agents/management/profile-panel'
import { ManagementShell, StudioShell, type StudioTab } from '@/components/agents/management/shell'
import { EmptyLine, StudioPanelHead } from '@/components/agents/management/primitives'
import { useWorkspace } from '@/contexts/workspace-context'

export default function AgentDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const workspace = useWorkspace()
  const { canWrite } = workspace
  const workspaceName = workspace.current?.name
  // The tab lives in the URL, so a link (a routine's report notification
  // opens ?tab=routines&run=...) selects it even with the page already open.
  const [searchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const isChatRedirect = rawTab === 'chat'
  const tab: StudioTab =
    rawTab === 'knowledge' || rawTab === 'tools' || rawTab === 'routines' ? rawTab : 'profile'

  const { data: agent, isLoading } = useQuery({
    queryKey: ['agent', id],
    queryFn: () => agents.get(id),
    enabled: !!id && !isChatRedirect,
  })
  const { data: connections } = useQuery({
    queryKey: ['agent-connections'],
    queryFn: () => agents.connections.list(),
    enabled: !!id && !isChatRedirect,
  })
  // These three feed the counts beside the studio nav sections; they share
  // the keys the sections themselves use, so a change there updates both.
  const { data: knowledge } = useQuery({
    queryKey: ['agent-knowledge', id],
    queryFn: () => agents.knowledge.list(id),
    enabled: !!id && !isChatRedirect,
  })
  const { data: toolsData } = useQuery({
    queryKey: ['agent-tools', id],
    queryFn: () => agents.tools(id),
    enabled: !!id && !isChatRedirect,
  })
  const { data: routines } = useQuery({
    queryKey: ['agent-routines', id],
    queryFn: () => agents.routines.list(id),
    enabled: !!id && !isChatRedirect,
  })
  const { data: myQuotas } = useQuery({
    queryKey: ['quotas', 'mine'],
    queryFn: () => quotas.mine(),
    enabled: !!id && !isChatRedirect,
    retry: false,
    staleTime: 60_000,
  })

  // The old chat tab on an agent page moved to the Assistant workspace.
  if (isChatRedirect) {
    return <Navigate replace to={`/assistant?agent=${encodeURIComponent(id)}`} />
  }

  if (!agent && isLoading) {
    return (
      <ManagementShell
        active="agents"
        workspaceName={workspaceName}
        contentMaxWidth={760}
        breadcrumbs={[
          { label: t('agents.title', 'Agents'), to: '/agents' },
          { label: t('agents.loading', 'Loading…') },
        ]}
      >
        <p className="text-sm text-muted-foreground">{t('agents.loading', 'Loading…')}</p>
      </ManagementShell>
    )
  }

  if (!agent) {
    return (
      <ManagementShell
        active="agents"
        workspaceName={workspaceName}
        contentMaxWidth={760}
        breadcrumbs={[
          { label: t('agents.title', 'Agents'), to: '/agents' },
          { label: t('agents.detail.notFound', 'Agent not found.') },
        ]}
      >
        <EmptyLine
          action={
            <Button asChild size="sm" variant="outline" className="h-8 px-3 text-xs">
              <Link to="/agents">{t('agents.studio.backToAgents', 'Back to agents')}</Link>
            </Button>
          }
        >
          {t('agents.detail.notFound', 'Agent not found.')}
        </EmptyLine>
      </ManagementShell>
    )
  }

  const linkedConnection = agent.connection_id
    ? connections?.find((c) => c.id === agent.connection_id)
    : undefined
  const providerLabel =
    linkedConnection?.name ||
    (linkedConnection ? linkedConnection.kind : null) ||
    agent.provider ||
    t('agents.instanceDefault', 'instance default')
  const providerSubline = agent.is_default
    ? t('agents.studio.defaultSubline', 'Default agent · {{provider}}', { provider: providerLabel })
    : providerLabel

  const enabledTools = toolsData?.tools.filter((tool) => tool.enabled).length ?? 0
  const toolsSummary = toolsData ? `${enabledTools} of ${toolsData.tools.length}` : undefined
  const messageCounter = myQuotas?.counters?.find((c) => c.counter === 'max_assistant_messages_per_month')
  const usage = messageCounter ? { current: messageCounter.current, maximum: messageCounter.maximum } : null

  return (
    <StudioShell
      agent={agent}
      providerSubline={providerSubline}
      activeTab={tab}
      knowledgeCount={knowledge ? knowledge.items.length : undefined}
      toolsSummary={toolsSummary}
      routinesCount={routines ? routines.length : undefined}
      usage={usage}
      workspaceName={workspaceName}
    >
      {tab === 'profile' && (
        <ProfilePanel agent={agent} connections={connections} canWrite={canWrite} />
      )}

      {tab === 'knowledge' && (
        <div>
          <StudioPanelHead
            title={t('agents.studio.knowledge.title', 'Knowledge & memory')}
            description={t(
              'agents.studio.knowledge.subtitle',
              'What this agent can read, and what it remembers between threads.',
            )}
          />
          <div className="space-y-7">
            <KnowledgeSection agentId={id} />
            <MemorySection agentId={id} canEditAgent={canWrite} />
          </div>
        </div>
      )}

      {tab === 'tools' && (
        <div>
          <StudioPanelHead
            title={t('agents.studio.toolsTitle', 'Tools')}
            description={t(
              'agents.studio.toolsSubtitle',
              'Choose which tools this agent may call. Proposals always wait for your approval.',
            )}
          />
          <ToolsSection agentId={id} />
        </div>
      )}

      {tab === 'routines' && (
        <RoutinesSection
          agentId={id}
          onAsk={(conversationId) => {
            // "Ask about this": continue the report as a thread in the workspace.
            navigate(`/assistant?thread=${encodeURIComponent(conversationId)}`)
          }}
        />
      )}
    </StudioShell>
  )
}
