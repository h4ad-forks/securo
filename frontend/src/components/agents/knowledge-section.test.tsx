import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/utils'
import type { KnowledgeDoc } from '@/lib/api'

const knowledge = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn(), pin: vi.fn(), remove: vi.fn() }))
const role = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/lib/api', () => ({ agents: { knowledge } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => role }))

import { KnowledgeSection } from './knowledge-section'

const doc = (over: Partial<KnowledgeDoc> = {}): KnowledgeDoc => ({
  id: 'd1',
  agent_id: 'a1',
  title: 'budget-method.pdf',
  source: null,
  mime: 'application/pdf',
  size_bytes: 188416,
  status: 'ready',
  error: null,
  chunk_count: 9,
  pinned: true,
  created_at: '2026-12-12T12:00:00Z',
  updated_at: '2026-12-12T12:00:00Z',
  ...over,
})

describe('KnowledgeSection', () => {
  beforeEach(() => {
    role.canWrite = true
    Object.values(knowledge).forEach((fn) => fn.mockReset())
    knowledge.list.mockResolvedValue({ items: [doc()], total: 1 })
    knowledge.pin.mockResolvedValue(doc({ pinned: false }))
    knowledge.remove.mockResolvedValue(undefined)
    knowledge.upload.mockResolvedValue(doc({ id: 'd2', title: 'notes.md', status: 'pending', pinned: false }))
  })

  it('lists files with status word, size, chunks, date and the Pinned tag', async () => {
    renderWithProviders(<KnowledgeSection agentId="a1" />)
    expect(await screen.findByRole('heading', { name: 'Knowledge base' })).toBeInTheDocument()
    const row = (await screen.findByText('budget-method.pdf')).closest('div')!.parentElement!.parentElement!
    expect(row).toHaveTextContent('Pinned')
    expect(row).toHaveTextContent('Ready')
    expect(row).toHaveTextContent('184 KB')
    expect(row).toHaveTextContent('9 chunks')
    expect(row).toHaveTextContent(/Added/)
    expect(within(row).getByRole('button', { name: 'Unpin budget-method.pdf' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(row).getByRole('button', { name: 'Remove budget-method.pdf' })).toBeInTheDocument()
  })

  it('unpins a file and removes another', async () => {
    renderWithProviders(<KnowledgeSection agentId="a1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Unpin budget-method.pdf' }))
    await waitFor(() => expect(knowledge.pin).toHaveBeenCalledWith('a1', 'd1', false))
    fireEvent.click(screen.getByRole('button', { name: 'Remove budget-method.pdf' }))
    await waitFor(() => expect(knowledge.remove).toHaveBeenCalledWith('a1', 'd1'))
  })

  it('uploads a chosen file and reports a failed upload detail', async () => {
    const { toast } = await import('sonner')
    renderWithProviders(<KnowledgeSection agentId="a1" />)
    await screen.findByText('budget-method.pdf')
    const input = screen.getByTestId('knowledge-upload-input') as HTMLInputElement
    const file = new File(['hello'], 'notes.md', { type: 'text/markdown' })
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() => expect(knowledge.upload).toHaveBeenCalledWith('a1', file, false))

    knowledge.upload.mockRejectedValue({ response: { data: { detail: 'File too large' } } })
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('File too large'))
  })

  it('shows pending and failed files with their state words', async () => {
    knowledge.list.mockResolvedValue({
      items: [
        doc({ id: 'd2', title: 'notes.md', status: 'processing', pinned: false, chunk_count: 0 }),
        doc({ id: 'd3', title: 'broken.pdf', status: 'failed', pinned: false, error: 'No readable text' }),
      ],
      total: 2,
    })
    renderWithProviders(<KnowledgeSection agentId="a1" />)
    expect(await screen.findByText('Processing')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pin notes.md' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('replaces the list with one quiet line while keeping Upload when there are no files', async () => {
    knowledge.list.mockResolvedValue({ items: [], total: 0 })
    renderWithProviders(<KnowledgeSection agentId="a1" />)
    expect(await screen.findByText(/No knowledge files yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument()
  })

  it('lets a viewer read the files without upload, pin or remove controls', async () => {
    role.canWrite = false
    renderWithProviders(<KnowledgeSection agentId="a1" />)
    expect(await screen.findByText('budget-method.pdf')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pin budget-method.pdf/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remove budget-method.pdf/ })).not.toBeInTheDocument()
  })
})
