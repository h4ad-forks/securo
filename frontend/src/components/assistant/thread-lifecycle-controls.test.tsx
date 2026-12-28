import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import { CustomSnoozeDialog } from '@/components/assistant/thread-lifecycle-controls'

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
