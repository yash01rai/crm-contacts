import type { ApiErrorResponse, ContactListCriteria, ContactPageParams } from '@crm/contracts'
import { normalizeSearchText } from './normalize.js'

export interface Boundary {
  value: string
  id: string
}

export interface PageRequest {
  sort: 'name' | 'createdAt'
  order: 'asc' | 'desc'
  limit: number
  backwards: boolean
  context: string
  boundary?: Boundary
}

// Bind a bookmark to its result set. Encoding makes it URL-safe, but the
// server still validates the contents and binds all values as SQL parameters.
export function encodeCursor(context: string, { value, id }: Boundary) {
  return Buffer.from(JSON.stringify({ context, value, id })).toString('base64url')
}

function decodeCursor(token: string, context: string, sort: PageRequest['sort']): Boundary | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return
  try {
    const bytes = Buffer.from(token, 'base64url')
    if (bytes.toString('base64url') !== token) return
    const cursor = JSON.parse(bytes.toString('utf8'))
    if (cursor?.context !== context || typeof cursor.id !== 'string' || !cursor.id ||
        typeof cursor.value !== 'string' || !cursor.value) return
    if (sort === 'createdAt' && !Number.isFinite(Date.parse(cursor.value))) return
    return { value: cursor.value, id: cursor.id }
  } catch {
    // Bad links should produce a recoverable 400 response, even for malformed JSON.
    return
  }
}

export function firstPage(
  criteria: ContactListCriteria,
  sort: PageRequest['sort'] = 'name',
  order: PageRequest['order'] = 'asc',
  limit = 25,
): PageRequest {
  // Fixed field order makes equivalent URLs share a context regardless of parameter order.
  const context = JSON.stringify([
    normalizeSearchText(criteria.q), criteria.company, criteria.tagId, sort, order, limit,
  ])
  return { sort, order, limit, backwards: false, context }
}

// Express query values are untrusted and repeated parameters arrive as arrays.
export function parsePage(
  params: Partial<Record<keyof ContactPageParams, unknown>>,
  criteria: ContactListCriteria,
): PageRequest | ApiErrorResponse {
  const { sort = 'name', order = 'asc', limit = '25', before, after } = params
  if ((sort !== 'name' && sort !== 'createdAt') || (order !== 'asc' && order !== 'desc')) {
    return { code: 'INVALID_SORT', message: 'Choose name or createdAt and asc or desc.' }
  }
  if (typeof limit !== 'string' || !/^([1-9]|1[0-9]|2[0-5])$/.test(limit)) {
    return { code: 'INVALID_LIMIT', message: 'Choose a whole page size from 1 to 25.' }
  }
  if (before !== undefined && after !== undefined) {
    return { code: 'INVALID_CURSOR', message: 'Use either before or after.' }
  }

  const page = firstPage(criteria, sort, order, Number(limit))
  const token = before ?? after
  if (token !== undefined) {
    const boundary = typeof token === 'string' && decodeCursor(token, page.context, sort)
    if (!boundary) {
      return { code: 'INVALID_CURSOR', message: 'Invalid cursor for this list. Start from the first page.' }
    }
    page.boundary = boundary
    page.backwards = before !== undefined
  }
  return page
}
