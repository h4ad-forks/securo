import { emptyThreadLifecycle } from '@/components/assistant/thread-lifecycle'
import type {
  Agent,
  AgentConversation,
  AgentMessage,
  ConversationProposalResolution,
} from '@/lib/api'
import type { ProposalData } from '@/lib/agent-proposals'
import type { NavigateResult } from '@/lib/agent-navigation'

/** Fixed clock for compatibility screenshots (27 Dec 2026, 14:00 UTC). */
const BASE_MS = Date.parse('2026-12-27T14:00:00.000Z')

/** ISO timestamp offset from the compatibility base, in minutes. */
function at(minutes: number): string {
  return new Date(BASE_MS + minutes * 60_000).toISOString()
}

function plusSeconds(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString()
}

export const financeAgent: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: 'Answers questions about your accounts, spending, budgets and goals.',
  system_prompt: 'You are a careful personal finance assistant.',
  icon: 'sparkles',
  color: '#6366F1',
  connection_id: 'conn-openai',
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.3,
  extra: {},
  auto_context: true,
  memory_enabled: true,
  is_archived: false,
  is_default: true,
  conversation_count: 4,
  knowledge_count: 2,
  created_at: at(-400 * 60),
  updated_at: at(-180),
}

export const budgetAgent: Agent = {
  ...financeAgent,
  id: 'agent-budget',
  name: 'Budget watcher',
  description: 'Keeps an eye on your budgets and tells you which ones are close or over.',
  color: '#0EA5E9',
  model: 'gpt-4.1',
  is_default: false,
  conversation_count: 1,
  knowledge_count: 1,
}

export const managedAgent: Agent = {
  ...financeAgent,
  id: 'agent-managed',
  name: 'Assistant',
  description: 'Your workspace assistant for spending, budgets and net worth.',
  connection_id: null,
  provider: null,
  model: null,
  is_default: true,
  is_managed: true,
  conversation_count: 0,
  knowledge_count: 0,
}

export const diningThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-dining',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Dining out in November',
  created_at: at(-120),
  updated_at: at(10),
}

export const budgetThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-budget',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Budget check for December',
  created_at: at(-25 * 60 - 90),
  updated_at: at(-25 * 60),
}

export const recurringThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-recurring',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Subscriptions I forgot about',
  created_at: at(-51 * 60 - 90),
  updated_at: at(-51 * 60),
}

export const goalThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-goal',
  agent_id: financeAgent.id,
  channel: 'web',
  title: null,
  created_at: at(-95 * 60 - 90),
  updated_at: at(-95 * 60),
}

export const proposalThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-proposal',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'December dining budget',
  created_at: at(-45),
  updated_at: at(8),
}

export const pinnedThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-pinned',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Pinned dining review',
  created_at: at(-70),
  updated_at: at(-20),
  pinned_at: at(-15),
}

export const toolFailureThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-tools',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Account balance question',
  created_at: at(-40),
  updated_at: at(5),
}

export const attachmentsThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-attachments',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Receipt check',
  created_at: at(-30),
  updated_at: at(0),
}

export const proposalErrorThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-proposal-error',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Dining budget attempt',
  created_at: at(-35),
  updated_at: at(-30),
}

export const proposalUpdateThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-proposal-update',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Café Lumen note',
  created_at: at(-25),
  updated_at: at(-5),
}

export const navigateThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-navigate',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Uncategorized transactions',
  created_at: at(-40),
  updated_at: at(-10),
}

export const memoryThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-memory',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Breakfast habit',
  created_at: at(-40),
  updated_at: at(-20),
}

export const liveThread: AgentConversation = {
  ...emptyThreadLifecycle,
  id: 'conv-live',
  agent_id: financeAgent.id,
  channel: 'web',
  title: null,
  created_at: at(11),
  updated_at: at(11),
}

/** The four threads the old global panel listed. */
export const recentGlobalConversations: AgentConversation[] = [
  diningThread,
  budgetThread,
  recurringThread,
  goalThread,
]

/** Workspace rail list with the active thread first when one is given. */
export function workspaceConversations(active?: AgentConversation): AgentConversation[] {
  const others = [diningThread, budgetThread, recurringThread, goalThread]
  if (!active) return others
  return [
    { ...active, updated_at: at(12) },
    ...others.filter((thread) => thread.id !== active.id),
  ]
}

