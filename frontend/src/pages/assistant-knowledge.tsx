import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { agents } from '@/lib/api'
import { useAppTheme } from '@/hooks/use-app-theme'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { useWorkspace } from '@/contexts/workspace-context'
import { AssistantOff } from '@/components/assistant'
import { KnowledgeSection } from '@/components/agents/knowledge-section'
import { MemorySection } from '@/components/agents/memory-section'
import { Button } from '@/components/ui/button'

/**
 * The managed assistant's knowledge and memory page (ADR 0064). AgentsRoute
 * redirects /agents/* home on a managed instance, so this is the page those
 * links open instead.
 */
export default function AssistantKnowledgePage() {
  useAppTheme()
  const { t } = useTranslation()
  const { agentsEnabled, managedInstance, isLoading } = useFeatureFlags()
  const { canWrite } = useWorkspace()
  const agentQuery = useQuery({
    queryKey: ['agents-default'],
    queryFn: () => agents.getDefault(),
    enabled: agentsEnabled,
    retry: false,
    staleTime: 60_000,
  })

  if (isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">{t('common.loading', { defaultValue: 'Loading…' })}</span>
      </div>
    )
  }
  if (!agentsEnabled) return <AssistantOff />

  const agent = agentQuery.data
  return (
    <main
      className="flex min-h-dvh w-full flex-col bg-background text-foreground"
      data-testid="assistant-knowledge-page"
    >
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border bg-background/90 px-3 backdrop-blur lg:px-5">
        <Link
          to="/assistant"
          aria-label={t('agents.workspace.rail.back', { defaultValue: 'Back to Securo' })}
          className="inline-grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:size-8"
        >
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
          {t('agents.knowledge.title', { defaultValue: 'Knowledge base' })}
        </h1>
      </header>
      <div className="mx-auto w-full max-w-[760px] flex-1 px-4 py-6 sm:px-6">
        {agentQuery.isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground">
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          </div>
        ) : !agent ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
            <p>
              {t('agents.globalChat.managedUnavailable', {
                defaultValue: "The assistant isn't available right now. Try again in a moment.",
              })}
            </p>
            <Button asChild variant="outline" size="sm">
              <Link to="/assistant">{t('agents.workspace.rail.back', { defaultValue: 'Back to Securo' })}</Link>
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            <KnowledgeSection agentId={agent.id} />
            <MemorySection agentId={agent.id} canEditAgent={canWrite && !managedInstance} />
          </div>
        )}
      </div>
    </main>
  )
}
