import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApi } from './test-api.js'

const { baseUrl, database } = await startTestApi()
const id = (n: number) => 'seed-contact-' + String(n).padStart(2, '0')
const get = async (n: number, suffix = '') => (await fetch(baseUrl + '/' + id(n) + suffix)).json()
const tag = (n: number, method: string, name = 'lead') =>
  fetch(baseUrl + '/' + id(n) + '/tags/' + name, { method })
const bulk = (contactIds: string[], tagId = 'vip') => fetch(baseUrl + '/bulk-tags', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contactIds, tagId }),
})

test('repeat add and remove change version and activity exactly once per transition', async () => {
  const original = await get(1)
  for (const method of ['PUT', 'DELETE']) {
    const first = await (await tag(1, method)).json()
    const repeated = await (await tag(1, method)).json()
    assert.equal(first.version, method === 'PUT' ? 2 : 3)
    assert.deepEqual(repeated, first)
    assert.ok(first.updatedAt > original.updatedAt)
  }
  assert.deepEqual((await get(1)).tags, original.tags)
  const history = await get(1, '/activity')
  assert.equal(history.length, 2)
  assert.deepEqual(history.map((event: { type: string }) => event.type).sort(), ['TAG_ADDED', 'TAG_REMOVED'])
  assert.equal(history[0].tagName, 'Lead')
})

test('mixed bulk selection updates only missing memberships and rejects stale profile writes', async () => {
  const before = await get(10)
  const ids = [id(2), id(3), id(10)]
  assert.deepEqual(await (await bulk(ids)).json(), { added: 2, alreadyAssigned: 1 })
  assert.deepEqual(await (await bulk(ids)).json(), { added: 0, alreadyAssigned: 3 })
  assert.deepEqual(await get(10), before)
  for (const n of [2, 3]) {
    assert.equal((await get(n)).version, 2)
    assert.equal((await get(n, '/activity')).length, 1)
  }
  const stale = await fetch(baseUrl + '/' + id(2), {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: 1, changes: { company: 'Stale' } }),
  })
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).code, 'STALE_CONTACT_VERSION')
})

test('invalid targets, duplicates, empty or oversized batches cannot partially update contacts', async () => {
  const before = await get(4)
  for (const ids of [[], [id(4), id(4)], Array.from({ length: 26 }, (_, n) => id(n))]) {
    assert.equal((await bulk(ids)).status, 400)
  }
  assert.equal((await bulk([id(4), id(99)])).status, 404)
  assert.equal((await bulk([id(4)], 'unknown')).status, 404)
  assert.equal((await tag(4, 'PUT', 'unknown')).status, 404)
  assert.equal((await tag(99, 'DELETE')).status, 404)
  assert.deepEqual(await get(4), before)
  assert.deepEqual(await get(4, '/activity'), [])
})

test('one failed event rolls back all bulk membership and version changes', async t => {
  const originals = await Promise.all([get(5), get(6)])
  await database.$executeRawUnsafe(`CREATE TRIGGER fail_bulk BEFORE INSERT ON ContactActivity
    WHEN NEW.contactId = 'seed-contact-06' BEGIN SELECT RAISE(ABORT, 'test failure'); END`)
  t.after(async () => { await database.$executeRawUnsafe('DROP TRIGGER fail_bulk') })
  t.mock.method(console, 'error', () => {})
  assert.equal((await bulk([id(5), id(6)])).status, 500)
  assert.deepEqual(await Promise.all([get(5), get(6)]), originals)
  assert.deepEqual(await Promise.all([get(5, '/activity'), get(6, '/activity')]), [[], []])
})
