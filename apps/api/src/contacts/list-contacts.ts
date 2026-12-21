import type { ContactListCriteria, ContactListResponse, ContactOptions } from '@crm/contracts'
import { Prisma } from '../generated/prisma/client.js'
import { database } from '../lib/database.js'
import { contactFields, toContact } from './contact.js'
import { normalizeSearchText, phoneDigits } from './normalize.js'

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

export async function listContacts(criteria: ContactListCriteria): Promise<ContactListResponse> {
  const conditions = listConditions(criteria)
  const where = conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty
  return database.$transaction(async transaction => {
    const matches = await transaction.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM Contact ${where} ORDER BY searchName, id LIMIT 25
    `)
    const rows = await transaction.contact.findMany({
      where: { id: { in: matches.map(row => row.id) } },
      orderBy: [{ searchName: 'asc' }, { id: 'asc' }],
      select: contactFields,
    })
    return { contacts: rows.map(toContact) }
  })
}
