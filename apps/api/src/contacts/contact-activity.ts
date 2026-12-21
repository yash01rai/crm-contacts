import type { ContactActivity } from '@crm/contracts'
import { database } from '../lib/database.js'

export async function recentActivity(id: string): Promise<ContactActivity[] | null> {
  // Selecting through the parent distinguishes a missing contact from an empty history.
  const contact = await database.contact.findUnique({
    where: { id },
    select: {
      activities: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
      },
    },
  })
  if (!contact) return null
  return contact.activities.map(event => ({ ...event, createdAt: event.createdAt.toISOString() }))
}
