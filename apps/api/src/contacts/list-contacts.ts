import type { ContactListCriteria, ContactListResponse, ContactOptions } from '@crm/contracts'
import { Prisma } from '../generated/prisma/client.js'
import { database } from '../lib/database.js'
import { contactFields, toContact } from './contact.js'
import { normalizeSearchText, phoneDigits } from './normalize.js'
import { encodeCursor, firstPage, type Boundary, type PageRequest } from './pagination.js'

export async function getContactOptions(): Promise<ContactOptions> {
  // Let SQLite deduplicate company names before sending rows to the API.
  const [companies, tags] = await database.$transaction([
    database.$queryRaw<Array<{ company: string }>>`
      SELECT DISTINCT company FROM Contact
      WHERE company IS NOT NULL AND trim(company) <> ''
      ORDER BY company COLLATE NOCASE, company
    `,
    database.tag.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ])
  return { companies: companies.map((row) => row.company), tags }
}

function listConditions({ q, company, tagId }: ContactListCriteria) {
  const conditions: Prisma.Sql[] = []
  const query = normalizeSearchText(q)
  if (query) {
    // Digits embedded in an email should never match unrelated phone numbers.
    const digits = phoneDigits(query)
    const phoneQuery = digits.length >= 2 && /^[\d\s()+.-]+$/.test(query) ? digits : null
    // Group all literal substring alternatives so both filters apply to every match.
    conditions.push(Prisma.sql`(
      instr(searchName, ${query}) > 0 OR instr(email, ${query}) > 0
      OR instr(phoneDigits, ${phoneQuery}) > 0
    )`)
  }
  if (company) conditions.push(Prisma.sql`company = ${company}`)
  if (tagId) {
    // Test membership only. The detail query still returns every assigned tag.
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM ContactTag WHERE contactId = Contact.id AND tagId = ${tagId}
    )`)
  }
  return conditions
}

function whereClause(conditions: Prisma.Sql[]) {
  return conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty
}

function sortColumn(sort: PageRequest['sort']) {
  return sort === 'name' ? Prisma.sql`searchName` : Prisma.sql`createdAt`
}

// A backward scan finds the closest preceding rows. Both components of the
// sort pair must switch directions together, including the unique tie-breaker.
function pageQuery(criteria: ContactListCriteria, page: PageRequest) {
  const conditions = listConditions(criteria)
  const ascending = page.backwards ? page.order === 'desc' : page.order === 'asc'
  const direction = ascending ? Prisma.sql`ASC` : Prisma.sql`DESC`
  const column = sortColumn(page.sort)
  if (page.boundary) {
    const { value, id } = page.boundary
    const comparison = ascending ? Prisma.sql`>` : Prisma.sql`<`
    conditions.push(Prisma.sql`(${column}, id) ${comparison} (${value}, ${id})`)
  }

  // Preserve SQLite's exact timestamp spelling in the cursor. ISO conversion
  // can change +00:00 to Z and break equality at a tied timestamp.
  return Prisma.sql`
    SELECT id, CAST(${column} AS TEXT) AS value FROM Contact
    ${whereClause(conditions)}
    ORDER BY ${column} ${direction}, id ${direction}
    LIMIT ${page.limit}
  `
}

// Locate the page from its first row. Live edits can make the requested boundary's position stale.
function positionQuery(criteria: ContactListCriteria, page: PageRequest, first?: Boundary) {
  const comparison = page.order === 'asc' ? Prisma.sql`<` : Prisma.sql`>`
  // An empty page lies before every match when moving backwards, and after them all otherwise.
  const precedes = first
    ? Prisma.sql`(${sortColumn(page.sort)}, id) ${comparison} (${first.value}, ${first.id})`
    : page.backwards ? Prisma.sql`FALSE` : Prisma.sql`TRUE`
  return Prisma.sql`
    SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE ${precedes}) AS preceding FROM Contact
    ${whereClause(listConditions(criteria))}
  `
}

export async function listContacts(
  criteria: ContactListCriteria,
  page = firstPage(criteria),
): Promise<ContactListResponse> {
  // Keep the page, its position and the contact details on the same database snapshot.
  return database.$transaction(async (transaction) => {
    const visible = await transaction.$queryRaw<Boundary[]>(pageQuery(criteria, page))
    if (page.backwards) visible.reverse()

    const first = visible[0]
    const last = visible.at(-1)
    const [position] = await transaction.$queryRaw<Array<{ total: bigint; preceding: bigint }>>(
      positionQuery(criteria, page, first),
    )
    // SQLite counts arrive as bigint, which JSON cannot represent.
    const total = Number(position?.total ?? 0)
    const offset = Number(position?.preceding ?? 0)
    // The same counts decide both links, so navigation always agrees with the displayed position.
    const pagination = {
      previousCursor: first && offset > 0 ? encodeCursor(page.context, first) : null,
      nextCursor: last && offset + visible.length < total ? encodeCursor(page.context, last) : null,
      total,
      offset,
    }
    if (!visible.length) return { contacts: [], pagination }

    // IN does not preserve ID order. Reapply the display order when loading all tags.
    const orderBy = page.sort === 'name' ? { searchName: page.order } : { createdAt: page.order }
    const rows = await transaction.contact.findMany({
      where: { id: { in: visible.map(({ id }) => id) } },
      orderBy: [orderBy, { id: page.order }],
      select: contactFields,
    })
    return { contacts: rows.map(toContact), pagination }
  })
}
