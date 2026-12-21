import type { Contact, ContactChanges } from '@crm/contracts'

// One field list controls input order, labels and which values can enter the draft.
export const fields = [
  { name: 'firstName', label: 'First name', type: 'text', autoComplete: 'given-name' },
  { name: 'lastName', label: 'Last name', type: 'text', autoComplete: 'family-name' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel', autoComplete: 'tel' },
  { name: 'company', label: 'Company', type: 'text', autoComplete: 'organization' },
] as const

export type Field = typeof fields[number]['name']
export type ContactDraft = Record<Field, string>

// Controlled inputs always receive strings, even for contacts without an email or phone.
export function createDraft(contact: Contact): ContactDraft {
  return {
    firstName: contact.firstName,
    lastName: contact.lastName,
    email: contact.email ?? '',
    phone: contact.phone ?? '',
    company: contact.company ?? '',
  }
}

// Preserve raw typing in React. Compare canonical values only when deriving the patch.
function normalize(draft: ContactDraft): Required<ContactChanges> {
  return {
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    email: draft.email.trim().toLowerCase() || null,
    phone: draft.phone.trim() || null,
    company: draft.company.trim() || null,
  }
}

export function getChanges(original: Contact, draft: ContactDraft): ContactChanges {
  const before = normalize(createDraft(original))
  const after = normalize(draft)
  const changes: ContactChanges = {}
  for (const { name } of fields) {
    // Omitted keys mean unchanged. A cleared optional field must explicitly carry null.
    if (after[name] !== before[name]) Object.assign(changes, { [name]: after[name] })
  }
  return changes
}

// Start from the latest record so untouched local fields never undo another editor's work.
export function compareDraft(original: Contact, draft: ContactDraft, latest: Contact) {
  const local = getChanges(original, draft)
  const remote = getChanges(original, createDraft(latest))
  const merged = createDraft(latest)
  const conflicts: Field[] = []
  for (const { name } of fields) {
    if (!(name in local)) continue
    merged[name] = draft[name]
    if (name in remote && local[name] !== remote[name]) conflicts.push(name)
  }
  return { merged, conflicts, remote }
}

// Tags save separately from the draft, but changing one also advances the contact version.
// Report the difference so a conflict caused only by tags can explain itself.
export function compareTags(original: Contact, latest: Contact) {
  const missingFrom = (contact: Contact) => (tag: Contact['tags'][number]) =>
    !contact.tags.some(({ id }) => id === tag.id)
  return {
    added: latest.tags.filter(missingFrom(original)),
    removed: original.tags.filter(missingFrom(latest)),
  }
}

// These checks give quick feedback. Only the server can decide email uniqueness.
export function validateDraft(draft: ContactDraft) {
  const errors: Partial<Record<Field, string>> = {}
  const values = normalize(draft)
  for (const { name, label } of fields) {
    const value = values[name]
    if (/[\x00-\x1f\x7f]/.test(draft[name])) {
      errors[name] = 'Remove control characters.'
    } else if (name === 'firstName' || name === 'lastName') {
      if (!value) errors[name] = `${label} is required.`
      else if (value.length > 100) errors[name] = 'Use at most 100 characters.'
    } else if (value && name === 'email') {
      if (value.length > 254 || !/^(?!\.)(?!.*\.\.)[a-z0-9_'+.-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(value)) {
        errors.email = 'Enter a valid email address, such as name@example.com.'
      }
    } else if (value && name === 'phone') {
      const digits = value.replace(/\D/g, '')
      if (!/^\+?[\d ().-]+$/.test(value) || digits.length < 7 || digits.length > 15) {
        errors.phone = 'Enter 7–15 digits with optional phone formatting.'
      }
    } else if (value && name === 'company' && value.length > 200) {
      errors.company = 'Use at most 200 characters.'
    }
  }
  return errors
}
