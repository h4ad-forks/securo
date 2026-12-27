import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import {
  AgentMark,
  ConfirmDialog,
  DangerButton,
  EmptyLine,
  ManagementShell,
  SettingGroup,
  SettingRow,
  StatusChip,
  StudioShell,
} from '@/components/agents/management'
import type { Agent } from '@/lib/api'

const agent: Agent = {
  id: 'a1', name: 'Finance assistant', description: null, system_prompt: '', icon: 'bot', color: '#4f46e5',
  connection_id: null, provider: null, model: null, temperature: 0.4, max_history_messages: 20, top_n: 5,
  similarity_threshold: 0.75, extra: {}, auto_context: true, memory_enabled: true, is_archived: false,
  is_default: true, conversation_count: 0, knowledge_count: 0,
  created_at: '2026-10-24T00:00:00Z', updated_at: '2026-10-24T00:00:00Z',
}

describe('ManagementShell', () => {
  it('renders the rail, active section, breadcrumbs, actions and Open Assistant', () => {
    renderWithProviders(
      <ManagementShell
        active="providers"
        workspaceName="Personal"
        navCounts={{ agents: 3, providers: 2 }}
        actions={<button type="button">Add provider</button>}
        breadcrumbs={[{ label: 'Securo' }, { label: 'AI providers' }]}
      >
        <p>Page body</p>
      </ManagementShell>,
    )
    expect(screen.getByText('Page body')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Workspace: Personal' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: /Back to Assistant/ })).toHaveAttribute('href', '/assistant')
    const nav = screen.getByRole('navigation', { name: 'Manage' })
    expect(within(nav).getByRole('link', { name: /Agents/ })).toHaveAttribute('href', '/agents')
    expect(within(nav).getByRole('link', { name: /Agents/ })).toHaveTextContent('3')
    const providers = within(nav).getByRole('link', { name: /AI providers/ })
    expect(providers).toHaveAttribute('href', '/agents/providers')
    expect(providers).toHaveAttribute('aria-current', 'page')
    expect(providers).toHaveTextContent('2')
    expect(screen.getByRole('button', { name: 'Add provider' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Assistant' })).toHaveAttribute('href', '/assistant')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByText('AI providers')).toHaveAttribute('aria-current', 'page')
  })
})

describe('StudioShell', () => {
  it('renders agent identity, tab links with counts, Open chat and real usage', () => {
    renderWithProviders(
      <StudioShell
        agent={agent}
        providerSubline="Default agent · OpenAI"
        activeTab="tools"
        workspaceName="Personal"
        knowledgeCount={2}
        toolsSummary="3 of 5"
        routinesCount={1}
        usage={{ current: 18, maximum: 50 }}
      >
        <p>Studio body</p>
      </StudioShell>,
    )
    expect(screen.getByText('Studio body')).toBeInTheDocument()
    expect(screen.getByText('Default agent · OpenAI')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open chat' })).toHaveAttribute('href', '/assistant?agent=a1')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'Agents' })).toHaveAttribute('href', '/agents')
    expect(within(crumbs).getByText('Finance assistant')).toHaveAttribute('aria-current', 'page')
    const nav = screen.getByRole('navigation', { name: 'Agent sections' })
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/agents/a1')
    expect(within(nav).getByRole('link', { name: /Knowledge & memory/ })).toHaveTextContent('2')
    expect(within(nav).getByRole('link', { name: /Tools/ })).toHaveAttribute('href', '/agents/a1?tab=tools')
    expect(within(nav).getByRole('link', { name: /Tools/ })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: /Routines/ })).toHaveTextContent('1')
    expect(screen.getByText('Messages this month')).toBeInTheDocument()
    expect(screen.getByText('18 of 50')).toBeInTheDocument()
    expect(screen.getByTestId('studio-usage-bar')).toHaveStyle({ width: '36%' })
    expect(screen.getByText(/Changes apply to new threads only/)).toBeInTheDocument()
  })

  it('omits the usage meter when there is no real quota to show', () => {
    renderWithProviders(
      <StudioShell agent={agent} providerSubline="OpenAI" activeTab="profile" workspaceName="Personal">
        <p>Body</p>
      </StudioShell>,
    )
    expect(screen.queryByText('Messages this month')).not.toBeInTheDocument()
    expect(screen.queryByTestId('studio-usage-bar')).not.toBeInTheDocument()
  })
})

describe('management primitives', () => {
  it('draws the agent mark with its colour and initial, or a custom icon', () => {
    const { rerender } = renderWithProviders(<AgentMark name="finance assistant" color="#0369a1" />)
    const mark = screen.getByText('F')
    expect(mark).toHaveStyle({ backgroundColor: '#0369a1' })
    rerender(<AgentMark name="finance assistant" color="#0369a1" icon="🧮" />)
    expect(screen.getByText('🧮')).toBeInTheDocument()
  })

  it('shows a status word with a dot and an empty line with an action', () => {
    renderWithProviders(
      <div>
        <StatusChip tone="ok">Ready</StatusChip>
        <EmptyLine action={<button type="button">Create agent</button>}>No agents yet.</EmptyLine>
      </div>,
    )
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByText('No agents yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create agent' })).toBeInTheDocument()
  })

  it('lays out setting rows and a danger action', () => {
    renderWithProviders(
      <SettingGroup title="Identity">
        <SettingRow label="Name" hint="Shown in the list">
          <button type="button">Control</button>
        </SettingRow>
      </SettingGroup>,
    )
    expect(screen.getByRole('heading', { name: 'Identity' })).toBeInTheDocument()
    expect(screen.getByText('Shown in the list')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Control' })).toBeInTheDocument()
  })

  it('confirms a dangerous action from a dialog', () => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    renderWithProviders(
      <div>
        <DangerButton>Delete agent</DangerButton>
        <ConfirmDialog
          open
          onOpenChange={onOpenChange}
          title="Delete Finance assistant?"
          description="This cannot be undone."
          confirmLabel="Delete agent"
          onConfirm={onConfirm}
        />
      </div>,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Delete Finance assistant?')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete agent' }))
    expect(onConfirm).toHaveBeenCalled()
  })
})
