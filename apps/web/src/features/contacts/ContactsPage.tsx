import { useEffect, useEffectEvent, useId, useRef } from 'react'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { Select } from '../../components/Select'
import { InvalidCursorError, useBulkTag, useContacts } from './contacts-api'
import { BulkMessage, ContactResults } from './ContactResults'
import { ContactFilters } from './ContactFilters'
import { pagePosition } from './page-position'
import { pageSizes, sortOptions, useContactListParams } from './useContactListParams'

const sortChoices = sortOptions.map(({ label, sort, order }) => ({ label, value: `${sort}-${order}` }))
const sizeChoices = pageSizes.map(size => ({ label: String(size), value: String(size) }))

export function ContactsPage() {
  // Tie the label and validation hint to this input even if another search form mounts.
  const searchId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const results = useRef<HTMLDivElement>(null)
  // Only the URL's validated term drives the query key while the user types.
  const {
    draft, setDraft, criteria, error, submit, clear, changeView, clearAll, goToPage, searchPending,
  } = useContactListParams()
  const query = criteria.q

  // Read rows straight from the cache so a refetch updates the page without a second copy.
  const contacts = useContacts(criteria)
  const rows = contacts.data?.contacts ?? []
  const { previousCursor, nextCursor, total = 0, offset = 0 } = contacts.data?.pagination ?? {}
  // Previous rows can remain visible during loading, but their boundaries are obsolete.
  const busy = contacts.isFetching || contacts.isPlaceholderData || searchPending
  const emptyPage = contacts.isSuccess && !busy && !rows.length && (criteria.after || criteria.before)
  // Placeholder rows may use the previous page size, so only number a page for its own criteria.
  const position = contacts.isPlaceholderData ? null : pagePosition({ offset, total }, rows.length, criteria.limit)
  const matches = `${total} ${total === 1 ? 'contact' : 'contacts'}`
  // The request outlives the page it started on, so its result can still be shown after Next.
  const bulk = useBulkTag()
  const view = JSON.stringify(criteria)
  // A result shown on the previous page leaves with it. One still on its way stays.
  const clearShownResult = useEffectEvent(() => { if (!bulk.isPending) bulk.reset() })
  useEffect(() => clearShownResult(), [view])

  // A request can be in progress while rows from the previous search are visible.
  const status = contacts.isFetching
    ? 'Loading contacts…'
    : position ? `${position.start}–${position.end} of ${matches}`
      : contacts.isSuccess ? matches : ''

  // Some buttons disappear once pressed. Move focus to the heading so keyboard users keep their place.
  function pressAndLeave(action: () => void) {
    action()
    heading.current?.focus()
  }

  // Next is often pressed at the end of the list. Start the new page from its first contact.
  function turnPage(boundary: Parameters<typeof goToPage>[0]) {
    goToPage(boundary)
    if (results.current && results.current.getBoundingClientRect().top < 0) results.current.scrollIntoView()
  }

  return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>Contacts</h1>
      {/* Dim rows that belong to the previous request until their replacements arrive. */}
      <section className={contacts.isPlaceholderData ? 'directory outdated' : 'directory'} aria-label="Contact directory">
        <div className="toolbar">
          <form role="search" aria-label="Search contacts" onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}>
            <div className="search-heading">
              <label className="field-label" htmlFor={searchId}>Search contacts</label>
              <p id={`${searchId}-hint`} className={error ? 'hint invalid' : 'hint'} role={error ? 'alert' : undefined}>
                {error || 'Enter at least 2 characters.'}
                {error && query && ` Showing results for “${query}”.`}
              </p>
            </div>
            {/* Results update after a pause in typing. Enter submits the form and skips the wait. */}
            <div className="search-field">
              <Icon name="search" />
              <input
                id={searchId}
                type="search"
                enterKeyHint="search"
                value={draft}
                maxLength={100}
                placeholder="Name, email, or phone"
                aria-invalid={Boolean(error)}
                aria-describedby={`${searchId}-hint`}
                onChange={(event) => setDraft(event.target.value)}
              />
              {(draft || query) && (
                <Button variant="quiet" className="icon-button" aria-label="Clear search" onClick={() => {
                  clear()
                  // This button disappears, so return focus to the field it cleared.
                  document.getElementById(searchId)?.focus()
                }}><Icon name="close" /></Button>
              )}
            </div>
          </form>
          <ContactFilters criteria={criteria} setFilter={(name, selection) => changeView({ [name]: selection })} />
          <Select label="Sort by" className="sort-control" options={sortChoices}
            value={`${criteria.sort}-${criteria.order}`}
            onChange={(value) => {
              const selected = sortOptions.find((item) => `${item.sort}-${item.order}` === value)
              if (selected) changeView({ sort: selected.sort, order: selected.order })
            }} />
          {(criteria.company || criteria.tagId) && <Button variant="secondary" onClick={() => pressAndLeave(clearAll)}>Clear all</Button>}
        </div>
        {/* A changed directory can leave a valid bookmark past the final row. */}
        {contacts.error instanceof InvalidCursorError || emptyPage ? (
          <div className="list-message">
            <p role="alert">{contacts.error?.message ?? 'This page no longer has any contacts.'}</p>
            <Button variant="secondary" onClick={() => pressAndLeave(() => goToPage({}))}>First page</Button>
          </div>
        ) : contacts.isError && (
          <div className="list-message">
            <p role="alert">Could not load contacts.</p>
            <Button variant="secondary" onClick={() => pressAndLeave(() => void contacts.refetch())}>Try again</Button>
          </div>
        )}
        {/* Wait for the request to finish before announcing an empty result. */}
        {contacts.isSuccess && !contacts.isFetching && !emptyPage && rows.length === 0 && (
          <p className="list-message">
            {criteria.company || criteria.tagId
              ? 'No matching contacts. Try changing the filters.'
              : query ? 'No contacts match this search.' : 'No contacts yet.'}
          </p>
        )}
        {/* Hold the space of the first page. The status line announces loading in words. */}
        {contacts.isPending && (
          <div className="skeleton" aria-hidden="true">
            {Array.from({ length: criteria.limit }, (_, row) => <span key={row} />)}
          </div>
        )}
        {/* Selection belongs to this page only. A new search or cursor starts empty. */}
        {rows.length > 0 ? (
          <div ref={results} className="results">
            <ContactResults key={view} contacts={rows} busy={busy} bulk={bulk}
              sort={criteria.sort} order={criteria.order} />
          </div>
        ) : !bulk.isIdle && <div className="bulk-bar"><BulkMessage bulk={bulk} /></div>}
        <nav className="pagination" aria-label="Contact pages">
          <Select label="Rows per page" className="page-size" options={sizeChoices} value={String(criteria.limit)}
            onChange={(value) => changeView({ limit: Number(value) })} />
          <p className="status" role="status">{status}</p>
          {/* Send the opaque token back exactly as the API supplied it. */}
          <div className="page-buttons">
            <Button variant="secondary" disabled={busy || !previousCursor}
              onClick={() => previousCursor && turnPage({ before: previousCursor })}>
              Previous
            </Button>
            {/* Keep the space while loading so the buttons stay under the pointer. */}
            <span className="page-number">{position && `Page ${position.page} of ${position.pages}`}</span>
            <Button variant="secondary" disabled={busy || !nextCursor}
              onClick={() => nextCursor && turnPage({ after: nextCursor })}>
              Next
            </Button>
          </div>
        </nav>
      </section>
    </main>
  )
}
