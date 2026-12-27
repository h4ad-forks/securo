import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'

/** Build a query string from pairs, leaving out the empty values. */
export function compactParams(
  entries: Array<[string, string | null | undefined]>,
): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of entries) {
    if (value) params.set(key, value)
  }
  return params
}

interface UrlQuerySyncOptions {
  /** Hold writes until the page has what it needs to build its query. */
  enabled?: boolean
}

/**
 * Keep a page's filter, tab and period state in the address.
 *
 * `query` is built from the state. When it differs from the address the URL
 * is replaced (no history entry per toggle), and the page's own writes are
 * not fed back to `onNavigate`. A genuine navigation (back/forward or a link
 * to this page) calls `onNavigate` so the state follows the address.
 */
export function useUrlQuerySync(
  query: URLSearchParams,
  onNavigate?: (params: URLSearchParams) => void,
  { enabled = true }: UrlQuerySyncOptions = {},
) {
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.toString()
  const next = query.toString()
  const previousSearch = useRef(search)
  const lastWritten = useRef<string | null>(null)
  const onNavigateRef = useRef(onNavigate)

  useEffect(() => {
    onNavigateRef.current = onNavigate
  })

  useEffect(() => {
    if (search === previousSearch.current) return
    previousSearch.current = search
    if (lastWritten.current === search) {
      lastWritten.current = null
      return
    }
    onNavigateRef.current?.(new URLSearchParams(search))
  }, [search])

  useEffect(() => {
    if (!enabled || next === search || lastWritten.current === next) return
    lastWritten.current = next
    setSearchParams(new URLSearchParams(next), { replace: true })
  }, [enabled, next, search, setSearchParams])
}
