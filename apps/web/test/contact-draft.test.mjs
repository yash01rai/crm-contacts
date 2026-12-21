import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareDraft, compareTags, createDraft, getChanges, validateDraft } from '../src/features/contacts/contact-draft.ts'

// Freeze the fixture so any accidental mutation of a query response fails immediately.
const original = Object.freeze({
  id: 'seed-contact-01', firstName: 'Amara', lastName: 'Okafor', version: 1,
  company: 'Fieldwork Studio', phone: null, email: null,
})

test('draft starts clean, with strings for missing values and no server-managed fields', () => {
  const draft = createDraft(original)
  assert.deepEqual(draft, {
    firstName: 'Amara', lastName: 'Okafor', company: 'Fieldwork Studio', phone: '', email: '',
  })
  assert.deepEqual(getChanges(original, draft), {})
  assert.deepEqual(validateDraft(draft), {})
})

test('editing and reverting compares canonical values without changing raw input', () => {
  const draft = createDraft(original)
  draft.company = '  Harbor Labs '
  draft.phone = ' '
  assert.deepEqual(getChanges(original, draft), { company: 'Harbor Labs' })
  assert.equal(draft.company, '  Harbor Labs ')
  draft.company = ' Fieldwork Studio '
  assert.deepEqual(getChanges(original, draft), {})
})

test('clear sends null and casing alone leaves email untouched', () => {
  const contact = { ...original, email: 'amara@example.com' }
  const draft = createDraft(contact)
  draft.email = ' AMARA@Example.com '
  draft.company = ''
  assert.deepEqual(getChanges(contact, draft), { company: null })
  draft.email = ' NEW@Example.com '
  assert.deepEqual(getChanges(contact, draft), { company: null, email: 'new@example.com' })
})

test('report all invalid fields and allow punctuation, Unicode and formatted phones', () => {
  const invalid = {
    firstName: ' ', lastName: 'a'.repeat(101), email: 'bad@', phone: '123', company: 'a'.repeat(201),
  }
  assert.deepEqual(Object.keys(validateDraft(invalid)), Object.keys(invalid))
  assert.deepEqual(validateDraft({
    firstName: 'Zoë', lastName: "O'Connor", email: 'zoe+sales@example.com',
    phone: '+1 (415) 555-0101', company: 'A'.repeat(200),
  }), {})
})

test('independent changes produce a patch relative to the reviewed version', () => {
  const latest = { ...original, company: 'Harbor Labs', version: 2 }
  const draft = { ...createDraft(original), phone: '1234567890' }
  const review = compareDraft(original, draft, latest)
  assert.deepEqual(review.conflicts, [])
  assert.equal(review.merged.company, latest.company)
  assert.deepEqual(getChanges(latest, review.merged), { phone: draft.phone })
})

test('only different overlapping edits need a choice, including a local clear', () => {
  const latest = { ...original, email: 'abc@example.com', company: 'Harbor Labs', version: 2 }
  const draft = { ...createDraft(original), email: 'ABC@example.com', company: '' }
  const review = compareDraft(original, draft, latest)
  assert.deepEqual(review.conflicts, ['company'])
  assert.deepEqual(getChanges(latest, review.merged), { company: null })
  assert.deepEqual(getChanges(latest, { ...review.merged, company: latest.company }), {})
})

test('tag differences compare identity in both directions', () => {
  const [lead, vip, customer] = ['lead', 'vip', 'customer'].map(id => ({ id, name: id }))
  const before = { ...original, tags: [lead, vip] }
  assert.deepEqual(compareTags(before, { ...before, tags: [customer, lead] }), { added: [customer], removed: [vip] })
  assert.deepEqual(compareTags(before, { ...before, tags: [vip, lead] }), { added: [], removed: [] })
})
