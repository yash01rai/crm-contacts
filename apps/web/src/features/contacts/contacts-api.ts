import type { Contact, ContactListCriteria, ContactListResponse, ContactOptions, ContactPageParams } from '@crm/contracts'
import type { ContactActivity, BulkTagRequest, BulkTagResult, UpdateContactRequest, UpdateContactError } from '@crm/contracts'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export class InvalidCursorError extends Error {}
export class ContactNotFoundError extends Error {}

// Preserve the API code and any field errors or latest snapshot for the editor.
export class ContactSaveError extends Error {
  readonly problem: UpdateContactError

  constructor(problem: UpdateContactError) {
    super(problem.message)
    this.problem = problem
  }
}

const detailKey = (id: string) => ['contacts', 'detail', id] as const

async function patchContact(id: string, request: UpdateContactRequest): Promise<Contact> {
  const response = await fetch(`/api/contacts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  // Fetch resolves for HTTP failures. Reject them before TanStack Query runs onSuccess.
  if (!response.ok) {
    if ([400, 404, 409, 413].includes(response.status)) {
      throw new ContactSaveError(await response.json())
    }
    throw new Error('Save could not be confirmed.')
  }
  return response.json()
}

function useSyncContact(id: string) {
  const client = useQueryClient()

  return async function syncContact(contact: Contact, refreshCompanies: boolean) {
    // Stop a GET started before this write from replacing the authoritative response.
    const queryKey = detailKey(id)
    await client.cancelQueries({ queryKey })
    client.setQueryData<Contact>(queryKey, current =>
      current && current.version > contact.version ? current : contact,
    )

    // A row may move across filters or cursor pages. Recompute those results on return.
    void client.invalidateQueries({ queryKey: ['contacts', 'list'] })
    void client.invalidateQueries({ queryKey: ['contacts', 'activity', id] })
    if (refreshCompanies) void client.invalidateQueries({ queryKey: ['contacts', 'options'] })
  }
}

export function useUpdateContact(id: string) {
  const syncContact = useSyncContact(id)
  return useMutation({
    mutationFn: (request: UpdateContactRequest) => patchContact(id, request),
    // Never queue a hidden offline save or replay a write after a lost response.
    networkMode: 'always',
    retry: false,
    onSuccess: (saved, request) => syncContact(saved, 'company' in request.changes),
    onError: error => {
      if (error instanceof ContactSaveError && error.problem.code === 'STALE_CONTACT_VERSION') {
        // The cache can learn about another writer without changing the editor's baseline.
        return syncContact(error.problem.latest, true)
      }
    },
  })
}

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

export function useActivity(id: string) {
  return useQuery({
    queryKey: ['contacts', 'activity', id],
    queryFn: ({ signal }) => fetchJson<ContactActivity[]>(`/api/contacts/${encodeURIComponent(id)}/activity`, signal),
    retry: false,
  })
}

// Membership operations are safe to repeat. Show a clear retry message on network failure.
async function writeTags<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, options)
  if (!response.ok) throw new Error('Could not update tags.')
  return response.json()
}

export type ContactTagChange = ReturnType<typeof useContactTag>

export function useContactTag(id: string) {
  const syncContact = useSyncContact(id)
  return useMutation({
    mutationFn: ({ tagId, assigned }: { tagId: string; assigned: boolean }) =>
      writeTags<Contact>(`/api/contacts/${encodeURIComponent(id)}/tags/${encodeURIComponent(tagId)}`,
        { method: assigned ? 'PUT' : 'DELETE' }),
    networkMode: 'always',
    retry: false,
    onSuccess: saved => syncContact(saved, false),
  })
}

export type BulkTag = ReturnType<typeof useBulkTag>

export function useBulkTag() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: BulkTagRequest) => writeTags<BulkTagResult>('/api/contacts/bulk-tags', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    networkMode: 'always',
    retry: false,
    onSuccess: async (_, { contactIds }) => {
      // The bulk response contains counts only. Refresh any affected cached contacts on revisit.
      for (const id of contactIds) {
        void client.invalidateQueries({ queryKey: detailKey(id) })
        void client.invalidateQueries({ queryKey: ['contacts', 'activity', id] })
      }
      await client.invalidateQueries({ queryKey: ['contacts', 'list'] })
    },
  })
}
