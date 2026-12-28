import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { agents, type AgentConversation, type AgentConversationOrganizeAction } from '@/lib/api'
import { UNREAD_ANSWERS_KEY } from '@/hooks/use-active-runs'
import { LIFECYCLE } from '@/components/assistant/thread-lifecycle'

export interface OrganizeThreadOptions {
  snoozed_until?: string
  auto_settle?: boolean
}

export type OrganizeThread = (
  id: string,
  action: AgentConversationOrganizeAction,
  wakeOrOptions?: string | OrganizeThreadOptions,
) => void

const LIST_KINDS = new Set(['list', 'archived', 'ask-history', 'ask-history-archived'])
const ASK_HISTORY_KINDS = new Set(['ask-history', 'ask-history-archived'])

function isArchivedList(kind: string): boolean {
  return kind === 'archived' || kind === 'ask-history-archived'
}

function sortByUpdated(items: AgentConversation[]): AgentConversation[] {
  return [...items].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
}

export function useThreadOrganization() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [customThread, setCustomThread] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: ({
      id,
      action,
      wake,
      options,
    }: {
      id: string
      action: AgentConversationOrganizeAction
      wake?: string
      options?: OrganizeThreadOptions
    }) => agents.conversations.organize(id, {
      action,
      ...(wake ?? options?.snoozed_until ? { snoozed_until: wake ?? options?.snoozed_until } : {}),
      ...(options?.auto_settle !== undefined ? { auto_settle: options.auto_settle } : {}),
    }),
    onSuccess: async (updated) => {
      const queryKey = ['agent-conversations']
      await qc.cancelQueries({ queryKey })
      // A workspace switch resets this cache while requests can still finish.
      // Only patch entries that still contain the conversation.
      qc.setQueryData<AgentConversation>(['agent-conversations', 'detail', updated.id], (current) =>
        current?.id === updated.id ? updated : current)

      const lists = qc.getQueriesData<AgentConversation[]>({
        predicate: ({ queryKey: key }) => key[0] === 'agent-conversations' &&
          typeof key[1] === 'string' && LIST_KINDS.has(key[1]),
      })
      const workspaceMatches = new Set<string | undefined>()
      let askHistoryMatch = false
      for (const [key, items] of lists) {
        if (!items?.some((item) => item.id === updated.id)) continue
        if (ASK_HISTORY_KINDS.has(key[1] as string)) askHistoryMatch = true
        else workspaceMatches.add(key[2] as string | undefined)
      }
      for (const [key, items] of lists) {
        if (!items) continue
        const kind = key[1] as string
        const contains = items.some((item) => item.id === updated.id)
        const belongs = !!updated.archived_at === isArchivedList(kind)
        if (!belongs) {
          if (!contains) continue
          qc.setQueryData<AgentConversation[]>(
            key,
            items.filter((item) => item.id !== updated.id),
          )
          continue
        }
        if (contains) {
          qc.setQueryData<AgentConversation[]>(
            key,
            items.map((item) => (item.id === updated.id ? updated : item)),
          )
          continue
        }
        const include = ASK_HISTORY_KINDS.has(kind)
          ? askHistoryMatch
          : workspaceMatches.has(key[2] as string | undefined)
        if (!include) continue
        qc.setQueryData<AgentConversation[]>(key, sortByUpdated([...items, updated]))
      }
      if (updated.id === customThread) setCustomThread(null)
      void qc.invalidateQueries({ queryKey })
      void qc.invalidateQueries({ queryKey: ['agent-pending-proposals'] })
      void qc.invalidateQueries({ queryKey: UNREAD_ANSWERS_KEY })
      void qc.invalidateQueries({ queryKey: ['inbox'] })
    },
    onError: () => {
      toast.error(t(`${LIFECYCLE}.failed`))
      void qc.invalidateQueries({ queryKey: ['agent-conversations'] })
    },
  })
  const organize: OrganizeThread = (id, action, wakeOrOptions) => {
    if (mutation.isPending) return
    if (typeof wakeOrOptions === 'string') mutation.mutate({ id, action, wake: wakeOrOptions })
    else mutation.mutate({ id, action, options: wakeOrOptions })
  }
  return { organize, busy: mutation.isPending, customThread, setCustomThread }
}
