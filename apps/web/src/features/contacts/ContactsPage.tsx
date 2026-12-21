import { useId } from 'react'
import { useContacts } from './contacts-api'
import { ContactResults } from './ContactResults'
import { ContactFilters } from './ContactFilters'
import { useContactListParams } from './useContactListParams'

export function ContactsPage() {
  // Tie the label and validation hint to this input even if another search form mounts.
  const searchId = useId()
  // Only the URL's validated term drives the query key while the user types.
  const {
    draft, setDraft, criteria, error, submit, clear, changeView, clearAll,
  } = useContactListParams()
  const query = criteria.q

  // Read rows straight from the cache so a refetch updates the page without a second copy.
  const contacts = useContacts(criteria)
  const rows = contacts.data?.contacts ?? []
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
        </div>
        {contacts.isError && (
          <div className="list-message">
            <p role="alert">Could not load contacts.</p>
            <button type="button" className="secondary" onClick={() => void contacts.refetch()}>Try again</button>
          </div>
        )}
        {/* Wait for the request to finish before announcing an empty result. */}
        {contacts.isSuccess && !contacts.isFetching && rows.length === 0 && (
          <p className="list-message">
            {criteria.company || criteria.tagId
              ? 'No matching contacts. Try changing the filters.'
              : query ? 'No contacts match this search.' : 'No contacts yet.'}
          </p>
        )}
        {rows.length > 0 && <ContactResults contacts={rows} />}
          <p className="status" role="status">{status}</p>
      </section>
    </main>
  )
}
