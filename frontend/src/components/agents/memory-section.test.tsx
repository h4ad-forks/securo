import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/utils'
import type { AgentMemoryList } from '@/lib/api'

const memory = vi.hoisted(() => ({ list: vi.fn(), add: vi.fn(), edit: vi.fn(), remove: vi.fn() }))
const update = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ agents: { memory, update } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { MemorySection } from './memory-section'
import { MemoryReceipt } from './memory-receipt'
import { isMemoryResult } from '@/lib/agent-memory'

const list = (over: Partial<AgentMemoryList> = {}): AgentMemoryList => ({
  enabled: true,
  mine: [{ id: 'm1', scope: 'person', agent_only: false, content: 'Prefers short answers', source: 'agent', created_at: null, updated_at: null }],
  general: [{ id: 'g1', scope: 'general', agent_only: false, content: 'Home covers rent and bills', source: 'person', created_at: null, updated_at: null }],
  can_edit_general: true, mine_used: 1, general_used: 1, max_entries: 40, max_chars: 4000, ...over,
})

const entry = (id: string, content: string, over: Record<string, unknown> = {}) => (
  { id, scope: 'person' as const, agent_only: false, content, source: 'person' as const, created_at: null, updated_at: null, ...over }
)

describe('MemorySection', () => {
  beforeEach(() => {
    Object.values(memory).forEach((fn) => fn.mockReset())
    update.mockReset()
    memory.list.mockResolvedValue(list())
  })

  it('shows what it knows about you apart from what it knows in general, with a usage per kind', async () => {
    const { user } = renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    const mine = await screen.findByTestId('memory-person')
    expect(mine).toHaveTextContent('About you')
    expect(mine).toHaveTextContent('Prefers short answers')
    expect(screen.getByTestId('memory-usage-mine')).toHaveTextContent('1 of 40 entries')
    expect(screen.getByTestId('memory-usage-general')).toHaveTextContent('1 of 40 entries')
    const general = screen.getByTestId('memory-general')
    expect(general).toHaveTextContent('What it knows')
    expect(general).toHaveTextContent('Home covers rent and bills')
    expect(within(mine).getByRole('button', { name: 'All agents' })).toHaveTextContent('every agent')

    await user.click(screen.getByRole('combobox', { name: 'Memory scope' }))
    expect(await screen.findByRole('option', { name: 'General' })).toBeInTheDocument()
  })

  it('adds, edits and forgets entries, and shows the list as it stands after each', async () => {
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    const mine = await screen.findByTestId('memory-person')
    const factInput = screen.getByLabelText('Add a fact…')

    memory.add.mockImplementation(async () => {
      memory.list.mockResolvedValue(list({ mine: [entry('m1', 'Prefers short answers'), entry('m2', 'Has two kids')], mine_used: 2 }))
    })
    fireEvent.change(factInput, { target: { value: 'Has two kids' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await within(mine).findByText('Has two kids')).toBeInTheDocument()
    expect(factInput).toHaveValue('')
    expect(screen.getByTestId('memory-usage-mine')).toHaveTextContent('2 of 40 entries')
    expect(screen.getByTestId('memory-usage-general')).toHaveTextContent('1 of 40 entries')

    memory.edit.mockImplementation(async () => {
      memory.list.mockResolvedValue(list({ mine: [entry('m1', 'Prefers very short answers'), entry('m2', 'Has two kids')] }))
    })
    fireEvent.click(within(mine).getAllByRole('button', { name: 'Edit' })[0])
    fireEvent.change(within(mine).getByLabelText('Edit entry'), { target: { value: 'Prefers very short answers' } })
    fireEvent.click(within(mine).getByRole('button', { name: 'Save' }))
    expect(await within(mine).findByText('Prefers very short answers')).toBeInTheDocument()
    expect(memory.edit).toHaveBeenCalledWith('m1', { content: 'Prefers very short answers' })

    memory.remove.mockImplementation(async () => {
      memory.list.mockResolvedValue(list({ mine: [entry('m2', 'Has two kids')], mine_used: 1 }))
    })
    fireEvent.click(within(mine).getAllByRole('button', { name: 'Forget' })[0])
    await waitFor(() => expect(within(mine).queryByText('Prefers very short answers')).toBeNull())
    expect(screen.getByTestId('memory-usage-mine')).toHaveTextContent('1 of 40 entries')
    expect(screen.getByTestId('memory-usage-general')).toHaveTextContent('1 of 40 entries')
  })

  it('keeps what was typed while an earlier entry was being saved', async () => {
    let finish: () => void = () => {}
    memory.add.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    await screen.findByTestId('memory-person')
    const input = screen.getByLabelText('Add a fact…')
    fireEvent.change(input, { target: { value: 'Has two kids' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.change(input, { target: { value: 'Lives in Lisbon' } })
    finish()
    await waitFor(() => expect(memory.add).toHaveBeenCalled())
    await waitFor(() => expect(input).toHaveValue('Lives in Lisbon'))
  })

  it('says when the memory could not be loaded, and tries again', async () => {
    memory.list.mockRejectedValueOnce(new Error('down')).mockResolvedValue(list())
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Prefers short answers')).toBeInTheDocument()
  })

  it('lets a look-only member keep their own entries but not teach everyone', async () => {
    memory.list.mockResolvedValue(list({ can_edit_general: false }))
    const { user } = renderWithProviders(<MemorySection agentId="a1" canEditAgent={false} />)
    const general = await screen.findByTestId('memory-general')
    expect(within(general).queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(within(general).queryByRole('button', { name: 'Forget' })).toBeNull()
    const mine = screen.getByTestId('memory-person')
    expect(within(mine).getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Remember across conversations' })).toBeDisabled()

    await user.click(screen.getByRole('combobox', { name: 'Memory scope' }))
    expect(await screen.findByRole('option', { name: 'General' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('switches memory off for the agent', async () => {
    update.mockImplementation(async () => { memory.list.mockResolvedValue(list({ enabled: false })) })
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    const toggle = await screen.findByRole('switch', { name: 'Remember across conversations' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(update).toHaveBeenCalledWith('a1', { memory_enabled: false })
    expect(screen.getByText(/Memory is off/)).toBeInTheDocument()
  })

  it('replaces both lists with one quiet line and keeps the add form when there are no entries', async () => {
    memory.list.mockResolvedValue(list({ mine: [], general: [], mine_used: 0, general_used: 0 }))
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    expect(await screen.findByText(/No memories yet/)).toBeInTheDocument()
    expect(screen.queryByTestId('memory-person')).not.toBeInTheDocument()
    expect(screen.queryByTestId('memory-general')).not.toBeInTheDocument()
    expect(screen.getByTestId('memory-usage-mine')).toHaveTextContent('0 of 40 entries')
    expect(screen.getByTestId('memory-usage-general')).toHaveTextContent('0 of 40 entries')
    expect(screen.getByLabelText('Add a fact…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
  })

  it('adds a general fact from the same form when the scope is changed', async () => {
    memory.list.mockResolvedValue(list({ mine: [], general: [], mine_used: 0, general_used: 0 }))
    memory.add.mockResolvedValue(entry('g9', 'Shared budget rule', { scope: 'general' }))
    const { user } = renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    await screen.findByText(/No memories yet/)
    fireEvent.change(screen.getByLabelText('Add a fact…'), { target: { value: 'Shared budget rule' } })
    await user.click(screen.getByRole('combobox', { name: 'Memory scope' }))
    await user.click(await screen.findByRole('option', { name: 'General' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(memory.add).toHaveBeenCalledWith('a1', 'general', 'Shared budget rule', false))
  })
})

describe('MemoryReceipt', () => {
  beforeEach(() => Object.values(memory).forEach((fn) => fn.mockReset()))

  it('recognises a remember result, with or without the server prefix', () => {
    expect(isMemoryResult('remember', { kind: 'memory', changes: [] })).toBe(true)
    expect(isMemoryResult('securo__list_accounts', { kind: 'memory', changes: [] })).toBe(false)
    expect(isMemoryResult('remember', { error: 'Not saved' })).toBe(false)
    expect(isMemoryResult('notes__remember', { kind: 'memory', changes: [] })).toBe(false)
  })

  it('says what was saved and undoes it, last change first', async () => {
    memory.remove.mockResolvedValue(undefined)
    memory.edit.mockResolvedValue({})
    memory.add.mockResolvedValue({})
    renderWithProviders(
      <MemoryReceipt agentId="a1" changes={[
        { op: 'add', scope: 'person', id: 'n1', content: 'Paid on the 5th' },
        { op: 'update', scope: 'person', id: 'm1', content: 'Prefers tables', previous: 'Prefers lists' },
        { op: 'remove', scope: 'general', id: 'g1', previous: 'Old fact' },
      ]} />,
    )
    const receipt = screen.getByTestId('memory-receipt')
    expect(receipt).toHaveTextContent('Remembered: Paid on the 5th')
    expect(receipt).toHaveTextContent('Updated: Prefers tables')
    expect(receipt).toHaveTextContent('Forgot: Old fact')
    expect(receipt).toHaveTextContent(/Forgot: Old fact\s*for everyone/)
    fireEvent.click(within(receipt).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(screen.getByText('Undone')).toBeInTheDocument())
    expect(memory.add).toHaveBeenCalledWith('a1', 'general', 'Old fact', undefined)
    expect(memory.edit).toHaveBeenCalledWith('m1', { content: 'Prefers lists', expected: 'Prefers tables' })
    expect(memory.remove).toHaveBeenCalledWith('n1')
    expect(memory.add.mock.invocationCallOrder[0]).toBeLessThan(memory.remove.mock.invocationCallOrder[0])
  })

  it('says when memory is full and nothing was saved', () => {
    renderWithProviders(<MemoryReceipt agentId="a1" changes={[]} full />)
    expect(screen.getByTestId('memory-receipt')).toHaveTextContent(/Memory is full/)
  })

  it('keeps the receipt but hides Undo for a reader', () => {
    renderWithProviders(
      <MemoryReceipt
        agentId="a1"
        readOnly
        changes={[{ op: 'add', scope: 'person', id: 'n1', content: 'Paid on the 5th' }]}
      />,
    )
    const receipt = screen.getByTestId('memory-receipt')
    expect(receipt).toHaveTextContent('Remembered: Paid on the 5th')
    expect(within(receipt).queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(memory.remove).not.toHaveBeenCalled()
  })

  it('treats an entry already gone as undone', async () => {
    memory.remove.mockRejectedValue({ response: { status: 404 } })
    renderWithProviders(
      <MemoryReceipt agentId="a1" changes={[{ op: 'add', scope: 'person', id: 'n1', content: 'Paid on the 5th' }]} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Undone')).toBeInTheDocument()
  })
})

describe('MemorySection agents', () => {
  beforeEach(() => {
    Object.values(memory).forEach((fn) => fn.mockReset())
    memory.list.mockResolvedValue(list())
  })

  it('shows which agents read an entry and moves it between all and this one', async () => {
    memory.edit.mockImplementation(async () => {
      memory.list.mockResolvedValue(list({ mine: [{ ...list().mine[0], agent_only: true }] }))
    })
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    const mine = await screen.findByTestId('memory-person')
    const toggle = within(mine).getByRole('button', { name: 'All agents' })
    expect(toggle).toHaveTextContent('every agent')
    fireEvent.click(toggle)
    expect(await within(mine).findByRole('button', { name: 'This agent' })).toHaveTextContent('this agent only')
    expect(memory.edit).toHaveBeenCalledWith('m1', { agent_only: true, agent_id: 'a1' })
  })

  it('adds an entry for this agent only', async () => {
    memory.add.mockImplementation(async () => {
      memory.list.mockResolvedValue(list({ mine: [...list().mine, {
        id: 'm9', scope: 'person', agent_only: true, content: 'Be blunt with me', source: 'person', created_at: null, updated_at: null,
      }], mine_used: 2 }))
    })
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    const mine = await screen.findByTestId('memory-person')
    fireEvent.change(screen.getByLabelText('Add a fact…'), { target: { value: 'Be blunt with me' } })
    fireEvent.click(screen.getByLabelText('Only this agent'))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const row = (await within(mine).findByText('Be blunt with me')).closest('li')!
    expect(within(row).getByRole('button', { name: 'This agent' })).toHaveTextContent('this agent only')
    expect(screen.getByLabelText('Only this agent')).not.toBeChecked()
    expect(memory.add).toHaveBeenCalledWith('a1', 'person', 'Be blunt with me', true)
  })

  it('keeps the choice of agents made for a draft typed while saving', async () => {
    let finish: () => void = () => {}
    memory.add.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    await screen.findByTestId('memory-person')
    const input = screen.getByLabelText('Add a fact…')
    fireEvent.change(input, { target: { value: 'Has two kids' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.change(input, { target: { value: 'Be blunt with me' } })
    fireEvent.click(screen.getByLabelText('Only this agent'))
    finish()
    await waitFor(() => expect(memory.add).toHaveBeenCalled())
    await waitFor(() => expect(input).toHaveValue('Be blunt with me'))
    expect(screen.getByLabelText('Only this agent')).toBeChecked()
  })

  it('counts every agent\'s entries against the limit', async () => {
    memory.list.mockResolvedValue(list({ mine_used: 12, general_used: 3 }))
    renderWithProviders(<MemorySection agentId="a1" canEditAgent />)
    const usage = await screen.findByTestId('memory-usage')
    expect(within(usage).getByTestId('memory-usage-mine')).toHaveTextContent('12 of 40 entries')
    expect(within(usage).getByTestId('memory-usage-general')).toHaveTextContent('3 of 40 entries')
    expect(usage).not.toHaveTextContent('15 of 40')
  })

  it('leaves an entry edited since alone and says so', async () => {
    const { toast } = await import('sonner')
    memory.edit.mockRejectedValue({ response: { status: 409 } })
    renderWithProviders(
      <MemoryReceipt agentId="a1" changes={[{ op: 'update', scope: 'person', id: 'm1', content: 'Prefers tables', previous: 'Prefers lists' }]} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not undone: you changed that entry since.'))
  })
})
