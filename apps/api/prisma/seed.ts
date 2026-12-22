import { normalizeSearchText, phoneDigits } from '../src/contacts/normalize.js'
import { database } from '../src/lib/database.js'
import { demoContacts } from './demo-contacts.js'

// Fixed IDs let the contact fixtures reference the same tags on every run.
const tags = [
  { id: 'customer', name: 'Customer' },
  { id: 'lead', name: 'Lead' },
  { id: 'prospect', name: 'Prospect' },
  { id: 'vip', name: 'VIP' },
]

// Duplicate names, missing values, and different tag combinations exercise list edge cases.
const contacts = [
  { firstName: 'Amara', lastName: 'Okafor', company: 'Fieldwork Studio', tags: ['customer', 'vip'] },
  { firstName: 'Anika', lastName: 'Shah', company: 'Harbor Labs', tags: ['lead'] },
  { firstName: 'Casey', lastName: 'Morgan', company: 'Fieldwork Studio', tags: ['customer'] },
  { firstName: 'Casey', lastName: 'Morgan', company: 'Northline Health', tags: ['prospect'] },
  { firstName: 'Daniel', lastName: 'Kim', company: 'Northline Health', tags: ['customer'] },
  { firstName: 'Ella', lastName: 'Martin', company: 'Evergreen Supply', tags: ['lead'] },
  { firstName: 'Farah', lastName: 'Hassan', company: 'Harbor Labs', tags: ['prospect'] },
  { firstName: 'Gabriel', lastName: 'Costa', company: 'Evergreen Supply', tags: ['customer'] },
  { firstName: 'Hannah', lastName: 'Park', company: null, tags: [] },
  { firstName: 'Imani', lastName: 'Reed', company: 'Northline Health', tags: ['customer', 'vip'] },
  { firstName: 'Jonah', lastName: 'Brooks', company: 'Harbor Labs', tags: ['lead'] },
  { firstName: 'Keiko', lastName: 'Tanaka', company: 'Fieldwork Studio', tags: ['prospect'] },
  { firstName: 'Leah', lastName: 'Nguyen', company: 'Evergreen Supply', tags: ['customer'] },
  { firstName: 'Mateo', lastName: 'Rivera', company: 'Harbor Labs', tags: ['lead'] },
  { firstName: 'Nadia', lastName: 'Petrov', company: 'Fieldwork Studio', tags: [] },
  { firstName: 'Owen', lastName: 'Kelly', company: null, tags: ['prospect'] },
  { firstName: 'Priya', lastName: 'Raman', company: 'Northline Health', tags: ['customer'] },
  { firstName: 'Sam', lastName: 'Taylor', company: 'Evergreen Supply', tags: ['lead', 'vip'] },
]

// Tests set SEED_SET=core to keep their fixtures small and stable.
const demo = process.env.SEED_SET === 'core' ? [] : demoContacts

async function seed() {
  // Create tags before their assignments and roll back the entire seed if a write fails.
  await database.$transaction(async (transaction) => {
    for (const tag of tags) {
      await transaction.tag.upsert({ where: { id: tag.id }, create: tag, update: {} })
    }

    for (const [index, contact] of contacts.entries()) {
      const { firstName, lastName, company } = contact
      // IDs depend on position, so append new examples to preserve existing seed identities.
      const id = `seed-contact-${String(index + 1).padStart(2, '0')}`
      // Include the sequence number so contacts with identical names have distinct emails.
      const email = index % 8 === 0
        ? null
        : `${firstName}.${lastName}.${index + 1}@example.com`.toLowerCase()
      const phone = index % 5 === 0 ? null : `+1 (415) 555-${String(100 + index).padStart(4, '0')}`
      // Give each pair the same creation date to exercise tie-breaking when sorting by date.
      const timestamp = new Date(Date.UTC(2026, 0, 1 + Math.floor(index / 2)))

      // The empty update preserves local edits and tag assignments when setup runs again.
      await transaction.contact.upsert({
        where: { id },
        update: {},
        create: {
          id,
          firstName,
          lastName,
          searchName: normalizeSearchText(`${firstName} ${lastName}`),
          email,
          phone,
          phoneDigits: phone && phoneDigits(phone),
          company,
          createdAt: timestamp,
          updatedAt: timestamp,
          tags: { create: contact.tags.map((tagId) => ({ tagId })) },
        },
      })
    }

    for (const [index, { tags: tagIds, activities, ...contact }] of demo.entries()) {
      const id = `seed-contact-${contacts.length + index + 1}`
      await transaction.contact.upsert({
        where: { id },
        update: {},
        create: {
          ...contact,
          id,
          searchName: normalizeSearchText(`${contact.firstName} ${contact.lastName}`),
          phoneDigits: contact.phone && phoneDigits(contact.phone),
          updatedAt: activities.at(-1)?.createdAt ?? contact.createdAt,
          // Every recorded change also advances the version, as it does through the API.
          version: activities.length + 1,
          tags: { create: tagIds.map((tagId) => ({ tagId })) },
          activities: { create: activities },
        },
      })
    }
  })

  console.log(`Seeded ${contacts.length + demo.length} contacts and ${tags.length} tags.`)
}

try {
  await seed()
} finally {
  // Release the database even if a fixture fails to insert.
  await database.$disconnect()
}
