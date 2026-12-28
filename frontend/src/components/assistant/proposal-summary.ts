import type { TFunction } from 'i18next'
import type { AgentMessage, ConversationProposalResolution } from '@/lib/api'
import type { ProposalData } from '@/lib/agent-proposals'
import { isProposalData, isProposalToolName } from '@/lib/agent-proposals'
import { formatCurrency } from '@/lib/format'

export interface ProposalCandidate {
  toolCallId: string
  data: ProposalData
}

/** Every proposal result saved in a thread, in the order they happened. */
export function proposalCandidatesFromMessages(messages: AgentMessage[]): ProposalCandidate[] {
  const result: ProposalCandidate[] = []
  for (const message of messages) {
    if (message.role !== 'tool') continue
    const toolResult = message.tool_result
    if (!toolResult?.tool_call_id || !toolResult.name) continue
    if (!isProposalToolName(toolResult.name)) continue
    if (!isProposalData(toolResult.data)) continue
    result.push({ toolCallId: toolResult.tool_call_id, data: toolResult.data })
  }
  return result
}

/** A human name for a proposal kind, reusing the existing proposal labels. */
export function proposalKindLabel(kind: string | undefined, t: TFunction): string {
  if (!kind) return t('agents.workspace.context.defaultProposal', { defaultValue: 'Proposal' })
  const fallback = kind
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
  return t(`agents.proposal.kind.${kind}`, { defaultValue: fallback })
}

/**
 * A short, real detail line for the context card: the name and amount the
 * proposal carries when there are any. Null when the payload has nothing
 * worth summarizing beyond the kind.
 */
export function proposalSummaryLine(data: ProposalData, locale: string): string | null {
  const proposed = (data.proposed ?? {}) as Record<string, unknown>
  const target = (data.target ?? {}) as Record<string, unknown>
  const pick = (...keys: string[]): unknown => {
    for (const source of [proposed, target]) {
      for (const key of keys) {
        const value = source[key]
        if (value !== undefined && value !== null && value !== '') return value
      }
    }
    return undefined
  }
  const name = pick('category_name', 'name', 'description', 'title', 'label')
  const amount = pick('amount', 'monthly_limit', 'target_amount', 'total', 'value')
  const currencyRaw = pick('currency')
  const currency = typeof currencyRaw === 'string' && currencyRaw ? currencyRaw : data.primary_currency || 'BRL'
  const numericAmount = typeof amount === 'number' ? amount : typeof amount === 'string' && amount.trim() !== '' ? Number(amount) : NaN
  const amountText = Number.isFinite(numericAmount)
    ? formatCurrency(numericAmount, currency, locale)
    : null
  const nameText = typeof name === 'string' && name.trim() ? name.trim() : null
  if (nameText && amountText) return `${nameText} · ${amountText}`
  if (nameText) return nameText
  if (amountText) return amountText
  const changes = data.changes as Record<string, unknown> | undefined
  if (changes && typeof changes === 'object') {
    const keys = Object.keys(changes)
    if (keys.length > 0) {
      return keys
        .slice(0, 2)
        .map((key) => key.replace(/_/g, ' '))
        .join(', ')
    }
  }
  return null
}

export type SettledProposalResolution = ConversationProposalResolution & {
  status: 'applied' | 'dismissed' | 'undone'
}

export type LatestProposalState =
  | { state: 'none' }
  | { state: 'pending'; candidate: ProposalCandidate }
  | { state: 'applied'; candidate: ProposalCandidate; resolution: SettledProposalResolution }
  | { state: 'dismissed'; candidate: ProposalCandidate; resolution: SettledProposalResolution }
  | { state: 'undone'; candidate: ProposalCandidate; resolution: SettledProposalResolution }

/**
 * What the thread's latest proposal is waiting on. A resolution list is
 * authoritative when it is known (absence means pending); while it loads the
 * pending endpoint answers, and with neither known the newest proposal is
 * treated as pending, which is what the card itself shows.
 */
export function latestProposalState(
  candidates: ProposalCandidate[],
  resolutions: ConversationProposalResolution[] | undefined,
  pendingForConversation: Set<string> | undefined,
): LatestProposalState {
  if (candidates.length === 0) return { state: 'none' }
  const resolutionById = new Map((resolutions ?? []).map((item) => [item.tool_call_id, item]))
  if (resolutions !== undefined) {
    // Absence of a resolution means the proposal is still pending.
    const pending = candidates.filter((candidate) => !resolutionById.has(candidate.toolCallId))
    if (pending.length > 0) return { state: 'pending', candidate: pending[pending.length - 1] }
    const latest = candidates[candidates.length - 1]
    const resolution = resolutionById.get(latest.toolCallId)
    if (resolution?.status === 'applied') {
      return { state: 'applied', candidate: latest, resolution: resolution as SettledProposalResolution }
    }
    if (resolution?.status === 'dismissed') {
      return { state: 'dismissed', candidate: latest, resolution: resolution as SettledProposalResolution }
    }
    if (resolution?.status === 'undone') {
      return { state: 'undone', candidate: latest, resolution: resolution as SettledProposalResolution }
    }
    return { state: 'none' }
  }
  if (pendingForConversation !== undefined) {
    // The pending endpoint only lists the proposals still open.
    const pending = candidates.filter((candidate) => pendingForConversation.has(candidate.toolCallId))
    if (pending.length > 0) return { state: 'pending', candidate: pending[pending.length - 1] }
    return { state: 'none' }
  }
  return { state: 'pending', candidate: candidates[candidates.length - 1] }
}
