import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, AgentMessage } from '@/lib/api'
import { renderWithProviders } from '@/test/utils'
import { ThreadTimeline } from './thread-timeline'
import type { DraftReply, StoppedInfo } from './use-assistant-chat'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

vi.mock('@/components/agents/proposal-card', () => ({
  ProposalCard: ({
    toolCallId,
    data,
    conversationId,
    showRaw,
    onResolved,
    onAskAgain,
    readOnly,
  }: {
    toolCallId: string
    data: { kind?: string }
    conversationId?: string
    showRaw?: boolean
    onResolved?: (status: 'applied' | 'dismissed', ref?: string) => void
    onAskAgain?: (prompt: string) => void
    readOnly?: boolean
  }) => (
    <div
      data-testid="proposal-card"
      data-tool-call-id={toolCallId}
      data-conversation={conversationId ?? ''}
      data-show-raw={String(showRaw)}
      data-read-only={String(readOnly)}
    >
      <span>{data.kind}</span>
      <button type="button" onClick={() => onResolved?.('applied', 'ref-1')}>
        resolve
      </button>
      <button type="button" onClick={() => onAskAgain?.('Ask for a different amount')}>
        ask again
      </button>
    </div>
  ),
}))

const agent: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: null,
  system_prompt: '',
  icon: 'sparkles',
  color: '#6366F1',
  connection_id: null,
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.3,
  extra: {},
  auto_context: true,
  is_default: true,
  is_archived: false,
  conversation_count: 0,
  knowledge_count: 0,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}

let seq = 0
function message(over: Partial<AgentMessage> & { role: AgentMessage['role']; created_at: string }): AgentMessage {
  seq += 1
  return {
    id: `m-${seq}`,
    ordinal: seq,
    content: null,
    tool_calls: null,
    tool_result: null,
    citations: null,
    attachments: null,
    input_tokens: null,
    output_tokens: null,
    ...over,
  }
}

const t0 = '2026-12-26T12:00:00.000Z'
const at = (seconds: number) => new Date(new Date(t0).getTime() + seconds * 1000).toISOString()

function historyWithWork(): AgentMessage[] {
  seq = 0
  return [
    message({ role: 'user', content: 'How much did I spend on dining out in November?', created_at: t0 }),
    message({
      role: 'assistant',
      content: 'Let me check.',
      created_at: t0,
      tool_calls: [
        { id: 'call-1', name: 'securo__list_transactions', arguments: {} },
        { id: 'call-2', name: 'securo__get_budget_vs_actual', arguments: {} },
        { id: 'call-3', name: 'securo__list_categories', arguments: {} },
      ],
    }),
    message({ role: 'tool', created_at: at(4), tool_result: { tool_call_id: 'call-1', name: 'securo__list_transactions', ok: true, data: {} } }),
    message({ role: 'tool', created_at: at(7), tool_result: { tool_call_id: 'call-2', name: 'securo__get_budget_vs_actual', ok: true, data: {} } }),
    message({ role: 'tool', created_at: at(9), tool_result: { tool_call_id: 'call-3', name: 'securo__list_categories', ok: true, data: {} } }),
    message({
      role: 'assistant',
      content: 'You spent **R$ 842,30** on dining out in November.',
      created_at: at(12),
    }),
  ]
}

function setupHistory(overrides: Partial<Parameters<typeof ThreadTimeline>[0]> = {}) {
  const props: Parameters<typeof ThreadTimeline>[0] = {
    agent,
    conversationId: 'conv-1',
    history: [],
    locale: 'en-US',
    ...overrides,
  }
  return { ...renderWithProviders(<ThreadTimeline {...props} />), props }
}

