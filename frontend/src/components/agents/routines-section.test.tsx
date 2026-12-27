import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/utils'
import type { AgentRoutine, RoutineRunSummary } from '@/lib/api'

const api = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), runNow: vi.fn(), runs: vi.fn(), run: vi.fn(),
}))
const role = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/lib/api', () => ({ agents: { routines: api } }))
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => role }))
vi.mock('@/hooks/use-timezone', () => ({ useEffectiveTimezone: () => 'America/Sao_Paulo' }))

import { RoutinesSection } from './routines-section'

const run = (over: Partial<RoutineRunSummary> = {}): RoutineRunSummary => ({
  id: 'run1', status: 'reported', trigger: 'schedule', report_title: 'Found a cheaper internet plan',
  error: null, reason: null, conversation_id: 'c1', created_at: '2026-12-03T12:00:00Z',
  started_at: '2026-12-03T12:00:00Z', finished_at: '2026-12-03T12:01:00Z', duration_ms: 60_000, proposal_count: 0,
  ...over,
})

const routine = (over: Partial<AgentRoutine> = {}): AgentRoutine => ({
  id: 'r1', agent_id: 'a1', name: 'Cheaper subscriptions', instructions: 'Search the web for cheaper plans.',
  kind: 'agent', trigger: { kind: 'schedule' }, approval: 'ask',
  schedule: { frequency: 'weekly', weekdays: [0], time: '09:00' }, notify: 'new', active: true, paused_reason: null,
  next_run_at: '2026-12-07T12:00:00Z', last_run_at: null, created_by: 'u1', mine: true, can_manage: true,
  last_run: null, ...over,
})

function render(path = '/agents/a1', onAsk = vi.fn()) {
  return { ...renderWithProviders(<RoutinesSection agentId="a1" onAsk={onAsk} />, { route: path }), onAsk }
}

describe('RoutinesSection', () => {
  beforeEach(() => {
    role.canWrite = true
    Object.values(api).forEach((fn) => fn.mockReset())
    api.list.mockResolvedValue([routine()])
    api.run.mockResolvedValue({
      id: 'run1', routine_id: 'r1', status: 'reported', trigger: 'schedule',
      report_title: 'Found a cheaper internet plan', report: 'Plan X costs **R$ 40 less**.',
      error: null, reason: null, conversation_id: 'c1', created_at: '2026-12-03T12:00:00Z',
      started_at: '2026-12-03T12:00:00Z', finished_at: '2026-12-03T12:01:00Z', duration_ms: 60_000,
      proposal_count: 0, proposals: [],
    })
  })

  it('lists routines compactly with links to the Routines workspace', async () => {
    api.list.mockResolvedValue([
      routine({ last_run: run() }),
      routine({
        id: 'r2', name: 'Tax check', active: false, paused_reason: 'creator_left',
        trigger: { kind: 'event', event: 'month_closed' }, schedule: null,
        instructions: 'Check the tax inbox.',
        last_run: run({ id: 'run2', status: 'silent', report_title: null, conversation_id: null }),
      }),
      routine({
        id: 'r3', name: 'Monthly review', trigger: { kind: 'manual' }, schedule: null,
        last_run: run({
          id: 'run3', status: 'failed', trigger: 'schedule', report_title: null, error: 'took too long',
          reason: 'timeout', conversation_id: null,
        }),
      }),
    ])
    render()
    const row = await screen.findByTestId('routine-r1')
    expect(row).toHaveTextContent('Cheaper subscriptions')
    expect(row).toHaveTextContent('Active')
    expect(row).toHaveTextContent(/Every week \(Mon\) at 09:00/)
    expect(row).toHaveTextContent('Search the web for cheaper plans.')
    expect(within(row).getByTestId('routine-last-run')).toHaveTextContent('Reported')
    expect(within(row).getByRole('link', { name: /Found a cheaper internet plan/ })).toHaveAttribute(
      'href',
      '/routines/r1/runs/run1',
    )
    expect(within(row).getByRole('link', { name: 'Cheaper subscriptions' })).toHaveAttribute('href', '/routines/r1')

    const paused = screen.getByTestId('routine-r2')
    expect(paused).toHaveTextContent('Paused')
    expect(paused).toHaveTextContent('Paused: who set it up left the workspace')
    expect(paused).toHaveTextContent('When a month closes')
    expect(within(paused).getByTestId('routine-last-run')).toHaveTextContent('Nothing new')

    const failed = screen.getByTestId('routine-r3')
    expect(failed).toHaveTextContent('Failed')
    expect(failed).toHaveTextContent('Manual only')
    expect(within(failed).getByTestId('routine-last-run')).toHaveTextContent('Took longer than 10 minutes')

    expect(screen.getByRole('link', { name: 'Open in Routines' })).toHaveAttribute('href', '/routines?agent=a1')
    expect(screen.getByRole('link', { name: 'New routine' })).toHaveAttribute('href', '/routines/new?agent=a1')
  })

  it('shows one quiet line with the workspace links when the agent has no routines', async () => {
    api.list.mockResolvedValue([])
    render()
    expect(await screen.findByText(/No routines yet/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in Routines' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New routine' })).toBeInTheDocument()
  })

  it('says the list could not load and retries', async () => {
    api.list.mockRejectedValue(new Error('500'))
    render()
    expect(await screen.findByText("Couldn't load the routines.", {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByText(/No routines yet/)).not.toBeInTheDocument()
    api.list.mockResolvedValue([routine()])
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('routine-r1')).toBeInTheDocument()
  })

  it('lets someone who cannot change routines only open the workspace view', async () => {
    role.canWrite = false
    api.list.mockResolvedValue([routine({ can_manage: false, mine: false })])
    render()
    await screen.findByTestId('routine-r1')
    expect(screen.getByRole('link', { name: 'Open in Routines' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'New routine' })).not.toBeInTheDocument()
  })

  it('keeps the old report deep link working and asks about it in a thread', async () => {
    const { onAsk } = render('/agents/a1?tab=routines&run=run1')
    const dialog = await screen.findByTestId('routine-report')
    expect(await within(dialog).findByText('Found a cheaper internet plan')).toBeInTheDocument()
    expect(await within(dialog).findByText('R$ 40 less')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask about this' }))
    await waitFor(() => expect(onAsk).toHaveBeenCalledWith('c1'))
  })
})
