import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'

import { compactParams, useUrlQuerySync } from '@/lib/url-query-state'
import { renderWithProviders } from '@/test/utils'

function Probe({ onNavigate }: { onNavigate?: (params: URLSearchParams) => void }) {
  const [searchParams] = useSearchParams()
  const [value, setValue] = useState(() => searchParams.get('v') ?? 'a')
  useUrlQuerySync(compactParams([['v', value]]), (params) => {
    setValue(params.get('v') ?? '')
    onNavigate?.(params)
  })
  const location = useLocation()
  return (
    <>
      <output data-testid="location">{location.pathname}{location.search}</output>
      <button type="button" onClick={() => setValue('b')}>change</button>
      <Link to="/?v=external">external</Link>
    </>
  )
}

describe('useUrlQuerySync', () => {
  it('writes state changes to the address and restores state from a shared link', async () => {
    const { user } = renderWithProviders(<Probe />, { route: '/' })
    expect(screen.getByTestId('location')).toHaveTextContent('/?v=a')
    await user.click(screen.getByRole('button', { name: 'change' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/?v=b'))

    const shared = renderWithProviders(<Probe />, { route: '/?v=from-link' })
    expect(within(shared.container).getByTestId('location')).toHaveTextContent('/?v=from-link')
  })

  it('applies external navigation without treating its own write as one', async () => {
    const onNavigate = vi.fn()
    const { user } = renderWithProviders(<Probe onNavigate={onNavigate} />, { route: '/' })
    await user.click(screen.getByRole('button', { name: 'change' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/?v=b'))
    expect(onNavigate).not.toHaveBeenCalled()

    await user.click(screen.getByRole('link', { name: 'external' }))
    await waitFor(() => expect(onNavigate).toHaveBeenCalled())
    expect(onNavigate.mock.calls.at(-1)?.[0].get('v')).toBe('external')
  })
})