interface MessageInput extends Partial<AgentMessage> {
  id: string
  ordinal: number
  role: AgentMessage['role']
  created_at: string
}

function message(input: MessageInput): AgentMessage {
  return {
    content: null,
    tool_calls: null,
    tool_result: null,
    citations: null,
    attachments: null,
    input_tokens: null,
    output_tokens: null,
    ...input,
  }
}

export function diningMessages(): AgentMessage[] {
  const t0 = at(5)
  return [
    message({
      id: 'm-1',
      ordinal: 1,
      role: 'user',
      content: 'How much did I spend on dining out in November?',
      created_at: t0,
    }),
    message({
      id: 'm-2',
      ordinal: 2,
      role: 'assistant',
      content: 'Let me pull up your dining transactions for November.',
      created_at: plusSeconds(t0, 1),
      tool_calls: [
        {
          id: 'call-dining',
          name: 'securo__list_transactions',
          arguments: { category: 'Dining', from: '2026-11-01', to: '2026-11-30' },
        },
      ],
    }),
    message({
      id: 'm-3',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 2),
      tool_result: {
        tool_call_id: 'call-dining',
        name: 'securo__list_transactions',
        ok: true,
        data: {
          items: [
            { date: '2026-11-28', description: 'Café Lumen', amount: 64.9 },
            { date: '2026-11-22', description: 'Padaria Aurora', amount: 28 },
            { date: '2026-11-15', description: 'Restaurante Vila', amount: 92.4 },
          ],
          total: 14,
        },
      },
    }),
    message({
      id: 'm-4',
      ordinal: 4,
      role: 'assistant',
      content:
        'You spent **R$ 842,30** on dining out in November, up 18% from October.\n\n- **Café Lumen** was the biggest line at R$ 312,40 across 9 visits.\n- **Coffee shops** came to R$ 146,00.\n\nMost of the increase came from the last week of the month. I can break it down by payee if you want.',
      created_at: plusSeconds(t0, 6),
      input_tokens: 1842,
      output_tokens: 286,
    }),
    message({
      id: 'm-5',
      ordinal: 5,
      role: 'user',
      content: 'Which payee was the biggest, and how does it compare to October?',
      created_at: at(8),
    }),
    message({
      id: 'm-6',
      ordinal: 6,
      role: 'assistant',
      content:
        '**Café Lumen** was the biggest payee at **R$ 312,40** in November. In October you spent **R$ 238,10** there, so it rose by R$ 74,30.',
      created_at: plusSeconds(at(8), 3),
    }),
  ]
}

export function toolFailureMessages(): AgentMessage[] {
  const t0 = at(2)
  return [
    message({
      id: 'tf-1',
      ordinal: 1,
      role: 'user',
      content: 'What is my balance on the Horizonte account?',
      created_at: t0,
    }),
    message({
      id: 'tf-2',
      ordinal: 2,
      role: 'assistant',
      content: 'I could not read that account right now, so I cannot give you a reliable balance.',
      created_at: plusSeconds(t0, 4),
      tool_calls: [
        { id: 'call-accounts', name: 'securo__list_accounts', arguments: { institution: 'Horizonte' } },
        { id: 'call-balance', name: 'securo__get_account_balance', arguments: { account_id: 'acc-horizonte' } },
      ],
    }),
    message({
      id: 'tf-3',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 5),
      tool_result: {
        tool_call_id: 'call-accounts',
        name: 'securo__list_accounts',
        ok: true,
        data: { items: [{ id: 'acc-horizonte', name: 'Conta Horizonte', balance: 4820.15 }] },
      },
    }),
    message({
      id: 'tf-4',
      ordinal: 4,
      role: 'tool',
      created_at: plusSeconds(t0, 6),
      tool_result: {
        tool_call_id: 'call-balance',
        name: 'securo__get_account_balance',
        ok: false,
        data: { error: 'The bank connection is unavailable' },
      },
    }),
  ]
}

