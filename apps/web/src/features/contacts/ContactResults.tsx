import type { ContactListItem } from '@crm/contracts'
import { Link } from 'react-router'
import { useState } from 'react'
import { useBulkTag, useContactOptions } from './contacts-api'
import { ContactTags, dateFormat } from './ContactFields'

// Both layouts show the full name, so screen readers can skip the decorative initials.
function ContactName({ contact }: { contact: ContactListItem }) {
  return (
    // Push a history entry so returning restores the list URL, including its cursor.
    <Link className="contact-name" to={`/contacts/${encodeURIComponent(contact.id)}`} state={{ fromContacts: true }}>
      <span className="initials" aria-hidden="true">{contact.firstName[0]}{contact.lastName[0]}</span>
      {contact.firstName} {contact.lastName}
    </Link>
  )
}

export function ContactResults({ contacts, busy }: { contacts: ContactListItem[]; busy: boolean }) {
  const [selection, setSelection] = useState<string[]>([])
  const [tagId, setTagId] = useState('')
  const options = useContactOptions()
  const bulk = useBulkTag()
  // Restrict submissions to visible IDs even if a refetch removes a selected row.
  const ids = contacts.map(contact => contact.id)
  const selected = ids.filter(id => selection.includes(id))
  const locked = busy || bulk.isPending

  function select(next: string[]) {
    bulk.reset()
    setSelection(next)
  }

  // Desktop and mobile render the same controlled selection, including duplicate names.
  function checkbox(contact: ContactListItem) {
    const checked = selected.includes(contact.id)
    return (
      <input type="checkbox" checked={checked} disabled={locked}
        aria-label={`Select ${contact.firstName} ${contact.lastName}, ${contact.email ?? contact.id}`}
        onChange={() => select(checked ? selected.filter(id => id !== contact.id) : [...selected, contact.id])} />
    )
  }

  return (
    <>
      <div className="bulk-bar">
        <label>
          <input type="checkbox" disabled={locked} checked={selected.length === ids.length}
            ref={node => { if (node) node.indeterminate = selected.length > 0 && selected.length < ids.length }}
            onChange={event => select(event.target.checked ? ids : [])} />
          Select page
        </label>
        {selected.length > 0 && (
          <>
            <select aria-label="Tag to assign" disabled={locked || !options.data} value={tagId}
              onChange={event => { setTagId(event.target.value); bulk.reset() }}>
              <option value="">Choose tag</option>
              {options.data?.tags.map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
            </select>
            <button disabled={locked || !tagId} onClick={() => bulk.mutate(
              { contactIds: selected, tagId }, { onSuccess: () => setSelection([]) },
            )}>{bulk.isPending ? 'Assigning…' : `Assign to ${selected.length}`}</button>
          </>
        )}
        {bulk.isSuccess && <span role="status">Added to {bulk.data.added}. Already assigned to {bulk.data.alreadyAssigned}.</span>}
        {bulk.isError && <span role="alert">Could not confirm assignment. Check the selection and try again.</span>}
      </div>
      {/* Row and column headers give each cell context when navigating the table. */}
      <div className="table-scroll">
        <table>
          <caption className="visually-hidden">Contacts</caption>
          <thead>
            <tr>
              <th scope="col"><span className="visually-hidden">Select</span></th>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Phone</th>
              <th scope="col">Company</th>
              <th scope="col">Tags</th>
              <th scope="col">Created</th>
            </tr>
          </thead>
          <tbody>
            {/* IDs stay unique when two contacts share a name or change positions. */}
            {contacts.map((contact) => (
              <tr key={contact.id}>
                <td>{checkbox(contact)}</td>
                <th scope="row"><ContactName contact={contact} /></th>
                <td>{contact.email ?? '—'}</td>
                <td>{contact.phone ?? '—'}</td>
                <td>{contact.company ?? '—'}</td>
                <td><ContactTags tags={contact.tags} /></td>
                <td><time dateTime={contact.createdAt}>{dateFormat.format(new Date(contact.createdAt))}</time></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* CSS switches to cards on narrow screens. Each value keeps its own label. */}
      <ul className="contact-cards" aria-label="Contacts">
        {contacts.map((contact) => (
          <li key={contact.id}>
            <div className="card-name">{checkbox(contact)}<ContactName contact={contact} /></div>
            <dl>
              <dt>Email</dt><dd>{contact.email ?? '—'}</dd>
              <dt>Phone</dt><dd>{contact.phone ?? '—'}</dd>
              <dt>Company</dt><dd>{contact.company ?? '—'}</dd>
              <dt>Tags</dt><dd><ContactTags tags={contact.tags} /></dd>
              <dt>Created</dt><dd><time dateTime={contact.createdAt}>{dateFormat.format(new Date(contact.createdAt))}</time></dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}
