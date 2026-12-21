import type { ContactListCriteria, ContactListResponse, ContactOptions, ContactPageParams } from '@crm/contracts'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

export class InvalidCursorError extends Error {}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  // Forward TanStack Query's signal so it can cancel a superseded request.
  const response = await fetch(url, { signal })

  // Fetch resolves even for HTTP 400 and 500. Throw so the page shows its retry UI.
  if (!response.ok) {
    // A stale bookmark needs a fresh boundary. Retrying the same URL would fail again.
    if (response.status === 400 && (await response.json()).code === 'INVALID_CURSOR') {
      throw new InvalidCursorError('This page link is invalid for the current search.')
    }
    throw new Error('Could not load contacts.')
  }

  // TanStack Query caches the parsed object returned by this function.
  return response.json()
}

// Keep options independent so a search with no results still offers every choice.
export function useContactOptions() {
  return useQuery({
    queryKey: ['contacts', 'options'],
    queryFn: ({ signal }) => fetchJson<ContactOptions>('/api/contacts/options', signal),
    staleTime: 5 * 60_000,
    retry: false,
  })
}

export function useContacts(criteria: ContactListCriteria & ContactPageParams) {
  return useQuery({
    // The same criteria identify the cached result and determine the actual request.
    queryKey: ['contacts', 'list', criteria],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams()
      for (const [name, value] of Object.entries(criteria)) {
        if (value) params.set(name, String(value))
      }
      const url = params.size ? `/api/contacts?${params}` : '/api/contacts'
      return fetchJson<ContactListResponse>(url, signal)
    },
    // Show the previous rows while a new key loads to avoid a blank table between searches.
    placeholderData: keepPreviousData,
    // Let the user decide when to retry a failure through the Try again button.
    retry: false,
    // Reuse fresh results for 15 seconds. Expiry allows a refetch on a later
    // visit or focus event and does not start a polling timer.
    staleTime: 15_000,
  })
}