export function attachmentsMessages(): AgentMessage[] {
  const t0 = at(1)
  return [
    message({
      id: 'att-1',
      ordinal: 1,
      role: 'user',
      content: 'Can you check this receipt against my transactions?',
      attachments: [
        { name: 'coffee-lumen-receipt.pdf', kind: 'pdf', size: 184_320 },
        { name: 'receipt-photo.png', kind: 'image', size: 742_100 },
      ],
      created_at: t0,
    }),
    message({
      id: 'att-2',
      ordinal: 2,
      role: 'assistant',
      content:
        'The receipt from **Café Lumen** is R$ 28,00 on 22 November. I found one matching transaction in **Dining** on your Conta Horizonte account, so nothing is missing.',
      created_at: plusSeconds(t0, 4),
    }),
  ]
}

export const budgetProposal: ProposalData = {
  kind: 'create_budget',
  proposed: {
    category_id: 'cat-dining',
    category_name: 'Dining',
    month: '2026-12-01',
    amount: 900,
    currency: 'BRL',
    is_recurring: true,
  },
}

export function proposalMessages(): AgentMessage[] {
  const t0 = at(6)
  return [
    message({
      id: 'p-1',
      ordinal: 1,
      role: 'user',
      content: 'Set a monthly budget of R$ 900 for dining out.',
      created_at: t0,
    }),
    message({
      id: 'p-2',
      ordinal: 2,
      role: 'assistant',
      content: 'Here is the budget I would create for you:',
      created_at: plusSeconds(t0, 1),
      tool_calls: [
        {
          id: 'call-budget-proposal',
          name: 'securo__propose_create_budget',
          arguments: { category_name: 'Dining', amount: 900, month: '2026-12-01' },
        },
      ],
    }),
    message({
      id: 'p-3',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 5),
      tool_result: {
        tool_call_id: 'call-budget-proposal',
        name: 'securo__propose_create_budget',
        ok: true,
        data: budgetProposal,
      },
    }),
  ]
}

export const appliedProposalResolution: ConversationProposalResolution = {
  tool_call_id: 'call-budget-proposal',
  status: 'applied',
  created_ref: 'budget-dining-2026-12',
  resolved_at: at(8),
  resolved_by: 'user-story',
}

export function failedProposalMessages(): AgentMessage[] {
  const t0 = at(6)
  return [
    message({
      id: 'pe-1',
      ordinal: 1,
      role: 'user',
      content: 'Set a monthly budget of R$ 900 for dining out.',
      created_at: t0,
    }),
    message({
      id: 'pe-2',
      ordinal: 2,
      role: 'assistant',
      content: 'Here is the budget I would create for you:',
      created_at: plusSeconds(t0, 1),
      tool_calls: [
        {
          id: 'call-budget-error',
          name: 'securo__propose_create_budget',
          arguments: { category_name: 'Dining', amount: 900, month: '2026-12-01' },
        },
      ],
    }),
    message({
      id: 'pe-3',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 4),
      tool_result: {
        tool_call_id: 'call-budget-error',
        name: 'securo__propose_create_budget',
        ok: true,
        data: { kind: 'create_budget', error: 'Category not found' },
      },
    }),
  ]
}

export const transactionUpdateProposal: ProposalData = {
  kind: 'update_transaction',
  target: {
    id: 'tx-1',
    description: 'Café Lumen',
    date: '2026-11-22',
    amount: 28,
    currency: 'BRL',
    category_id: 'cat-dining',
    category_name: 'Dining',
    notes: null,
  },
  changes: { notes: 'Meeting with Ana' },
  change_labels: { notes: { before: null, after: 'Meeting with Ana' } },
  primary_currency: 'BRL',
}

export function transactionProposalMessages(): AgentMessage[] {
  const t0 = at(3)
  return [
    message({
      id: 'tu-1',
      ordinal: 1,
      role: 'user',
      content: 'Add a note to the Café Lumen charge on 22 November: meeting with Ana.',
      created_at: t0,
    }),
    message({
      id: 'tu-2',
      ordinal: 2,
      role: 'assistant',
      content: 'I can add that note to the Café Lumen charge:',
      created_at: plusSeconds(t0, 1),
      tool_calls: [
        {
          id: 'call-tx-update',
          name: 'securo__propose_update_transaction',
          arguments: { transaction_id: 'tx-1', notes: 'Meeting with Ana' },
        },
      ],
    }),
    message({
      id: 'tu-3',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 4),
      tool_result: {
        tool_call_id: 'call-tx-update',
        name: 'securo__propose_update_transaction',
        ok: true,
        data: transactionUpdateProposal,
      },
    }),
  ]
}

