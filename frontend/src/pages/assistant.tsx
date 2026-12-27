import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { useAppTheme } from '@/hooks/use-app-theme'
import { AssistantOff, AssistantWorkspace } from '@/components/assistant'

/**
 * The Assistant workspace route: `/assistant`, `/assistant/new` and
 * `/assistant?thread=:id&agent=:id`. It renders full-bleed with its own rail
 * and context card, outside the main Securo layout. With the server's
 * AGENTS_ENABLED off it renders the quiet off state instead.
 */
export default function AssistantPage() {
  useAppTheme()
  const { t } = useTranslation()
  const { agentsEnabled, isLoading } = useFeatureFlags()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const threadId = searchParams.get('thread')
  const agentId = searchParams.get('agent')

  if (isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">{t('common.loading', { defaultValue: 'Loading…' })}</span>
      </div>
    )
  }
  if (!agentsEnabled) return <AssistantOff />

  const selectThread = (
    id: string,
    agent?: string | null,
    options?: { replace?: boolean },
  ) => {
    const params = new URLSearchParams({ thread: id })
    if (agent) params.set('agent', agent)
    navigate(`/assistant?${params.toString()}`, { replace: options?.replace })
  }

  const newThread = (agent?: string | null, options?: { replace?: boolean }) => {
    const query = agent ? `?agent=${encodeURIComponent(agent)}` : ''
    navigate(`/assistant/new${query}`, { replace: options?.replace })
  }

  const changeAgent = (agent: string) => {
    navigate(`/assistant/new?agent=${encodeURIComponent(agent)}`, { replace: true })
  }

  return (
    <AssistantWorkspace
      threadId={threadId}
      agentId={agentId}
      onSelectThread={selectThread}
      onNewThread={newThread}
      onChangeAgent={changeAgent}
    />
  )
}
