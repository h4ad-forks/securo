import type { Agent, AgentConversation, AgentMessage } from '@/lib/api'
import type { MemoryChange } from '@/lib/api'
import type { ProposalData } from '@/lib/agent-proposals'
import type { NavigateResult } from '@/lib/agent-navigation'

const now = Date.now()
const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000).toISOString()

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
  conversation_count: 3,
  knowledge_count: 2,
  created_at: hoursAgo(400),
  updated_at: hoursAgo(3),
}

export const quietAgent: Agent = {
  ...financeAgent,
  id: 'agent-budget',
  name: 'Budget watcher',
  description: 'Keeps an eye on your budgets and tells you which ones are close or over.',
  color: '#0EA5E9',
  is_default: false,
  model: 'gpt-4.1',
}

export const managedAgent: Agent = {
  ...financeAgent,
  id: 'agent-managed',
  name: 'Assistant',
  description: 'Your workspace assistant for spending, budgets and net worth.',
  connection_id: null,
  model: null,
  is_managed: true,
}

export const openConversation: AgentConversation = {
  id: 'conv-dining',
  agent_id: financeAgent.id,
  channel: 'web',
  title: 'Dining out in November',
  created_at: hoursAgo(2),
  updated_at: minutesAgo(8),
}

export const recentConversations: AgentConversation[] = [
  openConversation,
  {
    id: 'conv-budget',
    agent_id: financeAgent.id,
    channel: 'web',
    title: 'Budget check for December',
    created_at: hoursAgo(26),
    updated_at: hoursAgo(25),
  },
  {
    id: 'conv-recurring',
    agent_id: financeAgent.id,
    channel: 'web',
    title: 'Subscriptions I forgot about',
    created_at: hoursAgo(52),
    updated_at: hoursAgo(51),
  },
  {
    id: 'conv-goal',
    agent_id: financeAgent.id,
    channel: 'web',
    title: null,
    created_at: hoursAgo(96),
    updated_at: hoursAgo(95),
  },
]

interface MessageInput extends Partial<AgentMessage> {
  id: string
  role: AgentMessage['role']
  created_at: string
}

let ordinal = 0
export function message(input: MessageInput): AgentMessage {
  ordinal += 1
  return {
    ordinal,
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

function resetOrdinal() {
  ordinal = 0
}

export function diningConversation(): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'm-1',
      role: 'user',
      content: 'How much did I spend on dining out in November?',
      created_at: hoursAgo(2),
    }),
    message({
      id: 'm-2',
      role: 'assistant',
      content: 'Let me pull up your dining transactions for November.',
      created_at: hoursAgo(2),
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
      role: 'tool',
      created_at: hoursAgo(2),
      tool_result: {
        tool_call_id: 'call-dining',
        name: 'securo__list_transactions',
        ok: true,
        data: {
          items: [
            { date: '2026-11-28', description: 'iFood', amount: 64.9 },
            { date: '2026-11-22', description: 'Coffee Lab', amount: 28 },
            { date: '2026-11-15', description: 'iFood', amount: 92.4 },
          ],
          total: 14,
        },
      },
    }),
    message({
      id: 'm-4',
      role: 'assistant',
      content:
        'You spent **R$ 842.30** on dining out in November, up 18% from October.\n\n- **iFood** was the biggest line at R$ 312.40 across 9 orders.\n- **Coffee shops** came to R$ 146.00.\n\nMost of the increase came from the last week of the month. I can break it down by payee if you want.',
      created_at: hoursAgo(2),
    }),
    message({
      id: 'm-5',
      role: 'user',
      content: "Which payee was the biggest, and how does it compare to October?",
      created_at: minutesAgo(34),
    }),
    message({
      id: 'm-6',
      role: 'assistant',
      content:
        '**iFood** was the biggest payee at **R$ 312.40** in November. In October you spent **R$ 238.10** there, so it rose by R$ 74.30.',
      created_at: minutesAgo(34),
    }),
  ]
}

