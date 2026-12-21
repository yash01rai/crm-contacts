import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startTestApi } from './test-api.js'

// Use the same HTTP and database setup as pagination with an independent seed.
const { baseUrl, database } = await startTestApi()

test('detail returns the public contact shape with sorted tags, nulls and ISO dates', async () => {
  const response = await fetch(`${baseUrl}/seed-contact-01`)
  assert.equal(response.status, 200)
  // Exact equality also catches accidental exposure of internal search columns.
  assert.deepEqual(await response.json(), {
    id: 'seed-contact-01',
    firstName: 'Amara',
    lastName: 'Okafor',
    email: null,
    phone: null,
    company: 'Fieldwork Studio',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    version: 1,
    tags: [{ id: 'customer', name: 'Customer' }, { id: 'vip', name: 'VIP' }],
  })
})

test('each Casey Morgan opens by ID and matches the corresponding list item', async () => {
  const { contacts } = await (await fetch(`${baseUrl}?q=Casey`)).json()
  assert.equal(contacts.length, 2)
  for (const contact of contacts) {
    const response = await fetch(`${baseUrl}/${contact.id}`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), contact)
  }
})

test('a direct lookup reads the current version and preserves empty tags', async () => {
  // Change the fixture directly so a hardcoded initial version cannot pass.
  const id = 'seed-contact-09'
  await database.contact.update({ where: { id }, data: { version: 4 } })
  const response = await fetch(`${baseUrl}/${id}`)
  assert.equal(response.status, 200)
  const contact = await response.json()
  assert.equal(contact.version, 4)
  assert.equal(contact.company, null)
  assert.deepEqual(contact.tags, [])
})

test('an unknown ID returns a structured 404', async () => {
  const response = await fetch(`${baseUrl}/missing-contact`)
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { code: 'CONTACT_NOT_FOUND', message: 'Contact not found.' })
})

test('malformed URL encoding returns a client error', async () => {
  const response = await fetch(`${baseUrl}/%ZZ`)
  assert.equal(response.status, 400)
  assert.equal((await response.json()).code, 'INVALID_PATH')
})

test('the static options route still serves filters instead of looking up an ID', async () => {
  const response = await fetch(`${baseUrl}/options`)
  assert.equal(response.status, 200)
  const options = await response.json()
  assert.ok(options.companies.includes('Fieldwork Studio'))
  assert.ok(options.tags.some((tag: { id: string }) => tag.id === 'vip'))
})
