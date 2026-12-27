import type { AgentMessage } from '@/lib/api'

/** The DOM id a proposal card carries, so the context card can bring it into view. */
export function proposalAnchorId(toolCallId: string): string {
  return `proposal-${toolCallId}`
}

export type Turn = { kind: 'user'; message: AgentMessage } | { kind: 'assistant'; messages: AgentMessage[] }

/** Messages as the person reads them: a question, then one reply of every
 *  assistant message up to the next question. Tool messages belong to the
 *  call they answer. */
export function groupTurns(history: AgentMessage[]): Turn[] {
  const turns: Turn[] = []
  for (const message of history) {
    if (message.role === 'user') {
      turns.push({ kind: 'user', message })
    } else if (message.role === 'assistant') {
      const last = turns[turns.length - 1]
      if (last?.kind === 'assistant') last.messages.push(message)
      else turns.push({ kind: 'assistant', messages: [message] })
    }
  }
  return turns
}

/** The history while an answer is arriving: up to the question it answers. */
export function upToLastQuestion(history: AgentMessage[]): AgentMessage[] {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'user') return history.slice(0, i + 1)
  }
  return history
}

export function attachQuestions(turns: Turn[]): { turn: Turn; question?: AgentMessage }[] {
  const entries: { turn: Turn; question?: AgentMessage }[] = []
  let question: AgentMessage | undefined
  for (const turn of turns) {
    if (turn.kind === 'user') {
      question = turn.message
      entries.push({ turn })
    } else {
      entries.push({ turn, question })
    }
  }
  return entries
}
