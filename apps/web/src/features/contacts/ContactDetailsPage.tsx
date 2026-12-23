import { useEffect, useRef, useState } from 'react'
import type { Contact } from '@crm/contracts'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { ContactEditForm } from './ContactEditForm'
import { useLocation, useNavigate, useParams } from 'react-router'
import { ContactNotFoundError, useContact, useContactTag } from './contacts-api'
import { ContactTags, dateFormat, Email } from './ContactFields'
import { ContactActivity } from './ContactActivity'
import { TagEditor } from './TagEditor'

export function ContactDetailsPage() {
  // This component mounts only for /contacts/:id. A direct visit needs no list data.
  const { id } = useParams<'id'>()
  return <ContactDetails key={id} id={id!} />
}

// A different URL ID gets a fresh editing session, even when the route pattern stays the same.
function ContactDetails({ id }: { id: string }) {
  const contact = useContact(id)
  const location = useLocation()
  const navigate = useNavigate()
  const backButton = useRef<HTMLButtonElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  // Capture the version the user saw on Edit. Cache refreshes replace data independently.
  const [original, setOriginal] = useState<Contact | null>(null)
  const [saved, setSaved] = useState(false)
  // This request can outlive the tag buttons, which Edit replaces with the form.
  const tagChange = useContactTag(id)
  const person = original ?? contact.data
  const title = person ? `${person.firstName} ${person.lastName}` : 'Contact details'

  // Move keyboard focus on entry, without stealing it again on background refetches.
  useEffect(() => {
    backButton.current?.focus()
  }, [id])

  useEffect(() => {
    const previousTitle = document.title
    document.title = `${title} | CRM Workspace`
    return () => { document.title = previousTitle }
  }, [title])

  function changeTag(tagId: string, assigned: boolean) {
    tagChange.mutate({ tagId, assigned }, {
      // Edit may have captured the version just before this change. Exactly one version later means
      // nobody else wrote in between, so the user's own tag is not a conflict to review.
      onSuccess: latest => setOriginal(current =>
        current && latest.version === current.version + 1 ? latest : current),
    })
  }

  function backToContacts() {
    // A direct link or new tab may have an unrelated previous history entry.
    if (location.state?.fromContacts) navigate(-1)
    else navigate('/', { replace: true })
  }

  return (
    <main className="page contact-details">
      <Button ref={backButton} variant="quiet" className="back-link" onClick={backToContacts}>
        <Icon name="back" /> Back to contacts
      </Button>
      <div className="contact-layout">
      <article className="directory">
        <header className="profile-heading">
          {person && (
            <span className="initials" aria-hidden="true">{person.firstName[0]}{person.lastName[0]}</span>
          )}
          <h1>{title}</h1>
          {person && !original && (
            <Button ref={editButton} onClick={() => {
              setSaved(false)
              setOriginal(person)
            }}>Edit contact</Button>
          )}
        </header>
        {contact.isPending && <p className="list-message" role="status">Loading contact…</p>}
        {saved && <p className="list-message" role="status">Contact saved.</p>}
        {original && contact.data && !tagChange.isPending && original.version !== contact.data.version && (
          <p className="list-message warning" role="status">This contact has changed elsewhere. Your draft is preserved.</p>
        )}
        {contact.isError && (
          <div className="list-message">
            {/* Missing contacts have no retry action. Transient failures can be retried in place. */}
            {contact.error instanceof ContactNotFoundError ? (
              <p role="alert">Contact not found.</p>
            ) : (
              <>
                <p role="alert">Could not load this contact.</p>
                <Button variant="secondary" onClick={() => {
                  void contact.refetch()
                  // This button disappears while the request runs, so return focus to the top control.
                  backButton.current?.focus()
                }}>Try again</Button>
              </>
            )}
          </div>
        )}
        {original && (
          <ContactEditForm original={original} waiting={tagChange.isPending} onReview={setOriginal} onFinish={didSave => {
            setSaved(didSave)
            setOriginal(null)
            // The Edit button returns to the DOM when the form unmounts.
            requestAnimationFrame(() => editButton.current?.focus())
          }} />
        )}
        {person && (
          <dl className="profile-fields">
            {!original && (
              <>
                <div><dt>Email</dt><dd><Email value={person.email} /></dd></div>
                <div><dt>Phone</dt><dd>{person.phone ?? '—'}</dd></div>
                <div className="wide"><dt>Company</dt><dd>{person.company ?? '—'}</dd></div>
              </>
            )}
            {/* Tags are outside the draft, so show the latest known set instead of the edit baseline. */}
            {original && (
              <div className="wide">
                <dt>Tags</dt>
                <dd>
                  <ContactTags tags={(contact.data ?? original).tags} />
                  {tagChange.isPending && <p className="hint" role="status">Updating tags…</p>}
                  {tagChange.isError && <p className="hint invalid" role="alert">Could not confirm the tag change. Finish editing to retry.</p>}
                </dd>
              </div>
            )}
            <div><dt>Created</dt><dd><time dateTime={person.createdAt}>{dateFormat.format(new Date(person.createdAt))}</time></dd></div>
            <div><dt>Last updated</dt><dd><time dateTime={person.updatedAt}>{dateFormat.format(new Date(person.updatedAt))}</time></dd></div>
          </dl>
        )}
        {person && !original && <TagEditor contact={person} change={tagChange} onChange={changeTag} />}
      </article>
      {person && <ContactActivity id={id} />}
      </div>
    </main>
  )
}
