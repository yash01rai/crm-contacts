import { useCallback, useEffect, useState } from 'react'
import type { ContactListCriteria } from '@crm/contracts'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'

const searchDelayMs = 300

type ListParams = ContactListCriteria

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
  const criteria = {
    q: validationMessage(term) ? '' : term,
    company: params.get('company') ?? '',
    tagId: params.get('tagId') ?? '',
  } satisfies ListParams

  // Only the pending edit belongs in React state. Browser navigation replaces
  // it with the destination's text before the next debounce can run.
  const [draft, setDraft] = useState(urlValue)
  const [previousLocation, setPreviousLocation] = useState(location)
  if (previousLocation !== location) {
    setPreviousLocation(location)
    // Back can change only the filters. Drop a pending edit even if q is identical.
    // A dropdown click, however, should preserve a one-character draft and its hint.
    if (navigation === 'POP' || !validationMessage(draft.trim())) setDraft(urlValue)
  }

  const value = draft.trim()
  const error = validationMessage(value)
  const commit = useCallback((changes: Partial<ListParams>) => {
    const updated = new URLSearchParams(params)
    for (const [name, selection] of Object.entries(changes)) {
      if (selection) updated.set(name, String(selection))
      else updated.delete(name)
    }
    setParams(updated)
  }, [params, setParams])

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

  function changeView(changes: Partial<Pick<ListParams, 'company' | 'tagId'>>) {
    // Apply a pending valid search and the selected control in a single navigation.
    commit({ q: error ? criteria.q : value, ...changes })
  }

  function clearAll() {
    setDraft('')
    commit({ q: '', company: '', tagId: '' })
  }

  return {
    draft, setDraft, criteria, error, submit, clear, changeView, clearAll,
  }
}
