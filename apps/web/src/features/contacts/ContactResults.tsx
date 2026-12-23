import type { ContactListItem, ContactPageParams } from '@crm/contracts'
import { Link } from 'react-router'
import { useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { Select } from '../../components/Select'
import { useContactOptions, type BulkTag } from './contacts-api'
import { ContactTags, dateFormat, Email } from './ContactFields'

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

// Name the tag, because the result can arrive after the page it was assigned from is gone.
export function BulkMessage({ bulk }: { bulk: BulkTag }) {
  const options = useContactOptions()
  const tag = options.data?.tags.find(({ id }) => id === bulk.variables?.tagId)?.name ?? 'Tag'
  if (bulk.isError) return <span role="alert">Could not confirm {tag} was added. Try again.</span>
  if (!bulk.isSuccess) return <span role="status">Adding {tag}…</span>
  const { added, alreadyAssigned } = bulk.data
  return (
    <span role="status">
      {tag} added to {added} {added === 1 ? 'contact' : 'contacts'}.{alreadyAssigned > 0 && ` ${alreadyAssigned} already had it.`}
    </span>
  )
}

type ContactResultsProps = Pick<ContactPageParams, 'sort' | 'order'> & {
  contacts: ContactListItem[]
  busy: boolean
  bulk: BulkTag
}

export function ContactResults({ contacts, busy, bulk, sort, order }: ContactResultsProps) {
  const [selection, setSelection] = useState<string[]>([])
  const [tagId, setTagId] = useState('')
  const options = useContactOptions()
  const bulkBar = useRef<HTMLDivElement>(null)
  const pageCheckbox = useRef<HTMLInputElement>(null)
  // Restrict submissions to visible IDs even if a refetch removes a selected row.
  const ids = contacts.map(contact => contact.id)
  const selected = ids.filter(id => selection.includes(id))
  const locked = busy || bulk.isPending
  const finished = bulk.isSuccess || bulk.isError
  // The Assign button reports progress, except on a page opened while the request was running.
  const message = finished || (bulk.isPending && !selected.length)

  // Screen readers announce the order with the header of the one sorted column.
  const sorted = (column: typeof sort) =>
    column !== sort ? undefined : order === 'asc' ? 'ascending' : 'descending'

  function select(next: string[]) {
    // Locked checkboxes stay focusable, so ignore their changes here.
    if (locked) return
    bulk.reset()
    setSelection(next)
  }

  // Desktop and mobile render the same controlled selection, including duplicate names.
  function checkbox(contact: ContactListItem) {
    const checked = selected.includes(contact.id)
    return (
      <input type="checkbox" checked={checked} aria-disabled={locked || undefined}
        aria-label={`Select ${contact.firstName} ${contact.lastName}, ${contact.email ?? contact.id}`}
        onChange={() => select(checked ? selected.filter(id => id !== contact.id) : [...selected, contact.id])} />
    )
  }

  return (
    <>
      {/* Keep the bar in view for its result too, which appears where the button was pressed. */}
      <div ref={bulkBar} className={selected.length || message ? 'bulk-bar pinned' : 'bulk-bar'}>
        <label>
          <input type="checkbox" aria-disabled={locked || undefined} checked={selected.length === ids.length}
            ref={node => {
              pageCheckbox.current = node
              if (node) node.indeterminate = selected.length > 0 && selected.length < ids.length
            }}
            onChange={event => select(event.target.checked ? ids : [])} />
          Select page
        </label>
        {selected.length > 0 && (
          <>
            <Select label="Tag to assign" hideLabel placeholder="Choose tag" value={tagId}
              disabled={locked || !options.data}
              options={(options.data?.tags ?? []).map(({ id, name }) => ({ value: id, label: name }))}
              onChange={value => { setTagId(value); bulk.reset() }} />
            <Button disabled={locked || !tagId} onClick={() => bulk.mutate(
              { contactIds: selected, tagId }, { onSuccess: () => {
                setSelection([])
                // These controls disappear with the selection. If focus is still on one, move it to the checkbox.
                if (bulkBar.current?.contains(document.activeElement)) pageCheckbox.current?.focus()
              } },
            )}>{bulk.isPending ? 'Assigning…' : `Assign to ${selected.length}`}</Button>
          </>
        )}
        {message && (
          <div className="bulk-message">
            <BulkMessage bulk={bulk} />
            {finished && (
              <Button variant="quiet" className="icon-button" aria-label="Dismiss message" onClick={() => {
                bulk.reset()
                // This button disappears. Its neighbor takes focus without moving the page.
                pageCheckbox.current?.focus({ preventScroll: true })
              }}><Icon name="close" /></Button>
            )}
          </div>
        )}
      </div>
      {/* Row and column headers give each cell context when navigating the table. */}
      <div className="contact-table">
        <table>
          <caption className="visually-hidden">Contacts</caption>
          <thead>
            <tr>
              <th scope="col"><span className="visually-hidden">Select</span></th>
              <th scope="col" aria-sort={sorted('name')}>Name</th>
              <th scope="col">Email</th>
              <th scope="col">Phone</th>
              <th scope="col">Company</th>
              <th scope="col">Tags</th>
              <th scope="col" aria-sort={sorted('createdAt')}>Created</th>
            </tr>
          </thead>
          <tbody>
            {/* IDs stay unique when two contacts share a name or change positions. */}
            {contacts.map((contact) => (
              <tr key={contact.id}>
                <td>{checkbox(contact)}</td>
                <th scope="row"><ContactName contact={contact} /></th>
                <td><Email value={contact.email} /></td>
                <td className="nowrap">{contact.phone ?? '—'}</td>
                <td><span className="long-value">{contact.company ?? '—'}</span></td>
                <td><ContactTags tags={contact.tags} /></td>
                <td className="nowrap"><time dateTime={contact.createdAt}>{dateFormat.format(new Date(contact.createdAt))}</time></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* CSS switches to cards on narrow screens. Each value keeps its own label. */}
      <ul className="contact-cards" aria-label="Contacts">
        {contacts.map((contact) => (
          <li key={contact.id}>
            {checkbox(contact)}
            <div className="card-body">
              <ContactName contact={contact} />
              {/* Omit missing values here. A phone screen has no columns to keep aligned. */}
              <dl>
                {contact.company && <div><dt>Company</dt><dd>{contact.company}</dd></div>}
                {contact.email && <div><dt>Email</dt><dd><Email value={contact.email} /></dd></div>}
                {contact.phone && <div><dt>Phone</dt><dd>{contact.phone}</dd></div>}
                <div><dt>Created</dt><dd><time dateTime={contact.createdAt}>{dateFormat.format(new Date(contact.createdAt))}</time></dd></div>
              </dl>
              {contact.tags.length > 0 && <ContactTags tags={contact.tags} />}
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
