import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import type { LlmConnection } from '@/lib/api'
import { ProviderRow, type ProviderUsage } from './provider-row'

const connection = (over: Partial<LlmConnection> = {}): LlmConnection => ({
  id: 'c1',
  name: 'OpenAI',
  kind: 'openai',
  base_url: null,
  default_model: 'gpt-4.1-mini',
  extra: {},
  is_default: false,
  has_api_key: true,
  last_test_ok: null,
  last_test_detail: null,
  last_tested_at: null,
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  ...over,
})

const usage = (names: string[] = []): ProviderUsage => ({ state: 'ready', names })

function renderRow(over: Partial<LlmConnection> = {}, props: Partial<Parameters<typeof ProviderRow>[0]> = {}) {
  return renderWithProviders(
    <ProviderRow
      connection={connection(over)}
      usage={usage()}
      modelsInUse={{ chat: [], documents: [], voice: [] }}
      capabilitiesInUse={{ chat: false, documents: false, voice: false }}
      canWrite
      canManage
      testing={false}
      onTest={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onSetDefault={vi.fn()}
      readingDocuments={false}
      readingPending={false}
      onToggleReading={vi.fn()}
      {...props}
    />,
  )
}

describe('ProviderRow', () => {
  it('derives Connected, Unreachable and Not tested from the persisted test fields', () => {
    const { unmount } = renderRow({
      last_test_ok: true,
      last_test_detail: '2 models answered',
      last_tested_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('2 models answered')).toBeInTheDocument()
    expect(screen.getByText('Last checked 1h ago')).toBeInTheDocument()
    unmount()

    const warn = renderRow({
      last_test_ok: false,
      last_test_detail: 'Connection refused',
      last_tested_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
    })
    expect(screen.getByText('Unreachable')).toBeInTheDocument()
    expect(screen.getByText(/Connection refused/)).toBeInTheDocument()
    expect(screen.getByText(/Last checked 2h ago/)).toBeInTheDocument()
    warn.unmount()

    renderRow({ last_test_ok: null })
    expect(screen.getByText('Not tested')).toBeInTheDocument()
  })

  it('shows the provider facts, used-by agents and capability models', () => {
    renderRow(
      {
        name: 'OpenAI',
        is_default: true,
        default_model: 'gpt-4.1-mini',
        base_url: 'https://api.openai.example',
        last_test_ok: true,
      },
      {
        usage: usage(['Finance assistant', 'Budget watcher']),
        modelsInUse: { chat: ['gpt-4.1-mini'], documents: ['gpt-4.1'], voice: ['whisper-1'] },
        capabilitiesInUse: { chat: true, documents: true, voice: true },
        readingDocuments: true,
      },
    )
    const row = screen.getByTestId('provider-row-c1')
    expect(row).toHaveTextContent('Default')
    expect(row).toHaveTextContent('Default model gpt-4.1-mini')
    expect(row).toHaveTextContent('https://api.openai.example')
    expect(row).toHaveTextContent('Used by Finance assistant, Budget watcher')
    expect(within(row).getByTestId('provider-capabilities')).toHaveTextContent('Chat')
    expect(within(row).getByTestId('provider-capabilities')).toHaveTextContent('gpt-4.1-mini')
    expect(within(row).getByTestId('provider-capabilities')).toHaveTextContent('Documents')
    expect(within(row).getByTestId('provider-capabilities')).toHaveTextContent('Voice')
    expect(within(row).getByRole('button', { name: 'Stop reading documents' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('says when no agent uses the provider yet', () => {
    renderRow()
    expect(screen.getByText('Not used by any agent yet')).toBeInTheDocument()
  })

  it('calls test, edit, reading toggle and default/delete actions', async () => {
    const onTest = vi.fn()
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    const onSetDefault = vi.fn()
    const onToggleReading = vi.fn()
    const { user } = renderRow({}, { onTest, onEdit, onDelete, onSetDefault, onToggleReading })
    const row = screen.getByTestId('provider-row-c1')

    await user.click(within(row).getByRole('button', { name: 'Test: OpenAI' }))
    expect(onTest).toHaveBeenCalledTimes(1)

    await user.click(within(row).getByRole('button', { name: 'Edit OpenAI provider' }))
    expect(onEdit).toHaveBeenCalledTimes(1)

    await user.click(within(row).getByRole('button', { name: 'Use for document reading' }))
    expect(onToggleReading).toHaveBeenCalledTimes(1)

    await user.click(within(row).getByRole('button', { name: 'More actions for OpenAI' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Set as default' }))
    expect(onSetDefault).toHaveBeenCalledTimes(1)

    await user.click(within(row).getByRole('button', { name: 'More actions for OpenAI' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete provider' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('shows a checking state while a test runs and hides write actions when not allowed', () => {
    const { unmount } = renderRow({}, { testing: true })
    const test = screen.getByRole('button', { name: 'Test: OpenAI' })
    expect(test).toBeDisabled()
    expect(test).toHaveTextContent('Testing…')
    unmount()

    // A viewer sees the status and details but no write controls, Test included
    // because a test persists health on the provider.
    renderRow({}, { canWrite: false, canManage: false, testing: false })
    expect(screen.queryByRole('button', { name: 'Edit OpenAI provider' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More actions for OpenAI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /document reading/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Test/ })).not.toBeInTheDocument()
  })
})
