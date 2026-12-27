import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/utils'

const { tools, setTools } = vi.hoisted(() => ({ tools: vi.fn(), setTools: vi.fn() }))
const role = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/lib/api', () => ({ agents: { tools, setTools } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => role }))

import { ToolsSection } from './tools-section'

const handle = (name: string, enabled: boolean, over: Record<string, unknown> = {}) => ({
  server: 'securo',
  name,
  description: '',
  is_proposal: false,
  enabled,
  ...over,
})

describe('ToolsSection', () => {
  beforeEach(() => {
    role.canWrite = true
    tools.mockReset()
    setTools.mockReset().mockResolvedValue(undefined)
  })

  it('shows how many tools are enabled and enables the rest in one click', async () => {
    tools.mockResolvedValue({
      servers: [{ name: 'securo' }],
      tools: [handle('list_accounts', true), handle('list_budgets', false), handle('delete_rule', false)],
    })
    renderWithProviders(<ToolsSection agentId="a1" />)

    expect(await screen.findByTestId('tools-enabled-count')).toHaveTextContent('1 of 3 enabled')

    fireEvent.click(screen.getByRole('button', { name: 'Enable all' }))
    expect(screen.getByTestId('tools-enabled-count')).toHaveTextContent('3 of 3 enabled')
    expect(screen.queryByRole('button', { name: 'Enable all' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(setTools).toHaveBeenCalled())
    expect(setTools.mock.calls[0][1]).toEqual([
      { server: 'securo', tool_name: 'list_accounts', enabled: true },
      { server: 'securo', tool_name: 'list_budgets', enabled: true },
      { server: 'securo', tool_name: 'delete_rule', enabled: true },
    ])
  })

  it('says which servers did not answer, and links to where they are managed', async () => {
    tools.mockResolvedValue({
      servers: [{ name: 'securo' }, { name: 'firecrawl' }],
      tools: [handle('list_accounts', true)],
      unreachable: ['firecrawl'],
    })
    renderWithProviders(<ToolsSection agentId="a1" />)
    expect(await screen.findByTestId('tools-unreachable')).toHaveTextContent('firecrawl')
    expect(screen.getByRole('link', { name: 'Manage MCP servers' })).toHaveAttribute(
      'href',
      '/agents/providers#mcp-servers',
    )
  })

  it('groups tools by server, shows human names, ids and the Proposal tag, and filters them', async () => {
    tools.mockResolvedValue({
      servers: [{ name: 'securo' }, { name: 'household' }],
      tools: [
        handle('list_budgets', true, { description: 'Budget limits and spending against them' }),
        handle('propose_create_budget', true, {
          is_proposal: true,
          description: 'Drafts a budget for your approval',
        }),
        handle('shared_expenses', false, {
          server: 'household',
          description: 'Shared expenses and who owes what',
        }),
      ],
    })
    renderWithProviders(<ToolsSection agentId="a1" />)

    expect(await screen.findByRole('heading', { name: 'Built-in Securo MCP' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Household' })).toBeInTheDocument()
    expect(screen.getByText('List budgets')).toBeInTheDocument()
    expect(screen.getByText('list_budgets')).toBeInTheDocument()
    expect(screen.getByText('Proposal')).toBeInTheDocument()
    expect(screen.getByText('Drafts a budget for your approval')).toBeInTheDocument()

    const filter = screen.getByRole('textbox', { name: 'Filter tools' })
    fireEvent.change(filter, { target: { value: 'budget' } })
    expect(screen.getByText('List budgets')).toBeInTheDocument()
    expect(screen.queryByText('Shared expenses')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Household' })).not.toBeInTheDocument()

    fireEvent.change(filter, { target: { value: 'nothing-matches' } })
    expect(screen.getByText('No tools match this filter.')).toBeInTheDocument()
  })

  it('turns everything off, resets unsaved choices and keeps Save disabled until something changes', async () => {
    tools.mockResolvedValue({
      servers: [{ name: 'securo' }],
      tools: [handle('list_accounts', true), handle('list_budgets', false)],
    })
    renderWithProviders(<ToolsSection agentId="a1" />)

    const save = await screen.findByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Disable all' }))
    expect(screen.getByTestId('tools-enabled-count')).toHaveTextContent('0 of 2 enabled')
    expect(save).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.getByTestId('tools-enabled-count')).toHaveTextContent('1 of 2 enabled')
    expect(save).toBeDisabled()
  })

  it('hides the count when no tools were discovered and links to connect a server', async () => {
    tools.mockResolvedValue({ servers: [], tools: [] })
    renderWithProviders(<ToolsSection agentId="a1" />)

    expect(await screen.findByText(/No tools discovered/)).toBeInTheDocument()
    expect(screen.queryByTestId('tools-enabled-count')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Manage MCP servers' })).toHaveAttribute(
      'href',
      '/agents/providers#mcp-servers',
    )
  })

  it('lets a viewer look and filter without switching or saving', async () => {
    role.canWrite = false
    tools.mockResolvedValue({
      servers: [{ name: 'securo' }],
      tools: [handle('list_accounts', true), handle('list_budgets', false)],
    })
    renderWithProviders(<ToolsSection agentId="a1" />)

    expect(await screen.findByText('List accounts')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Filter tools' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'List accounts' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Enable all' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Disable all' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument()
  })

  it('says the tools could not load, apart from an empty list, and retries', async () => {
    tools.mockRejectedValueOnce(new Error('down'))
    renderWithProviders(<ToolsSection agentId="a1" />)
    expect(await screen.findByText("Couldn't load the tools.")).toBeInTheDocument()
    expect(screen.queryByText(/No tools discovered/)).not.toBeInTheDocument()
    tools.mockResolvedValue({
      servers: [{ name: 'securo' }],
      tools: [handle('list_accounts', true)],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('List accounts')).toBeInTheDocument()
  })
})