describe('ThreadTimeline', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('folds the real work into “Worked for 12s · 3 steps” and expands its steps', () => {
    setupHistory({ history: historyWithWork() })
    const fold = screen.getByRole('button', { name: 'Worked for 12s, 3 steps' })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('work-steps')).not.toBeInTheDocument()
    fireEvent.click(fold)
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    const steps = screen.getByTestId('work-steps')
    expect(within(steps).getByText('Looking through your transactions…')).toBeInTheDocument()
    expect(within(steps).getByText('Checking your budgets…')).toBeInTheDocument()
    expect(within(steps).getByText('Checking your categories…')).toBeInTheDocument()
    // Durations come from the message timestamps (call at 0s to result at 4s).
    expect(within(steps).getByText('4s')).toBeInTheDocument()
  })

  it('renders the answer as prose in the lane, not a bubble, and copies it', async () => {
    setupHistory({ history: historyWithWork() })
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    expect(screen.getByText('R$ 842,30').tagName).toBe('STRONG')
    // The assistant answer has no bubble background; only the user turn does.
    expect(screen.getByTestId('user-turn').querySelector('.bg-secondary')).not.toBeNull()
    fireEvent.click(screen.getByTestId('copy-answer'))
    expect(writeText).toHaveBeenCalledWith('You spent **R$ 842,30** on dining out in November.')
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Answer copied'))
  })

  it('aligns the user bubble logically and keeps English text auto-directed for RTL', () => {
    setupHistory({
      history: [
        message({
          role: 'user',
          content: 'How much did I spend? (November)',
          created_at: t0,
          attachments: [{ name: 'receipt.pdf', kind: 'pdf', size: 2048 }],
        }),
      ],
    })
    const row = screen.getByTestId('user-turn')
    expect(row).toHaveClass('justify-end')
    const bubble = row.firstElementChild as HTMLElement
    expect(bubble).toHaveClass('ms-auto', 'rounded-ee-[5px]', 'max-w-[80%]')
    const text = screen.getByText('How much did I spend? (November)')
    expect(text).toHaveAttribute('dir', 'auto')
    expect(screen.getByText('receipt.pdf')).toBeInTheDocument()
  })

  it('renders a proposal beside the prose with its thread and callbacks', () => {
    seq = 0
    const onResolved = vi.fn()
    const onAskAgain = vi.fn()
    setupHistory({
      history: [
        message({ role: 'user', content: 'Set a dining budget.', created_at: t0 }),
        message({
          role: 'assistant',
          content: 'I can set that up.',
          created_at: t0,
          tool_calls: [{ id: 'call-budget', name: 'securo__propose_create_budget', arguments: {} }],
        }),
        message({
          role: 'tool',
          created_at: at(7),
          tool_result: {
            tool_call_id: 'call-budget',
            name: 'securo__propose_create_budget',
            ok: true,
            data: { kind: 'create_budget', proposed: { category_name: 'Dining', amount: 900, currency: 'BRL' } },
          },
        }),
      ],
      onResolved,
      onAskAgain,
      showRaw: false,
    })
    const card = screen.getByTestId('proposal-card')
    expect(card).toHaveAttribute('data-tool-call-id', 'call-budget')
    expect(card).toHaveAttribute('data-conversation', 'conv-1')
    expect(card).toHaveAttribute('data-show-raw', 'false')
    fireEvent.click(within(card).getByRole('button', { name: 'resolve' }))
    expect(onResolved).toHaveBeenCalledWith('applied', 'ref-1')
    fireEvent.click(within(card).getByRole('button', { name: 'ask again' }))
    expect(onAskAgain).toHaveBeenCalledWith('Ask for a different amount')
  })

  it('passes readOnly through to proposal cards', () => {
    seq = 0
    setupHistory({
      readOnly: true,
      history: [
        message({ role: 'user', content: 'Set a dining budget.', created_at: t0 }),
        message({
          role: 'assistant',
          content: 'I can set that up.',
          created_at: t0,
          tool_calls: [{ id: 'call-budget', name: 'securo__propose_create_budget', arguments: {} }],
        }),
        message({
          role: 'tool',
          created_at: at(7),
          tool_result: {
            tool_call_id: 'call-budget',
            name: 'securo__propose_create_budget',
            ok: true,
            data: { kind: 'create_budget', proposed: { category_name: 'Dining', amount: 900, currency: 'BRL' } },
          },
        }),
      ],
    })
    expect(screen.getByTestId('proposal-card')).toHaveAttribute('data-read-only', 'true')
  })

  it('uses the persisted turn duration even when timestamps are equal', () => {
    const history = historyWithWork().map((item) => ({ ...item, created_at: t0 }))
    history[0] = { ...history[0], turn_duration_ms: 45_000 }
    setupHistory({ history })
    expect(screen.getByRole('button', { name: 'Worked for 45s, 3 steps' })).toBeInTheDocument()
  })

  it('reopens a persisted stopped turn with its fold, partial prose and quiet body', () => {
    seq = 0
    setupHistory({
      history: [
        message({
          role: 'user',
          content: 'Where did my money go?',
          created_at: t0,
          turn_duration_ms: 12_300,
          turn_stopped: true,
        }),
        message({
          role: 'assistant',
          content: 'Here is what I found so far.',
          created_at: t0,
          tool_calls: [{ id: 'call-1', name: 'securo__list_transactions', arguments: {} }],
        }),
        message({
          role: 'tool',
          created_at: t0,
          tool_result: { tool_call_id: 'call-1', name: 'securo__list_transactions', ok: true, data: {} },
        }),
      ],
    })
    expect(screen.getByText('Stopped after 0:12')).toBeInTheDocument()
    expect(screen.getByText('Here is what I found so far.')).toBeInTheDocument()
    expect(screen.getByText(/Stopped before the summary was ready/)).toBeInTheDocument()
    expect(screen.queryByText(/Worked for/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('copy-answer')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('stopped-turn')).toHaveLength(1)
  })

  it('renders a persisted stopped turn with no assistant text as stopped, not empty completed work', () => {
    seq = 0
    setupHistory({
      history: [
        message({
          role: 'user',
          content: 'Where did my money go?',
          created_at: t0,
          turn_duration_ms: 12_000,
          turn_stopped: true,
        }),
      ],
    })
    expect(screen.getByText('Stopped after 0:12')).toBeInTheDocument()
    expect(screen.getByText(/Stopped before the summary was ready/)).toBeInTheDocument()
    expect(screen.queryByTestId('assistant-turn')).not.toBeInTheDocument()
    expect(screen.queryByText(/Worked/)).not.toBeInTheDocument()
  })

  it('falls back to timestamps when persisted turn fields are null', () => {
    const history = historyWithWork()
    history[0] = { ...history[0], turn_duration_ms: null, turn_stopped: null }
    setupHistory({ history })
    expect(screen.getByText('Worked for 12s')).toBeInTheDocument()
    expect(screen.queryByTestId('stopped-turn')).not.toBeInTheDocument()
  })

  it('shows localized token usage for a completed turn with its styled hint', async () => {
    seq = 0
    const { user } = setupHistory({
      history: [
        message({ role: 'user', content: 'How much did I spend?', created_at: t0 }),
        message({
          role: 'assistant',
          content: 'You spent **R$ 842,30**.',
          created_at: t0,
          input_tokens: 1234,
          output_tokens: 312,
        }),
      ],
    })
    const usage = screen.getByTestId('turn-token-usage')
    expect(usage).toHaveTextContent('1,234 in · 312 out')
    await user.hover(usage)
    expect(
      await screen.findByText('Tokens used by this answer: 1,234 input and 312 output.'),
    ).toBeInTheDocument()
  })

  it('sums token counts across the assistant messages of one turn', () => {
    seq = 0
    setupHistory({
      history: [
        message({ role: 'user', content: 'Compare the months.', created_at: t0 }),
        message({
          role: 'assistant',
          content: 'Checking October.',
          created_at: t0,
          input_tokens: 1000,
          output_tokens: 100,
        }),
        message({
          role: 'assistant',
          content: 'Here is the comparison.',
          created_at: at(5),
          input_tokens: 500,
          output_tokens: 250,
        }),
      ],
    })
    expect(screen.getByTestId('turn-token-usage')).toHaveTextContent('1,500 in · 350 out')
  })

  it('shows the token side that exists when only one count is present', async () => {
    seq = 0
    const inputOnly = setupHistory({
      history: [
        message({ role: 'user', content: 'Only input?', created_at: t0 }),
        message({ role: 'assistant', content: 'Answer.', created_at: t0, input_tokens: 1200 }),
      ],
    })
    const usage = screen.getByTestId('turn-token-usage')
    expect(usage).toHaveTextContent('1,200 in')
    await inputOnly.user.hover(usage)
    expect(
      await screen.findByText('Tokens used by this answer: 1,200 input.'),
    ).toBeInTheDocument()
    inputOnly.unmount()

    seq = 0
    setupHistory({
      history: [
        message({ role: 'user', content: 'Only output?', created_at: t0 }),
        message({ role: 'assistant', content: 'Answer.', created_at: t0, output_tokens: 300 }),
      ],
    })
    expect(screen.getByTestId('turn-token-usage')).toHaveTextContent('300 out')
  })

  it('hides the token hint when the turn has no token counts', () => {
    setupHistory({ history: historyWithWork() })
    expect(screen.queryByTestId('turn-token-usage')).not.toBeInTheDocument()
  })

  it('keeps the token hint beside Copy answer in the turn actions row', () => {
    seq = 0
    setupHistory({
      history: [
        message({ role: 'user', content: 'How much did I spend?', created_at: t0 }),
        message({
          role: 'assistant',
          content: 'You spent **R$ 842,30**.',
          created_at: t0,
          input_tokens: 1234,
          output_tokens: 312,
        }),
      ],
    })
    const actions = screen.getByTestId('turn-actions')
    expect(actions).toHaveClass('flex', 'items-center')
    const copy = within(actions).getByTestId('copy-answer')
    const usage = within(actions).getByTestId('turn-token-usage')
    expect(copy.compareDocumentPosition(usage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows live work with elapsed time, done and current steps, Stop and the answer skeleton', () => {
    const onStop = vi.fn()
    const draft: DraftReply = {
      id: 'draft-1',
      pending: true,
      rounds: [
        {
          key: 'r1',
          text: '',
          tools: [
            { key: 't1', name: 'securo__list_transactions', args: {}, result: { ok: true, data: {} } },
            { key: 't2', name: 'securo__list_budgets', args: {}, result: null },
          ],
        },
      ],
    }
    setupHistory({
      draft,
      streaming: true,
      startedAtMs: Date.now() - 5000,
      onStop,
      canStop: true,
    })
    expect(screen.getByTestId('work-live')).toHaveTextContent('Working for 0:05')
    const steps = screen.getByTestId('work-live-steps')
    expect(within(steps).getByText('Looking through your transactions…')).toBeInTheDocument()
    expect(within(steps).getByText('Checking your budgets…')).toBeInTheDocument()
    expect(within(steps).getByText('Checking your budgets…').parentElement).toHaveClass('text-sky-700')
    expect(screen.getByTestId('work-pending-answer')).toHaveTextContent('The summary will appear here when it finishes.')
    fireEvent.click(screen.getByRole('button', { name: 'Stop this work' }))
    expect(onStop).toHaveBeenCalled()
  })

  it('renders the stopped transcript with its elapsed clock and a quiet body', () => {
    const stopped: StoppedInfo = { seconds: 12, steps: ['securo__list_transactions', 'securo__list_budgets'] }
    setupHistory({ stopped, history: [message({ role: 'user', content: 'Where did it go?', created_at: t0 })] })
    expect(screen.getByText('Stopped after 0:12')).toBeInTheDocument()
    expect(screen.getByText('2 steps')).toBeInTheDocument()
    expect(screen.getByText(/Stopped before the summary was ready/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows an error inside the draft and a retry when the thread fails to load', () => {
    const onRetry = vi.fn()
    const first = setupHistory({ draft: { id: 'draft-1', pending: false, rounds: [], error: 'Maximum steps reached.' } })
    expect(screen.getByTestId('draft-error')).toHaveTextContent('Maximum steps reached.')
    first.unmount()

    const second = setupHistory({ loadingFailed: true, onRetry })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
    second.unmount()
  })
})
