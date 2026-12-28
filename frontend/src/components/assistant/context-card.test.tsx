import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, AgentRunNow } from '@/lib/api'
import { renderWithProviders } from '@/test/utils'
import { ContextCard, type ContextCardProps } from './context-card'

const agent: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: null,
  system_prompt: '',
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
  is_default: true,
  is_archived: false,
  conversation_count: 0,
  knowledge_count: 0,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}

function renderCard(overrides: Partial<ContextCardProps> = {}) {
  const props: ContextCardProps = {
    agent,
    providerLabel: 'OpenAI',
    modelLabel: 'gpt-4.1-mini',
    knowledgeCount: 2,
    memoryCount: 1,
    toolsEnabled: 11,
    routinesCount: 2,
    locale: 'en-GB',
    ...overrides,
  }
  return renderWithProviders(<ContextCard {...props} />)
}

describe('ContextCard', () => {
  it('shows the agent, default tag, provider and settings link', () => {
    renderCard()
    expect(screen.getByTestId('assistant-context-card')).toBeInTheDocument()
    expect(screen.getByText('Finance assistant')).toBeInTheDocument()
    expect(screen.getByText('Default')).toBeInTheDocument()
    expect(screen.getByText('Default agent · OpenAI')).toBeInTheDocument()
    expect(screen.getByTestId('context-agent-settings')).toHaveAttribute('href', '/agents/agent-finance')
  })

  it('shows the thread facts, context counts and usage progress', () => {
    renderCard({
      startedAt: '2026-12-26T21:14:00Z',
      lastAnswer: { seconds: 12, steps: 3 },
      quota: {
        enforced: true,
        info_url: null,
        above: false,
        effective_at: null,
        in_effect: false,
        sync_paused: false,
        counters: [{ counter: 'max_assistant_messages_per_month', current: 18, maximum: 50, excess: 0 }],
      },
    })
    expect(screen.getByText('This thread')).toBeInTheDocument()
    expect(screen.getByText('12s · 3 steps')).toBeInTheDocument()
    expect(screen.getByText('gpt-4.1-mini')).toBeInTheDocument()
    expect(screen.getByText('2 files')).toBeInTheDocument()
    expect(screen.getByText('1 note')).toBeInTheDocument()
    expect(screen.getByText('None')).toBeInTheDocument()
    expect(screen.getByText('18 of 50 messages')).toBeInTheDocument()
    expect(screen.getByText(/Resets/)).toBeInTheDocument()
  })

  it('shows Waiting for you only with an unresolved proposal and focuses it when clicked', () => {
    const onFocusProposal = vi.fn()
    renderCard({
      pendingProposal: { title: 'Create budget proposal', detail: 'Dining · R$ 900,00' },
      onFocusProposal,
    })
    const waiting = screen.getByTestId('context-waiting')
    expect(waiting).toHaveTextContent('Create budget proposal')
    expect(waiting).toHaveTextContent('Dining · R$ 900,00')
    expect(screen.getByText('One decision is waiting in the thread.')).toBeInTheDocument()
    fireEvent.click(waiting)
    expect(onFocusProposal).toHaveBeenCalled()
  })

  it('reports an applied, dismissed or undone resolution and no longer waits', () => {
    const { unmount } = renderCard({ latestResolution: { status: 'applied', detail: 'Dining · R$ 900,00' } })
    expect(screen.queryByTestId('context-waiting')).not.toBeInTheDocument()
    expect(screen.getByTestId('context-resolution')).toHaveTextContent('Change applied')
    expect(screen.getByText('The change was applied.')).toBeInTheDocument()
    unmount()

    const dismissed = renderCard({ latestResolution: { status: 'dismissed' } })
    expect(screen.getByTestId('context-resolution')).toHaveTextContent('Dismissed')
    expect(screen.getByText('No changes were made.')).toBeInTheDocument()
    dismissed.unmount()

    renderCard({ latestResolution: { status: 'undone', detail: 'Dining · R$ 900,00' } })
    expect(screen.getByTestId('context-resolution')).toHaveTextContent('Undone')
    expect(screen.getByText('Changes reversed')).toBeInTheDocument()
  })

  it('renders the new-thread variant with what the agent can use, or the quiet not-set-up line', () => {
    const { unmount } = renderCard({ newThread: true })
    expect(screen.getByText('This agent can use')).toBeInTheDocument()
    expect(screen.getByText('11 enabled')).toBeInTheDocument()
    expect(screen.getByText('2 routines')).toBeInTheDocument()
    expect(screen.getByText('Every thread keeps its own work, proposals and answers.')).toBeInTheDocument()
    unmount()

    renderCard({ newThread: true, knowledgeCount: 0, memoryCount: 0, toolsEnabled: 0, routinesCount: 0 })
    expect(screen.getByTestId('context-not-set-up')).toHaveTextContent('Not set up:')
    expect(screen.getByRole('link', { name: 'Knowledge' })).toHaveAttribute('href', '/agents/agent-finance?tab=knowledge')
    expect(screen.getByRole('link', { name: 'Routines' })).toHaveAttribute('href', '/agents/agent-finance?tab=routines')
    expect(screen.getByRole('link', { name: 'Set up' })).toHaveAttribute('href', '/agents/agent-finance?tab=profile')
  })

  it('shows the persisted page context label, or None when the thread has none', () => {
    const labelled = renderCard({ pageContextLabel: 'Transactions · Dec 2026' })
    expect(screen.getByTestId('context-page-context')).toHaveTextContent('Transactions · Dec 2026')
    labelled.unmount()

    renderCard({ pageContextLabel: null })
    expect(screen.getByTestId('context-page-context')).toHaveTextContent('None')
  })

  it('links a managed assistant knowledge and memory to the dedicated page', () => {
    const managed = { ...agent, id: 'agent-managed', is_managed: true, is_default: false }
    renderCard({
      agent: managed,
      knowledgeCount: 0,
      memoryCount: 0,
      toolsEnabled: 1,
      routinesCount: 1,
    })
    expect(screen.getByRole('link', { name: 'Knowledge' })).toHaveAttribute(
      'href',
      '/assistant/knowledge',
    )
    expect(screen.getByRole('link', { name: 'Memory' })).toHaveAttribute(
      'href',
      '/assistant/knowledge',
    )
  })

  it('adds a quiet read-only note for a viewer', () => {
    renderCard({ readOnly: true })
    expect(screen.getByTestId('context-read-only')).toHaveTextContent(
      'Read only: the assistant can answer questions but cannot change your data.',
    )
  })

  it('shows current work while a run is going', () => {
    const activeRun: AgentRunNow = {
      run_id: 'run-1',
      conversation_id: 'conv-1',
      agent_id: agent.id,
      label: 'Dining out',
      activity: 'tool:securo__list_transactions',
      started_at: Math.floor(Date.now() / 1000) - 12,
    }
    renderCard({
      activeRun,
      activeStepLabel: 'Checking recurring charges',
      activeStepsDone: 3,
      activeStepsTotal: 4,
      status: { tone: 'run', label: 'Working · 0:12' },
    })
    expect(screen.getByTestId('context-work-current')).toHaveTextContent('Checking recurring charges')
    expect(screen.getByText('3 of 4 done')).toBeInTheDocument()
    expect(screen.getByText('Runs in background')).toBeInTheDocument()
    expect(screen.getByTestId('context-work-current')).toHaveTextContent(/0:1[23]/)
  })
})