export const navigateResult: NavigateResult = {
  kind: 'navigate',
  page: 'transactions',
  title: 'Transactions',
  url: '/transactions?uncategorized=1',
  filters: { uncategorized: '1' },
  label: 'Uncategorized this month',
  open: true,
}

export function navigateMessages(): AgentMessage[] {
  const t0 = at(-12)
  return [
    message({
      id: 'n-1',
      ordinal: 1,
      role: 'user',
      content: 'Show me the transactions that still have no category this month.',
      created_at: t0,
    }),
    message({
      id: 'n-2',
      ordinal: 2,
      role: 'assistant',
      content: 'There are **7 uncategorized transactions** in December. I opened the filtered list for you.',
      created_at: plusSeconds(t0, 1),
      tool_calls: [
        {
          id: 'call-navigate',
          name: 'show_page',
          arguments: { page: 'transactions', filters: { uncategorized: '1' } },
        },
      ],
    }),
    message({
      id: 'n-3',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 3),
      tool_result: {
        tool_call_id: 'call-navigate',
        name: 'show_page',
        ok: true,
        data: navigateResult,
      },
    }),
  ]
}

export function memoryMessages(): AgentMessage[] {
  const t0 = at(-22)
  return [
    message({
      id: 'mem-user',
      ordinal: 1,
      role: 'user',
      content: 'Remember that I usually buy breakfast at coffee shops on weekdays.',
      created_at: t0,
    }),
    message({
      id: 'mem-assistant',
      ordinal: 2,
      role: 'assistant',
      content: 'Got it. I will keep that in mind when reading your food spending.',
      created_at: plusSeconds(t0, 1),
      tool_calls: [
        {
          id: 'call-remember',
          name: 'remember',
          arguments: { content: 'Prefers coffee shops over delivery for weekday meals.' },
        },
      ],
    }),
    message({
      id: 'mem-tool',
      ordinal: 3,
      role: 'tool',
      created_at: plusSeconds(t0, 3),
      tool_result: {
        tool_call_id: 'call-remember',
        name: 'remember',
        ok: true,
        data: {
          kind: 'memory',
          changes: [
            {
              op: 'add',
              scope: 'general',
              id: 'mem-1',
              content: 'Prefers coffee shops over delivery for weekday meals.',
            },
          ],
        },
      },
    }),
  ]
}

export function liveUserTurn(content: string, assistant?: string): AgentMessage[] {
  const t0 = at(11)
  const messages: AgentMessage[] = [
    message({
      id: 'live-user',
      ordinal: 1,
      role: 'user',
      content,
      created_at: t0,
    }),
  ]
  if (assistant) {
    messages.push(
      message({
        id: 'live-assistant',
        ordinal: 2,
        role: 'assistant',
        content: assistant,
        created_at: plusSeconds(t0, 1),
      }),
    )
  }
  return messages
}

/** Apply menu choices to the story's local fixture list. */
export function organizeStoryThread(
  thread: AgentConversation,
  input: { action: string; snoozed_until?: string; auto_settle?: boolean },
): AgentConversation {
  const now = new Date().toISOString()
  switch (input.action) {
    case 'snooze':
      return { ...thread, snoozed_until: input.snoozed_until ?? null, snoozed_at: now }
    case 'unsnooze':
      return { ...thread, snoozed_until: null, snoozed_at: null, last_snooze_wake_at: now }
    case 'settle':
      return { ...thread, settled_override: 'settled', settled_at: now, snoozed_until: null, snoozed_at: null }
    case 'unsettle':
      return { ...thread, settled_override: 'active', settled_at: null, unsettled_at: now }
    case 'archive':
      return { ...thread, archived_at: now, snoozed_until: null, snoozed_at: null }
    case 'unarchive':
      return { ...thread, archived_at: null }
    case 'pin':
      return { ...thread, pinned_at: now }
    case 'unpin':
      return { ...thread, pinned_at: null }
    case 'auto_settle':
      return { ...thread, auto_settle_disabled_at: input.auto_settle === false ? now : null }
    case 'mark_unread':
      return thread
    default:
      return thread
  }
}
