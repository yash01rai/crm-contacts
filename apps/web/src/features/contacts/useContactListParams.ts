import { useCallback, useEffect, useState } from 'react'
import type { ContactListCriteria, ContactPageParams } from '@crm/contracts'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'

const searchDelayMs = 300

// The labels belong to the UI. The two API fields travel together on every change.
export const sortOptions = [
  { label: 'Name A–Z', sort: 'name', order: 'asc' },
  { label: 'Name Z–A', sort: 'name', order: 'desc' },
  { label: 'Newest first', sort: 'createdAt', order: 'desc' },
  { label: 'Oldest first', sort: 'createdAt', order: 'asc' },
] as const
export const pageSizes = [5, 10, 25] as const
type ListParams = ContactListCriteria & ContactPageParams

function validationMessage(value: string) {
  if (value.length === 1) return 'Enter at least 2 characters.'
  if (value.length > 100) return 'Enter at most 100 characters.'
  return ''
}

export function useContactListParams() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigation = useNavigationType()
  const urlValue = params.get('q') ?? ''
  // A shared link can bypass the input's limits. Keep invalid text editable
  // while applying any valid company and tag filters.
  const term = urlValue.trim()
  // Restore the selected controls on refresh and browser history navigation.
  const sort = params.get('sort') === 'createdAt' ? 'createdAt' : 'name'
  const order = params.get('order') === 'desc' ? 'desc' : 'asc'
  const limit = pageSizes.find((size) => String(size) === params.get('limit')) ?? pageSizes[0]
  const criteria = {
    q: validationMessage(term) ? '' : term,
    company: params.get('company') ?? '',
    tagId: params.get('tagId') ?? '',
    sort, order, limit,
    after: params.get('after') ?? '',
    before: params.get('before') ?? '',
  } satisfies ListParams

  // Only the pending edit belongs in React state. Browser navigation replaces
  // it with the destination's text before the next debounce can run.
  const [draft, setDraft] = useState(urlValue)
  const [previousLocation, setPreviousLocation] = useState(location)
  if (previousLocation !== location) {
    setPreviousLocation(location)
    // Back can change only the filters. Drop a pending edit even if q is identical.
    // Our own updates keep the typed text, including a trailing space or a newer letter.
    if (navigation === 'POP') setDraft(urlValue)
  }

  const value = draft.trim()
  const error = validationMessage(value)
  const commit = useCallback((changes: Partial<ListParams>) => {
    // Drop the old boundary first. Only explicit page navigation adds a new one.
    const updated = new URLSearchParams(params)
    updated.delete('after')
    updated.delete('before')
    for (const [name, selection] of Object.entries(changes)) {
      if (selection) updated.set(name, String(selection))
      else updated.delete(name)
    }
    // Searching and paging stay on the same screen, so they keep its scroll position.
    setParams(updated, { preventScrollReset: true })
  }, [params, setParams])

  // debounce the search input to avoid excessive API calls and history entries.
  useEffect(() => {
    if (error || value === term) return
    // Cancel the previous timer on typing, navigation, or unmount.
    const timer = window.setTimeout(() => commit({ q: value }), searchDelayMs)
    return () => window.clearTimeout(timer)
  }, [commit, error, term, value])

  function submit() {
    // Enter skips the delay. Repeating the same search keeps history free of duplicates.
    if (!error && value !== term) commit({ q: value })
  }

  function clear() {
    setDraft('')
    if (params.has('q')) commit({ q: '' })
  }

  function changeView(changes: Partial<Pick<ListParams, 'company' | 'tagId' | 'sort' | 'order' | 'limit'>>) {
    // Apply a pending valid search and the selected control in a single navigation.
    commit({ q: error ? criteria.q : value, ...changes })
  }

  function clearAll() {
    setDraft('')
    commit({ q: '', company: '', tagId: '' })
  }

  // While a search is pending, the currently displayed cursors belong to the old term.
  const searchPending = !error && value !== term
  return {
    draft, setDraft, criteria, error, submit, clear, changeView, clearAll, searchPending,
    goToPage: (boundary: Pick<ContactPageParams, 'after' | 'before'>) => commit(boundary),
  }
}
