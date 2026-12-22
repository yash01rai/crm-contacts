import type { ContactListResponse } from '@crm/contracts'

type PageFacts = Pick<ContactListResponse['pagination'], 'offset' | 'total'>

// Cursors have no page number, so derive one from the server's counts. Edits can leave a short
// first page. Rounding both sides up keeps the number equal to the Previous clicks needed to reach
// the start plus one, so page 1 never offers Previous and the last page never offers Next.
export function pagePosition({ offset, total }: PageFacts, rows: number, limit: number) {
  if (!rows) return null
  const end = offset + rows
  const page = Math.ceil(offset / limit) + 1
  return { start: offset + 1, end, page, pages: page + Math.ceil((total - end) / limit) }
}
