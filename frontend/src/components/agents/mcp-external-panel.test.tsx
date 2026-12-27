import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/utils'

const api = vi.hoisted(() => ({
  info: vi.fn(),
  mcpTokens: { create: vi.fn() },
}))
vi.mock('@/lib/api', () => ({ agents: api }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { McpExternalPanel } from './mcp-external-panel'

const info = {
  enabled: true,
  providers: ['openai'],
  embedding_dim: 512,
  default_top_n: 5,
  default_similarity_threshold: 0.75,
  extra_mcp_servers_configured: false,
  mcp_external_ttl_days: 30,
  external_mcp_url: 'https://finance.example/mcp',
}

let writeText: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  writeText = vi.fn().mockResolvedValue(undefined)
  api.info.mockResolvedValue(info)
  api.mcpTokens.create.mockResolvedValue({
    token: 'secret-token-123',
    expires_in_seconds: 30 * 86400,
    expires_in_days: 30,
  })
})

describe('McpExternalPanel', () => {
  it('shows the endpoint, copies it, and keeps the token masked after generating it', async () => {
    renderWithProviders(<McpExternalPanel />)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    expect(await screen.findByText('https://finance.example/mcp')).toBeInTheDocument()
    expect(screen.getByText('Tokens expire in 30 days and are scoped to your user.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Copy endpoint URL' }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('https://finance.example/mcp'))

    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }))
    expect(await screen.findByRole('button', { name: 'Copy token' })).toBeInTheDocument()
    expect(api.mcpTokens.create).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Shown once')).toBeInTheDocument()
    // The generated token stays out of the page; only the copy action holds it.
    expect(document.body.textContent).not.toContain('secret-token-123')

    fireEvent.click(screen.getByRole('button', { name: 'Copy token' }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('secret-token-123'))

    const setup = screen.getByText('Client setup').closest('details')
    expect(setup).toBeTruthy()
    expect(within(setup!).getByText(/The token is masked here/)).toBeInTheDocument()
    expect(setup!.textContent).not.toContain('secret-token-123')
    expect(setup!.textContent).toContain('•')

    const snippetButtons = within(setup!).getAllByRole('button', { name: 'Copy snippet' })
    fireEvent.click(snippetButtons[0])
    await waitFor(() => {
      const copied = writeText.mock.calls[writeText.mock.calls.length - 1][0] as string
      expect(copied).toContain('secret-token-123')
      expect(copied).toContain('https://finance.example/mcp')
    })
  })

  it('offers no token action to someone who cannot write', async () => {
    renderWithProviders(<McpExternalPanel canWrite={false} />)
    expect(await screen.findByText('https://finance.example/mcp')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy endpoint URL' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Generate token' })).not.toBeInTheDocument()
    expect(screen.getByText('A workspace editor or owner can generate a token.')).toBeInTheDocument()
  })

  it('shows a quiet unavailable message when the info request fails', async () => {
    api.info.mockRejectedValue(new Error('boom'))
    renderWithProviders(<McpExternalPanel />)
    expect(
      await screen.findByText("External access settings aren't available right now."),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
