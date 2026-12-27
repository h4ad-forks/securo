import { beforeEach, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'

import { renderWithProviders } from '@/test/utils'
import { PluggyConfigsSection } from './pluggy-configs-section'

const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  pluggyConfigs: { list: api.list, create: api.create, update: api.update, delete: api.remove },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

beforeEach(() => {
  vi.clearAllMocks()
  api.list.mockResolvedValue([])
  api.create.mockResolvedValue({ id: 'cfg-1', name: 'Casa', configured: true, created_at: '2026-12-25T00:00:00Z' })
  api.remove.mockResolvedValue(undefined)
})

it('lists configurations and creates one with its credentials', async () => {
  api.list.mockResolvedValue([
    { id: 'cfg-1', name: 'Casa', configured: true, created_at: '2026-12-25T00:00:00Z' },
  ])
  const { user } = renderWithProviders(<PluggyConfigsSection />)

  expect(await screen.findByText('Casa')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Add configuration' }))
  await user.type(screen.getByLabelText('Name'), 'Trabalho')
  await user.type(screen.getByLabelText('Client ID'), 'client-b')
  await user.type(screen.getByLabelText('Client secret'), 'secret-b')
  await user.click(screen.getByRole('button', { name: 'Save configuration' }))

  await waitFor(() => expect(api.create).toHaveBeenCalledWith({
    name: 'Trabalho', client_id: 'client-b', client_secret: 'secret-b',
  }))
})

it('deletes a configuration after confirmation', async () => {
  api.list.mockResolvedValue([
    { id: 'cfg-1', name: 'Casa', configured: true, created_at: '2026-12-25T00:00:00Z' },
  ])
  const { user } = renderWithProviders(<PluggyConfigsSection />)
  await user.click(await screen.findByRole('button', { name: 'Delete Casa' }))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(api.remove).toHaveBeenCalledWith('cfg-1'))
})
