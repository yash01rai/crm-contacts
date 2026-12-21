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

// A backward scan finds the closest preceding rows. Both components of the
// sort pair must switch directions together, including the unique tie-breaker.
function pageQuery(criteria: ContactListCriteria, page: PageRequest) {
  const conditions = listConditions(criteria)
  const ascending = page.backwards ? page.order === 'desc' : page.order === 'asc'
  const direction = ascending ? Prisma.sql`ASC` : Prisma.sql`DESC`
  const column = page.sort === 'name' ? Prisma.sql`searchName` : Prisma.sql`createdAt`
  if (page.boundary) {
    const { value, id } = page.boundary
    const comparison = ascending ? Prisma.sql`>` : Prisma.sql`<`
    conditions.push(Prisma.sql`(${column}, id) ${comparison} (${value}, ${id})`)
  }

  // Preserve SQLite's exact timestamp spelling in the cursor. ISO conversion
  // can change +00:00 to Z and break equality at a tied timestamp.
  const where = conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty
  return Prisma.sql`
    SELECT id, CAST(${column} AS TEXT) AS value FROM Contact
    ${where}
    ORDER BY ${column} ${direction}, id ${direction}
    LIMIT ${page.limit + 1}
  `
}

export async function listContacts(
  criteria: ContactListCriteria,
  page = firstPage(criteria),
): Promise<ContactListResponse> {
  // Keep the boundary lookup and contact details on the same database snapshot.
  return database.$transaction(async (transaction) => {
    const matches = await transaction.$queryRaw<Boundary[]>(pageQuery(criteria, page))
    // The extra match only signals another page. Trim it before reversing the scan.
    const more = matches.length > page.limit
    const visible = matches.slice(0, page.limit)
    if (page.backwards) visible.reverse()

    const first = visible[0]
    const last = visible.at(-1)
    const hasPrevious = page.backwards ? more : Boolean(page.boundary)
    const hasNext = page.backwards ? Boolean(page.boundary) : more
    const pagination = {
      previousCursor: first && hasPrevious ? encodeCursor(page.context, first) : null,
      nextCursor: last && hasNext ? encodeCursor(page.context, last) : null,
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
