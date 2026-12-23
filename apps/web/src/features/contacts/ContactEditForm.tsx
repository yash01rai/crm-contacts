import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useBlocker } from 'react-router'
import type { Contact } from '@crm/contracts'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { createDraft, fields, getChanges, validateDraft, type Field } from './contact-draft'
import { ContactSaveError, useUpdateContact } from './contacts-api'
import { ContactReview } from './ContactReview'

function useDraftProtection(dirty: boolean, pending: boolean) {
  // Router navigation (including browser Back) stays within the document.
  const blocker = useBlocker(dirty)
  useEffect(() => {
    // An in-flight write might already have committed. A discard prompt would be misleading.
    if (blocker.state === 'blocked' && pending) blocker.reset()
  }, [blocker, pending])

  // Refresh and closing a tab bypass React Router. Only register while edits are pending.
  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return blocker
}

interface EditProps {
  original: Contact
  // A tag change is still running and will advance the contact's version.
  waiting: boolean
  onReview: (latest: Contact) => void
  onFinish: (saved: boolean) => void
}

export function ContactEditForm({ original, waiting, onReview, onFinish }: EditProps) {
  // Initialize once when Edit mounts the form. Refetches must never reset typed input.
  const [draft, setDraft] = useState(() => createDraft(original))
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const save = useUpdateContact(original.id)
  const notice = useRef<HTMLParagraphElement>(null)
  const [serverErrors, setServerErrors] = useState<Partial<Record<Field, string>>>({})
  const problem = save.error instanceof ContactSaveError ? save.error.problem : undefined
  const latest = problem?.code === 'STALE_CONTACT_VERSION' ? problem.latest : undefined
  const missing = problem?.code === 'CONTACT_NOT_FOUND'
  const blocked = save.isPending || Boolean(latest) || missing

  // Recompute from five short strings so undoing the last edit also removes the warning.
  const changes = getChanges(original, draft)
  const dirty = Object.keys(changes).length > 0
  const errors = { ...serverErrors, ...validateDraft(draft) }
  const blocker = useDraftProtection(dirty, save.isPending)
  const [cancelling, setCancelling] = useState(false)
  const leaving = blocker.state === 'blocked' && !save.isPending

  // Wait for React to render the response before directing focus to the feedback.
  useEffect(() => {
    if (!save.isError) return
    const field = fields.find(({ name }) => serverErrors[name])
    if (field) document.getElementById(field.name)?.focus()
    else notice.current?.focus()
  }, [save.isError, serverErrors])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || blocked || waiting) return
    setTouched(Object.fromEntries(fields.map(({ name }) => [name, true])))
    // Reveal all errors on submit, moving keyboard focus to the first invalid field.
    const invalid = fields.find(({ name }) => errors[name])
    if (invalid) {
      const input = event.currentTarget.elements.namedItem(invalid.name)
      if (input instanceof HTMLInputElement) input.focus()
      return
    }

    // Only a confirmed save closes the form. Failures leave both snapshots in place.
    save.mutate({ version: original.version, changes }, {
      onSuccess: () => onFinish(true),
      onError: error => {
        if (error instanceof ContactSaveError && 'fieldErrors' in error.problem) {
          setServerErrors(error.problem.fieldErrors)
        }
      },
    })
  }

  return (
    <form noValidate aria-label="Edit contact" onSubmit={submit} aria-busy={save.isPending}>
      <div className="profile-fields edit-fields">
        {fields.map(({ name, label, type, autoComplete }) => {
          const error = touched[name] && errors[name]
          const required = name === 'firstName' || name === 'lastName'
          return (
            <div key={name}>
              <label className="field-label" htmlFor={name}>{label}{required && <span aria-hidden="true"> *</span>}</label>
              <input
                id={name} name={name} type={type} autoComplete={autoComplete}
                readOnly={blocked} required={required} value={draft[name]}
                // eslint-disable-next-line jsx-a11y/no-autofocus -- Focus follows the user's click on Edit, not page load.
                autoFocus={name === 'firstName'}
                aria-invalid={Boolean(error)} aria-describedby={error ? name + '-error' : undefined}
                onBlur={() => setTouched(previous => ({ ...previous, [name]: true }))}
                onChange={event => {
                  const value = event.currentTarget.value
                  setDraft(previous => ({ ...previous, [name]: value }))
                  // Editing a different field cannot resolve a duplicate email.
                  if (serverErrors[name]) setServerErrors(previous => ({ ...previous, [name]: undefined }))
                  if (save.isError) save.reset()
                }}
              />
              {error && <p role="alert" className="hint invalid" id={name + '-error'}>{error}</p>}
            </div>
          )
        })}
      </div>
      {save.isError && (
        <p className="save-error" role="alert" tabIndex={-1} ref={notice}>
          {latest ? 'Review the newer version below. Your draft is preserved.'
            : problem?.message ?? 'Could not confirm the save. Your draft is here. Try saving again.'}
        </p>
      )}
      {latest && (
        <ContactReview original={original} draft={draft} latest={latest} onApply={merged => {
          // A reviewed version becomes the new baseline. Save still requires a separate click.
          onReview(latest)
          setDraft(merged)
          save.reset()
          if (Object.keys(getChanges(latest, merged)).length === 0) onFinish(false)
          else document.getElementById('firstName')?.focus()
        }} />
      )}
      <div className="edit-actions">
        <p className="status" role="status">
          {save.isPending ? 'Saving…' : dirty ? 'Unsaved changes' : 'No changes'}
        </p>
        <Button variant="secondary" disabled={save.isPending} onClick={() => {
          if (dirty) setCancelling(true)
          else onFinish(false)
        }}>Cancel</Button>
        <Button type="submit" disabled={!dirty || blocked || waiting}>Save changes</Button>
      </div>
      {/* Cancel and in-app navigation both end the draft, so they share one confirmation. */}
      <ConfirmDialog open={cancelling || leaving} title="Discard unsaved changes?"
        message="Your edits to this contact will be lost." confirmLabel="Discard changes" cancelLabel="Keep editing"
        onCancel={() => {
          setCancelling(false)
          if (blocker.state === 'blocked') blocker.reset()
        }}
        onConfirm={() => {
          if (blocker.state === 'blocked') blocker.proceed()
          else onFinish(false)
        }} />
    </form>
  )
}
