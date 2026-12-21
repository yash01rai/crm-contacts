import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startTestApi } from './test-api.js'

// Use independent seed IDs for writes so the tests do not depend on execution order.
const { baseUrl, database } = await startTestApi()
const url = (id: string) => `${baseUrl}/seed-contact-${id}`
const get = async (path: string) => (await fetch(path)).json()
const activity = (id: string) => get(url(id) + '/activity')

async function send(id: string, body: string) {
  const response = await fetch(url(id), {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body,
  })
  return { status: response.status, data: await response.json() }
}

function patch(id: string, changes: unknown, version = 1) {
  return send(id, JSON.stringify({ version, changes }))
}

test('partial edit updates search keys, preserves omitted fields and emits one event', async () => {
  const original = await get(url('01'))
  const result = await patch('01', {
    lastName: ' Sharma ', email: ' AMARA@EXAMPLE.COM ', phone: '+1 (212) 555-1010',
  })
  assert.equal(result.status, 200)
  assert.deepEqual(result.data, {
    ...original, lastName: 'Sharma', email: 'amara@example.com', phone: '+1 (212) 555-1010',
    version: 2, updatedAt: result.data.updatedAt,
  })
  assert.ok(result.data.updatedAt > original.updatedAt)
  assert.deepEqual(await get(url('01')), result.data)
  for (const q of ['amara%20sharma', '2125551010']) {
    assert.deepEqual((await get(baseUrl + '?q=' + q)).contacts, [result.data])
  }
  assert.deepEqual((await get(baseUrl + '?q=amara%20okafor')).contacts, [])
  const events = await activity('01')
  assert.equal(events.length, 1)
  assert.equal(events[0].type, 'CONTACT_UPDATED')
  assert.equal(events[0].contactId, original.id)
  assert.ok(events[0].id)
  assert.equal(new Date(events[0].createdAt).toISOString(), events[0].createdAt)
})

test('null and blanks clear optional fields and obsolete phone search digits', async () => {
  const result = await patch('02', { phone: null, company: '  ', email: '' })
  assert.equal(result.status, 200)
  for (const field of ['phone', 'company', 'email']) assert.equal(result.data[field], null)
  assert.deepEqual((await get(baseUrl + '?q=4155550101')).contacts, [])
})

test('normalized no-op leaves timestamp, version and history untouched', async () => {
  const original = await get(url('03'))
  const result = await patch('03', { firstName: ' Casey ', email: original.email.toUpperCase() })
  assert.deepEqual(result, { status: 200, data: original })
  assert.deepEqual(await activity('03'), [])
})

test('malformed, oversized, protected and invalid input never mutates the contact', async () => {
  const original = await get(url('04'))
  for (const body of [
    '{', '{}', '{"version":1,"changes":{"id":"x"}}', '{"version":1,"changes":{"phone":null},"extra":1}',
    ...[0, -1, 1.1, '1'].map(version => JSON.stringify({ version, changes: { company: null } })),
  ]) {
    const result = await send('04', body)
    assert.equal(result.status, 400)
    assert.equal(result.data.code, 'VALIDATION_ERROR')
  }
  assert.equal((await patch('04', {})).status, 400)
  assert.equal((await patch('04', { company: 'a'.repeat(17000) })).status, 413)
  const invalid = { firstName: ' ', lastName: null, company: 'x'.repeat(201), phone: 'hello', email: 'bad' }
  const result = await patch('04', invalid)
  assert.equal(result.status, 400)
  for (const field of Object.keys(invalid)) assert.ok(result.data.fieldErrors[field])
  assert.deepEqual(await get(url('04')), original)
  assert.deepEqual(await activity('04'), [])
})

test('email uniqueness is enforced after normalization and leaves the old record intact', async () => {
  const original = await get(url('05'))
  const result = await patch('05', { email: ' CASEY.MORGAN.3@EXAMPLE.COM ', firstName: 'Changed' })
  assert.equal(result.status, 409)
  assert.equal(result.data.code, 'EMAIL_IN_USE')
  assert.ok(result.data.fieldErrors.email)
  assert.deepEqual(await get(url('05')), original)
  assert.deepEqual(await activity('05'), [])
})

test('competing HTTP requests produce one winner, a reviewable conflict and a safe retry', async () => {
  const attempts = await Promise.all([
    patch('06', { company: 'First' }), patch('06', { company: 'Second' }),
  ])
  assert.deepEqual(attempts.map(attempt => attempt.status).sort(), [200, 409])
  const saved = attempts.find(attempt => attempt.status === 200)!.data
  const conflict = attempts.find(attempt => attempt.status === 409)!.data
  assert.equal(saved.version, 2)
  assert.equal(conflict.code, 'STALE_CONTACT_VERSION')
  assert.deepEqual(conflict.latest, saved)
  assert.deepEqual(await get(url('06')), saved)
  // Even an identical replay must check its version before the no-op shortcut.
  assert.equal((await patch('06', { company: saved.company })).status, 409)
  assert.equal((await activity('06')).length, 1)
  const retry = await patch('06', { company: 'Reviewed' }, conflict.latest.version)
  assert.equal(retry.status, 200)
  assert.equal(retry.data.version, 3)
  assert.equal(retry.data.company, 'Reviewed')
  assert.equal((await activity('06')).length, 2)
})

test('failed activity insert rolls back the edit and version', async t => {
  const original = await get(url('07'))
  // Force a real SQLite failure after the contact update, scoped to this fixture.
  await database.$executeRawUnsafe(`CREATE TRIGGER fail_event BEFORE INSERT ON ContactActivity
    WHEN NEW.contactId = 'seed-contact-07' BEGIN SELECT RAISE(ABORT, 'test failure'); END`)
  t.after(async () => { await database.$executeRawUnsafe('DROP TRIGGER fail_event') })
  const log = t.mock.method(console, 'error', () => {})
  const result = await patch('07', { company: 'Must roll back' })
  assert.equal(result.status, 500)
  assert.equal(result.data.code, 'INTERNAL_ERROR')
  assert.equal(log.mock.callCount(), 1)
  assert.deepEqual(await get(url('07')), original)
  assert.deepEqual(await activity('07'), [])
})

test('history is contact scoped, capped at 20 and ordered by time then ID', async () => {
  const contactId = 'seed-contact-08'
  await database.contactActivity.createMany({
    data: Array.from({ length: 22 }, (_, i) => ({
      id: String(i + 10), contactId, type: 'TAG_ADDED' as const,
      createdAt: new Date(i === 0 ? '2026-02-01' : '2026-01-01'),
    })),
  })
  const events = await activity('08')
  assert.deepEqual(events.map((event: { id: string }) => event.id),
    ['10', ...Array.from({ length: 19 }, (_, i) => String(31 - i))])
})

test('a missing contact is distinct from an empty history', async () => {
  assert.deepEqual(await activity('09'), [])
  const missing = await fetch(url('99') + '/activity')
  assert.equal(missing.status, 404)
  const update = await patch('99', { company: 'Missing' })
  assert.equal(update.status, 404)
  assert.deepEqual(update.data, await missing.json())
})
