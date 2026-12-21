import type { ContactListItem } from '@crm/contracts'
import { Link } from 'react-router'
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

export function ContactResults({ contacts }: { contacts: ContactListItem[] }) {
  return (
    <>
      {/* Row and column headers give each cell context when navigating the table. */}
      <div className="table-scroll">
        <table>
          <caption className="visually-hidden">Contacts</caption>
          <thead>
            <tr>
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
            <div className="card-name"><ContactName contact={contact} /></div>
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
