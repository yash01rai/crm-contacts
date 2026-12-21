import type { Contact } from '@crm/contracts'
import type { Prisma } from '../generated/prisma/client.js'
import { database } from '../lib/database.js'

// Share a field allowlist so both endpoints keep searchName and phoneDigits private.
export const contactFields = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  company: true,
  createdAt: true,
  updatedAt: true,
  version: true,
  // Follow the join table to the tag and keep the display order predictable.
  tags: {
    orderBy: { tag: { name: 'asc' } },
    select: { tag: { select: { id: true, name: true } } },
  },
} satisfies Prisma.ContactSelect

// Derive the database row type directly from the selection above.
type ContactRow = Prisma.ContactGetPayload<{ select: typeof contactFields }>

export function toContact({ tags, createdAt, updatedAt, ...fields }: ContactRow): Contact {
  // The API exposes ISO timestamps and flat tag objects, independent of the join table.
  return {
    ...fields,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    tags: tags.map(({ tag }) => tag),
  }
}

export async function getContactById(id: string): Promise<Contact | null> {
  // The primary key identifies one contact even when names or timestamps match.
  const row = await database.contact.findUnique({ where: { id }, select: contactFields })
  return row ? toContact(row) : null
}
