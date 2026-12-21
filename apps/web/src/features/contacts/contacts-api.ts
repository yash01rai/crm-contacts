import type { Contact, ContactListCriteria, ContactListResponse, ContactOptions, ContactPageParams } from '@crm/contracts'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

export class InvalidCursorError extends Error {}
export class ContactNotFoundError extends Error {}

const detailKey = (id: string) => ['contacts', 'detail', id] as const

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  // Forward TanStack Query's signal so it can cancel a superseded request.
  const response = await fetch(url, { signal })

  // Fetch resolves even for HTTP 400 and 500. Throw so the page shows its retry UI.
  if (!response.ok) {
    if (response.status === 404 && (await response.json()).code === 'CONTACT_NOT_FOUND') {
      throw new ContactNotFoundError('Contact not found.')
    }
    // A stale bookmark needs a fresh boundary. Retrying the same URL would fail again.
    if (response.status === 400 && (await response.json()).code === 'INVALID_CURSOR') {
      throw new InvalidCursorError('This page link is invalid for the current search.')
    }
    throw new Error('Could not load contacts.')
  }

  // TanStack Query caches the parsed object returned by this function.
  return response.json()
}

export function useContact(id: string) {
  return useQuery({
    // All links to this ID share the same entry, independent of the originating filters.
    // Never show the previously viewed person while a different ID is loading.
    queryKey: detailKey(id),
    queryFn: ({ signal }) => {
      // The options catalog owns this API path and returns a different response shape.
      if (id.toLowerCase() === 'options') throw new ContactNotFoundError('Contact not found.')
      return fetchJson<Contact>(`/api/contacts/${encodeURIComponent(id)}`, signal)
    },
    staleTime: 15_000,
    retry: false,
  })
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
