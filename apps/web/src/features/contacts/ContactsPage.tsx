import { useId } from 'react'
import { InvalidCursorError, useContacts } from './contacts-api'
import { ContactResults } from './ContactResults'
import { ContactFilters } from './ContactFilters'
import { pageSizes, sortOptions, useContactListParams } from './useContactListParams'

export function ContactsPage() {
  // Tie the label and validation hint to this input even if another search form mounts.
  const searchId = useId()
  // Only the URL's validated term drives the query key while the user types.
  const {
    draft, setDraft, criteria, error, submit, clear, changeView, clearAll, goToPage, searchPending,
  } = useContactListParams()
  const query = criteria.q

  // Read rows straight from the cache so a refetch updates the page without a second copy.
  const contacts = useContacts(criteria)
  const rows = contacts.data?.contacts ?? []
  const { previousCursor, nextCursor } = contacts.data?.pagination ?? {}
  // Previous rows can remain visible during loading, but their boundaries are obsolete.
  const busy = contacts.isFetching || contacts.isPlaceholderData || searchPending
  const emptyPage = contacts.isSuccess && !busy && !rows.length && (criteria.after || criteria.before)
  // A request can be in progress while rows from the previous search are visible.
  const status = contacts.isFetching
    ? 'Loading contacts…'
    : contacts.isSuccess ? `${rows.length} ${rows.length === 1 ? 'contact' : 'contacts'} shown` : ''

  return (
    <main className="page">
      <h1>Contacts</h1>
      <section className="directory" aria-label="Contact directory">
        <div className="toolbar">
          <form role="search" aria-label="Search contacts" onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}>
            <label htmlFor={searchId}>Search contacts</label>
            <div className="search-controls">
              <input
                id={searchId}
                type="search"
                value={draft}
                maxLength={100}
                placeholder="Name, email, or phone"
                aria-invalid={Boolean(error)}
                aria-describedby={`${searchId}-hint`}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button type="submit">Search</button>
              {(draft || query) && <button type="button" className="secondary" onClick={clear}>Clear</button>}
            </div>
            <p id={`${searchId}-hint`} className={error ? 'hint invalid' : 'hint'} role={error ? 'alert' : undefined}>
              {error || 'Enter at least 2 characters.'}
              {error && query && ` Showing results for “${query}”.`}
            </p>
          </form>
          <ContactFilters
            criteria={criteria}
            setFilter={(name, selection) => changeView({ [name]: selection })}
            clearAll={clearAll}
          />
          <label className="sort-control">
            Sort by
            <select
              value={`${criteria.sort}-${criteria.order}`}
              onChange={(event) => {
                const selected = sortOptions.find((item) => `${item.sort}-${item.order}` === event.target.value)
                if (selected) changeView({ sort: selected.sort, order: selected.order })
              }}
            >
              {sortOptions.map(({ label, sort, order }) => (
                <option key={label} value={`${sort}-${order}`}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        {/* A changed directory can leave a valid bookmark past the final row. */}
        {contacts.error instanceof InvalidCursorError || emptyPage ? (
          <div className="list-message">
            <p role="alert">{contacts.error?.message ?? 'This page no longer has any contacts.'}</p>
            <button type="button" className="secondary" onClick={() => goToPage({})}>First page</button>
          </div>
        ) : contacts.isError && (
          <div className="list-message">
            <p role="alert">Could not load contacts.</p>
            <button type="button" className="secondary" onClick={() => void contacts.refetch()}>Try again</button>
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
        {/* Selection belongs to this page only. A new search or cursor starts empty. */}
        {rows.length > 0 && <ContactResults key={JSON.stringify(criteria)} contacts={rows} busy={busy} />}
        <nav className="pagination" aria-label="Contact pages">
          <label>
            Rows per page
            <select value={criteria.limit} onChange={(event) => changeView({ limit: Number(event.target.value) })}>
              {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          <p className="status" role="status">{status}</p>
          {/* Send the opaque token back exactly as the API supplied it. */}
          <div className="page-buttons">
            <button type="button" className="secondary" disabled={busy || !previousCursor}
              onClick={() => previousCursor && goToPage({ before: previousCursor })}>
              Previous
            </button>
            <button type="button" className="secondary" disabled={busy || !nextCursor}
              onClick={() => nextCursor && goToPage({ after: nextCursor })}>
              Next
            </button>
          </div>
        </nav>
      </section>
    </main>
  )
}
