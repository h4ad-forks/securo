import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { agents, type AgentConversation, type AgentConversationOrganizeAction } from '@/lib/api'
import { UNREAD_ANSWERS_KEY } from '@/hooks/use-active-runs'
import { LIFECYCLE } from '@/components/assistant/thread-lifecycle'

export type OrganizeThread = (id: string, action: AgentConversationOrganizeAction, wake?: string) => void

export function useThreadOrganization() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [customThread, setCustomThread] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: ({ id, action, wake }: { id: string; action: AgentConversationOrganizeAction; wake?: string }) =>
      agents.conversations.organize(id, { action, ...(wake ? { snoozed_until: wake } : {}) }),
    onSuccess: async (updated) => {
      const queryKey = ['agent-conversations']
      await qc.cancelQueries({ queryKey })
      const patchList = (items?: AgentConversation[]) => items?.map((item) =>
        item.id === updated.id ? updated : item)
      // A workspace switch resets this cache while requests can still finish.
      // Only patch entries that still contain the conversation.
      qc.setQueryData<AgentConversation>(['agent-conversations', 'detail', updated.id], (current) =>
        current?.id === updated.id ? updated : current)

      const workspaceLists = qc.getQueriesData<AgentConversation[]>({
        predicate: ({ queryKey: key }) => key[0] === 'agent-conversations' &&
          (key[1] === 'list' || key[1] === 'archived'),
      })
      const matches = new Set(workspaceLists
        .filter(([, items]) => items?.some((item) => item.id === updated.id))
        .map(([key]) => key[2]))
      for (const [key, items] of workspaceLists) {
        if (!matches.has(key[2])) continue
        const rest = (items ?? []).filter((item) => item.id !== updated.id)
        const belongs = !!updated.archived_at === (key[1] === 'archived')
        qc.setQueryData<AgentConversation[]>(key, belongs ? [...rest, updated] : rest)
      }
      qc.setQueryData<AgentConversation[]>(['agent-conversations', 'ask-history'], (items) =>
        patchList(items)?.filter((item) => !item.archived_at))
      if (updated.id === customThread) setCustomThread(null)
      void qc.invalidateQueries({ queryKey })
      void qc.invalidateQueries({ queryKey: ['agent-pending-proposals'] })
      void qc.invalidateQueries({ queryKey: UNREAD_ANSWERS_KEY })
    },
    onError: () => {
      toast.error(t(`${LIFECYCLE}.failed`))
      void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
    },
  })
  const organize: OrganizeThread = (id, action, wake) => {
    if (!mutation.isPending) mutation.mutate({ id, action, wake })
  }
  return { organize, busy: mutation.isPending, customThread, setCustomThread }
}
