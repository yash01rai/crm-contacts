import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pagePosition } from '../src/features/contacts/page-position.ts'

test('number full, partial, single and empty pages', () => {
  assert.deepEqual(pagePosition({ offset: 0, total: 39 }, 5, 5), { start: 1, end: 5, page: 1, pages: 8 })
  assert.deepEqual(pagePosition({ offset: 5, total: 39 }, 5, 5), { start: 6, end: 10, page: 2, pages: 8 })
  assert.deepEqual(pagePosition({ offset: 35, total: 39 }, 4, 5), { start: 36, end: 39, page: 8, pages: 8 })
  assert.deepEqual(pagePosition({ offset: 0, total: 5 }, 5, 5), { start: 1, end: 5, page: 1, pages: 1 })
  assert.equal(pagePosition({ offset: 0, total: 0 }, 0, 5), null)
})

test('the first and last page agree with Previous and Next at every offset', () => {
  // Live edits can shift a cursor page to any offset, including ones that are not a multiple of the limit.
  for (const total of [1, 5, 11, 39]) {
    for (let offset = 0; offset < total; offset++) {
      const rows = Math.min(5, total - offset)
      const { page, pages } = pagePosition({ offset, total }, rows, 5)
      assert.equal(page === 1, offset === 0, `offset ${offset} of ${total}`)
      assert.equal(page === pages, offset + rows === total, `offset ${offset} of ${total}`)
    }
  }
})