export function proposalConversation(): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'p-1',
      role: 'user',
      content: 'Set a monthly budget of R$ 900 for dining out.',
      created_at: minutesAgo(12),
    }),
    message({
      id: 'p-2',
      role: 'assistant',
      content: 'Here is the budget I would create for you:',
      created_at: minutesAgo(12),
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
      role: 'tool',
      created_at: minutesAgo(12),
      tool_result: {
        tool_call_id: 'call-budget-proposal',
        name: 'securo__propose_create_budget',
        ok: true,
        data: {
          kind: 'create_budget',
          proposed: {
            category_id: 'cat-dining',
            category_name: 'Dining',
            month: '2026-12-01',
            amount: 900,
            currency: 'BRL',
            is_recurring: true,
          },
        },
      },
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

export const transactionUpdateProposal: ProposalData = {
  kind: 'update_transaction',
  target: {
    id: 'tx-1',
    description: 'Coffee Lab',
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

export const failedProposal: ProposalData = {
  kind: 'create_budget',
  error: 'Category not found',
}

export function navigateConversation(): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'n-1',
      role: 'user',
      content: 'Show me the transactions that still have no category this month.',
      created_at: minutesAgo(6),
    }),
    message({
      id: 'n-2',
      role: 'assistant',
      content: 'There are **7 uncategorized transactions** in December. I opened the filtered list for you.',
      created_at: minutesAgo(6),
      tool_calls: [
        {
          id: 'call-navigate',
          name: 'securo__show_page',
          arguments: { page: 'transactions', filters: { uncategorized: '1' } },
        },
      ],
    }),
    message({
      id: 'n-3',
      role: 'tool',
      created_at: minutesAgo(6),
      tool_result: {
        tool_call_id: 'call-navigate',
        name: 'securo__show_page',
        ok: true,
        data: {
          kind: 'navigate',
          page: 'transactions',
          title: 'Transactions',
          url: '/transactions?uncategorized=1',
          filters: { uncategorized: '1' },
          label: 'Uncategorized this month',
          open: true,
        } satisfies NavigateResult,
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
  open: false,
}

export function memoryConversation(): AgentMessage[] {
  resetOrdinal()
  const changes: MemoryChange[] = [
    {
      op: 'add',
      scope: 'general',
      id: 'mem-1',
      content: 'Prefers coffee shops over delivery for weekday meals.',
    },
  ]
  return [
    message({
      id: 'mem-user',
      role: 'user',
      content: 'Remember that I usually buy breakfast at coffee shops on weekdays.',
      created_at: minutesAgo(4),
    }),
    message({
      id: 'mem-assistant',
      role: 'assistant',
      content: 'Got it. I will keep that in mind when reading your food spending.',
      created_at: minutesAgo(4),
      tool_calls: [{ id: 'call-remember', name: 'remember', arguments: { content: changes[0].content } }],
    }),
    message({
      id: 'mem-tool',
      role: 'tool',
      created_at: minutesAgo(4),
      tool_result: {
        tool_call_id: 'call-remember',
        name: 'remember',
        ok: true,
        data: { kind: 'memory', changes },
      },
    }),
  ]
}

export const memoryChanges = memoryConversation()[2].tool_result!.data as {
  kind: 'memory'
  changes: MemoryChange[]
}

export function attachmentsConversation(): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'att-1',
      role: 'user',
      content: 'Can you check this receipt against my transactions?',
      attachments: [
        { name: 'coffee-lab-receipt.pdf', kind: 'pdf', size: 184_320 },
        { name: 'receipt-photo.png', kind: 'image', size: 742_100 },
      ],
      created_at: minutesAgo(18),
    }),
    message({
      id: 'att-2',
      role: 'assistant',
      content:
        'The receipt from **Coffee Lab** is R$ 28.00 on 22 November. I found one matching transaction in **Dining** on your Nu account, so nothing is missing.',
      created_at: minutesAgo(18),
    }),
  ]
}

export function failedProposalConversation(): AgentMessage[] {
  const [user, assistant, tool] = proposalConversation()
  tool.tool_result = {
    ...tool.tool_result!,
    data: { kind: 'create_budget', error: 'Category not found' },
  }
  return [user, assistant, tool]
}

export function transactionProposalConversation(): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'tu-1',
      role: 'user',
      content: 'Add a note to the Coffee Lab charge on 22 November: meeting with Ana.',
      created_at: minutesAgo(9),
    }),
    message({
      id: 'tu-2',
      role: 'assistant',
      content: 'I can add that note to the Coffee Lab charge:',
      created_at: minutesAgo(9),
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
      role: 'tool',
      created_at: minutesAgo(9),
      tool_result: {
        tool_call_id: 'call-tx-update',
        name: 'securo__propose_update_transaction',
        ok: true,
        data: transactionUpdateProposal,
      },
    }),
  ]
}

export function liveUserTurn(content: string, assistant?: string): AgentMessage[] {
  resetOrdinal()
  const messages = [
    message({
      id: 'live-user',
      role: 'user',
      content,
      created_at: minutesAgo(0),
    }),
  ]
  if (assistant) {
    messages.push(
      message({
        id: 'live-assistant',
        role: 'assistant',
        content: assistant,
        created_at: minutesAgo(0),
      }),
    )
  }
  return messages
}

export function failedConversation(assistantText = 'The agent reached its tool-call limit. Try asking in smaller steps.'): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'f-1',
      role: 'user',
      content: 'Check every account, budget, goal and recurring payment and compare them.',
      created_at: minutesAgo(10),
    }),
    message({
      id: 'f-2',
      role: 'assistant',
      content: assistantText,
      created_at: minutesAgo(10),
    }),
  ]
}

/** A conversation with a tool call that failed, to show the error state in a tool group. */
export function toolFailureConversation(): AgentMessage[] {
  resetOrdinal()
  return [
    message({
      id: 'tf-1',
      role: 'user',
      content: 'What is my balance on the Nubank account?',
      created_at: minutesAgo(22),
    }),
    message({
      id: 'tf-2',
      role: 'assistant',
      content: 'I could not read that account right now, so I cannot give you a reliable balance.',
      created_at: minutesAgo(22),
      tool_calls: [
        { id: 'call-accounts', name: 'securo__list_accounts', arguments: { institution: 'Nubank' } },
        { id: 'call-balance', name: 'securo__get_account_balance', arguments: { account_id: 'acc-nu' } },
      ],
    }),
    message({
      id: 'tf-3',
      role: 'tool',
      created_at: minutesAgo(22),
      tool_result: {
        tool_call_id: 'call-accounts',
        name: 'securo__list_accounts',
        ok: true,
        data: { items: [{ id: 'acc-nu', name: 'Nubank', balance: 4820.15 }] },
      },
    }),
    message({
      id: 'tf-4',
      role: 'tool',
      created_at: minutesAgo(22),
      tool_result: {
        tool_call_id: 'call-balance',
        name: 'securo__get_account_balance',
        ok: false,
        data: { error: 'The bank connection is unavailable' },
      },
    }),
  ]
}
