import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AgentConversation } from '@/lib/api'
import { renderWithProviders } from '@/test/utils'
import { emptyThreadLifecycle } from '@/components/assistant/thread-lifecycle'
import type { OrganizeThread } from '@/components/assistant/use-thread-organization'
import {
  CustomSnoozeDialog,
  ThreadLifecycleItems,
} from '@/components/assistant/thread-lifecycle-controls'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const thread = (overrides: Partial<AgentConversation> = {}): AgentConversation => ({
  ...emptyThreadLifecycle,
  id: 'thread-1',
  agent_id: 'agent-1',
  channel: 'web',
  title: 'Dining',
  created_at: '2028-01-01T10:00:00.000Z',
  updated_at: '2028-01-01T10:00:00.000Z',
  ...overrides,
})

function renderLifecycle(conversation: AgentConversation, props: {
  working?: boolean
} = {}) {
  const onOrganize = vi.fn<OrganizeThread>()
  const onCustom = vi.fn<(id: string) => void>()
  const rendered = renderWithProviders(
    <DropdownMenu>
      <DropdownMenuTrigger>Open menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <ThreadLifecycleItems
          thread={conversation}
          working={props.working ?? false}
          onOrganize={onOrganize}
          onCustom={onCustom}
        />
      </DropdownMenuContent>
    </DropdownMenu>,
  )
  return { ...rendered, onOrganize, onCustom }
}

describe('ThreadLifecycleItems', () => {
  it('pins and unpins the thread', async () => {
    const unpinned = renderLifecycle(thread())
    await unpinned.user.click(screen.getByRole('button', { name: 'Open menu' }))
    await unpinned.user.click(await screen.findByRole('menuitem', { name: 'Pin' }))
    expect(unpinned.onOrganize).toHaveBeenCalledWith('thread-1', 'pin')
    unpinned.unmount()

    const pinned = renderLifecycle(thread({ pinned_at: '2028-01-01T11:00:00.000Z' }))
    await pinned.user.click(screen.getByRole('button', { name: 'Open menu' }))
    await pinned.user.click(await screen.findByRole('menuitem', { name: 'Unpin' }))
    expect(pinned.onOrganize).toHaveBeenCalledWith('thread-1', 'unpin')
  })

  it('toggles auto-settle from the disabled timestamp', async () => {
    const enabled = renderLifecycle(thread())
    await enabled.user.click(screen.getByRole('button', { name: 'Open menu' }))
    await enabled.user.click(await screen.findByRole('menuitem', { name: 'Disable auto-settle' }))
    expect(enabled.onOrganize).toHaveBeenCalledWith('thread-1', 'auto_settle', { auto_settle: false })
    enabled.unmount()

    const disabled = renderLifecycle(thread({ auto_settle_disabled_at: '2028-01-01T11:00:00.000Z' }))
    await disabled.user.click(screen.getByRole('button', { name: 'Open menu' }))
    await disabled.user.click(await screen.findByRole('menuitem', { name: 'Enable auto-settle' }))
    expect(disabled.onOrganize).toHaveBeenCalledWith('thread-1', 'auto_settle', { auto_settle: true })
  })

  it('marks the thread unread', async () => {
    const rendered = renderLifecycle(thread())
    await rendered.user.click(screen.getByRole('button', { name: 'Open menu' }))
    await rendered.user.click(await screen.findByRole('menuitem', { name: 'Mark unread' }))
    expect(rendered.onOrganize).toHaveBeenCalledWith('thread-1', 'mark_unread')
  })

  it('shows the exact wake time beside snooze presets', async () => {
    const rendered = renderLifecycle(thread())
    await rendered.user.click(screen.getByRole('button', { name: 'Open menu' }))
    const snooze = await screen.findByRole('menuitem', { name: 'Snooze' })
    snooze.focus()
    await rendered.user.keyboard('{ArrowRight}')
    expect(await screen.findByTestId('snooze-detail-oneHour')).toHaveTextContent(/\d/)
    expect(screen.getByTestId('snooze-detail-tomorrow')).toHaveTextContent(/9:00/)
  })

  it('only offers Unarchive on an archived thread', async () => {
    const rendered = renderLifecycle(thread({ archived_at: '2028-01-01T11:00:00.000Z' }))
    await rendered.user.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(await screen.findByRole('menuitem', { name: 'Unarchive' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Mark unread' })).not.toBeInTheDocument()
  })
})

describe('CustomSnoozeDialog', () => {
  it('shows the duration validation error and accepts a decimal comma', async () => {
    const onSnooze = vi.fn()
    const { user } = renderWithProviders(<CustomSnoozeDialog onClose={vi.fn()} onSnooze={onSnooze} />)
    const dialog = screen.getByRole('dialog', { name: 'Custom snooze' })
    const amount = within(dialog).getByRole('textbox', { name: 'Amount' })
    const snooze = within(dialog).getByRole('button', { name: 'Snooze' })

    await user.clear(amount)
    await user.click(snooze)
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a positive duration.')
    expect(amount).toHaveAttribute('aria-invalid', 'true')
    expect(onSnooze).not.toHaveBeenCalled()

    await user.type(amount, '1,5')
    const clickedAt = Date.now()
    await user.click(snooze)
    expect(onSnooze).toHaveBeenCalledOnce()
    expect(Date.parse(onSnooze.mock.calls[0][0]) - clickedAt).toBeGreaterThanOrEqual(90 * 60_000)
    expect(Date.parse(onSnooze.mock.calls[0][0]) - Date.now()).toBeLessThanOrEqual(90 * 60_000)
  })

  it('switches to local date and time and refuses a past date', async () => {
    const onSnooze = vi.fn()
    const { user } = renderWithProviders(<CustomSnoozeDialog onClose={vi.fn()} onSnooze={onSnooze} />)
    const dialog = screen.getByRole('dialog', { name: 'Custom snooze' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Snooze by' }))
    await user.click(screen.getByRole('option', { name: 'Date and time' }))
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2020-01-01' } })
    fireEvent.change(within(dialog).getByLabelText('Time'), { target: { value: '09:00' } })
    await user.click(within(dialog).getByRole('button', { name: 'Snooze' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose a time in the future.')
    expect(onSnooze).not.toHaveBeenCalled()
  })
})
