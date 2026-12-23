import type { Contact, UpdateContactRequest } from '@crm/contracts'
import { Prisma } from '../generated/prisma/client.js'
import { writeTransaction } from '../lib/database.js'
import { contactFields, getContactById, toContact } from './contact.js'
import { normalizeSearchText, phoneDigits } from './normalize.js'

type UpdateResult =
  | { status: 'saved'; contact: Contact }
  | { status: 'missing' }
  | { status: 'duplicate' }
  | { status: 'stale'; latest: Contact }

// The hosted database driver reports a unique violation as P2039 and names the column only in the message.
export function isDuplicateEmail(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' ||
    (error.code === 'P2039' && error.message.includes('UNIQUE constraint failed: Contact.email')))
}

export async function updateContact(id: string, { version, changes }: UpdateContactRequest): Promise<UpdateResult> {
  const outcome = await writeTransaction(async (tx): Promise<UpdateResult | null> => {
    // Check staleness before detecting a no-op. Even an identical draft may be outdated.
    const row = await tx.contact.findUnique({ where: { id }, select: contactFields })
    if (!row) return { status: 'missing' }
    if (row.version !== version) return { status: 'stale', latest: toContact(row) }

    const fields = Object.keys(changes) as (keyof typeof changes)[]
    if (fields.every(field => changes[field] === row[field])) {
      return { status: 'saved', contact: toContact(row) }
    }

    // Compute searchable values from the complete resulting name and phone, including clears.
    const next = { ...row, ...changes }
    let count: number
    try {
      // A pre-read alone cannot protect a write. Match and increment in the same SQL operation.
      const result = await tx.contact.updateMany({
        where: { id, version },
        data: {
          ...changes,
          searchName: normalizeSearchText(`${next.firstName} ${next.lastName}`),
          phoneDigits: next.phone ? phoneDigits(next.phone) : null,
          version: { increment: 1 },
        },
      })
      count = result.count
    } catch (error) {
      // Email is the only editable unique column. Keep activity failures out of this mapping.
      if (isDuplicateEmail(error) && changes.email) {
        return { status: 'duplicate' }
      }
      throw error
    }

    // A lost race must never produce an event. Re-read after leaving this transaction.
    if (count === 0) return null

    // If either the event or readback fails, Prisma rolls back the edit and version increment.
    await tx.contactActivity.create({ data: { contactId: id, type: 'CONTACT_UPDATED' } })
    const saved = await tx.contact.findUniqueOrThrow({ where: { id }, select: contactFields })
    return { status: 'saved', contact: toContact(saved) }
  })
  if (outcome) return outcome
  const latest = await getContactById(id)
  return latest ? { status: 'stale', latest } : { status: 'missing' }
}
