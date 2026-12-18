import type { ContactListCriteria, ContactListResponse } from '@crm/contracts'
import { Prisma } from '../generated/prisma/client.js'
import { database } from '../lib/database.js'
import { contactFields, toContact } from './contact.js'
import { normalizeSearchText, phoneDigits } from './normalize.js'

function listConditions({ q }: ContactListCriteria) {
  const conditions: Prisma.Sql[] = []
  const query = normalizeSearchText(q)
  if (query) {
    // Digits embedded in an email should never match unrelated phone numbers.
    const digits = phoneDigits(query)
    const phoneQuery = digits.length >= 2 && /^[\d\s()+.-]+$/.test(query) ? digits : null
    conditions.push(Prisma.sql`(
      instr(searchName, ${query}) > 0 OR instr(email, ${query}) > 0
      OR instr(phoneDigits, ${phoneQuery}) > 0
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
