import type { ContactListResponse } from '@crm/contracts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startTestApi } from './test-api.js'

const { database, baseUrl } = await startTestApi()

// Seed names and dates normally sort in lockstep. Move Sam to the front by
// name only, so sorting by the wrong column will fail these assertions.
await database.contact.update({
  where: { id: 'seed-contact-18' },
  data: { firstName: 'Aaron', searchName: 'aaron taylor' },
})


async function getPage(params: Record<string, string>): Promise<ContactListResponse> {
  const response = await fetch(`${baseUrl}?${new URLSearchParams(params)}`)
  assert.equal(response.status, 200)
  return response.json()
}

// Compare seed numbers for readable ordering assertions.
function ids(page: ContactListResponse) {
  return page.contacts.map((row) => Number(row.id.slice(-2)))
}

for (const sort of ['name', 'createdAt']) {
  for (const order of ['asc', 'desc']) {
    test(`${sort} ${order} visits each ID once and Previous restores every page`, async () => {
      const params = { sort, order, limit: '5' }
      const expected = Array.from({ length: 18 }, (_, i) => i + 1)
      if (sort === 'name') expected.unshift(expected.pop()!)
      if (order === 'desc') expected.reverse()

      let page = await getPage(params)
      assert.equal(page.pagination.previousCursor, null)
      // A bounded loop fails visibly on missing, duplicate or endless cursors.
      for (let start = 0; start < expected.length; start += 5) {
        assert.deepEqual(ids(page), expected.slice(start, start + 5))
        assert.deepEqual([page.pagination.offset, page.pagination.total], [start, 18])
        if (start + 5 < expected.length) {
          const after = page.pagination.nextCursor
          assert.ok(after)
          page = await getPage({ ...params, after })
        }
      }
      assert.equal(page.pagination.nextCursor, null)
      for (const start of [10, 5, 0]) {
        const before = page.pagination.previousCursor
        assert.ok(before)
        page = await getPage({ ...params, before })
        assert.deepEqual(ids(page), expected.slice(start, start + 5))
        assert.deepEqual([page.pagination.offset, page.pagination.total], [start, 18])
        assert.ok(page.pagination.nextCursor)
      }
      assert.equal(page.pagination.previousCursor, null)
    })
  }
}

test('a tied name across one-row pages preserves both Caseys and their tags', async () => {
  const params = { q: 'Casey', limit: '1' }
  const first = await getPage(params)
  assert.deepEqual(ids(first), [3])
  assert.ok(first.pagination.nextCursor)
  const second = await getPage({ ...params, after: first.pagination.nextCursor })
  assert.deepEqual(ids(second), [4])
  assert.equal(second.contacts[0]?.tags[0]?.name, 'Prospect')
  assert.equal(second.pagination.nextCursor, null)
  assert.ok(second.pagination.previousCursor)
  assert.deepEqual(ids(await getPage({ ...params, before: second.pagination.previousCursor })), [3])
})

test('filters apply before page boundaries, including exact and empty pages', async () => {
  const params = { company: 'Fieldwork Studio', tagId: 'customer', q: 'example.com', limit: '1' }
  const only = await getPage(params)
  assert.deepEqual(ids(only), [3])
  assert.deepEqual(only.pagination, { previousCursor: null, nextCursor: null, total: 1, offset: 0 })
  const empty = await getPage({ ...params, q: 'missing' })
  assert.deepEqual(empty.contacts, [])
  assert.deepEqual(empty.pagination, { ...only.pagination, total: 0 })
  const first = await getPage({ tagId: 'customer', limit: '3' })
  assert.deepEqual(ids(first), [1, 3, 5])
  // Contacts outside the filter count towards neither figure.
  const customers = await database.contactTag.count({ where: { tagId: 'customer' } })
  assert.deepEqual([first.pagination.offset, first.pagination.total], [0, customers])
  assert.ok(first.pagination.nextCursor)
  const second = await getPage({ tagId: 'customer', limit: '3', after: first.pagination.nextCursor })
  assert.deepEqual(ids(second), [8, 10, 13])
  assert.deepEqual([second.pagination.offset, second.pagination.total], [3, customers])
})

test('existing clients receive all 18 seed contacts without pagination parameters', async () => {
  const page = await getPage({})
  assert.equal(page.contacts.length, 18)
  assert.equal(page.contacts[0]?.firstName, 'Aaron')
  assert.deepEqual(page.pagination, { previousCursor: null, nextCursor: null, total: 18, offset: 0 })
})

test('reject invalid sorting, repeated values, malformed and mismatched cursors', async () => {
  const { pagination } = await getPage({ limit: '3' })
  const token = pagination.nextCursor
  assert.ok(token)
  for (const query of [
    'sort=company', 'sort=name&sort=name', 'order=sideways', 'limit=0', 'limit=26',
    'limit=1.5', 'limit=1&limit=2', 'before=', 'after=bad!', 'after=e30',
    'after=a&after=b', 'before=a&after=b', `limit=4&after=${token}`,
    ...['sort=createdAt', 'order=desc', 'q=Amara', 'company=Other', 'tagId=vip']
      .map((change) => `limit=3&after=${token}&${change}`),
  ]) {
    const response = await fetch(`${baseUrl}?${query}`)
    assert.equal(response.status, 400, query)
    assert.match((await response.json()).code, /^INVALID_(SORT|LIMIT|CURSOR)$/)
  }
})

test('position and links follow live data when contacts change between requests', async () => {
  const params = { company: 'Drift', limit: '2' }
  const add = (name: string) => database.contact.create({
    data: { firstName: name, lastName: 'Drift', searchName: `${name} drift`, company: 'Drift' },
  })
  const names = (page: ContactListResponse) => page.contacts.map((row) => row.firstName)
  const remove = (firstName: string[]) =>
    database.contact.deleteMany({ where: { company: 'Drift', firstName: { in: firstName } } })
  try {
    for (const name of ['b', 'c', 'd', 'e']) await add(name)
    const after = (await getPage(params)).pagination.nextCursor!
    const before = (await getPage({ ...params, after })).pagination.previousCursor!

    // A contact added ahead of the cursor moves the same page along without repeating a row.
    await add('a')
    const shifted = await getPage({ ...params, after })
    assert.deepEqual(names(shifted), ['d', 'e'])
    assert.deepEqual([shifted.pagination.offset, shifted.pagination.total], [3, 5])
    assert.equal(shifted.pagination.nextCursor, null)

    // Once every earlier contact is gone this is the first page, so Previous has nowhere to go.
    await remove(['a', 'b', 'c'])
    const start = await getPage({ ...params, after })
    assert.deepEqual(names(start), ['d', 'e'])
    assert.deepEqual(start.pagination, { previousCursor: null, nextCursor: null, total: 2, offset: 0 })

    // Empty pages still report which side of the matches they fall on.
    const beforeAll = await getPage({ ...params, before })
    assert.deepEqual(beforeAll.pagination, { previousCursor: null, nextCursor: null, total: 2, offset: 0 })
    await remove(['d', 'e'])
    await add('a')
    const pastEnd = await getPage({ ...params, after })
    assert.deepEqual(names(pastEnd), [])
    assert.deepEqual(pastEnd.pagination, { previousCursor: null, nextCursor: null, total: 1, offset: 1 })
  } finally {
    await database.contact.deleteMany({ where: { company: 'Drift' } })
  }
})
