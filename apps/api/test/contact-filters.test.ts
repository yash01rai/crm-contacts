import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('filter before limiting rows and retain every tag on matching contacts', async (t) => {
  // Run the real migrations against an isolated database before importing the client.
  const directory = await mkdtemp(join(tmpdir(), 'crm-filters-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  process.env.DATABASE_URL = `file:${join(directory, 'test.db')}`
  process.env.SEED_SET = 'core'
  execFileSync(process.execPath, [process.env.npm_execpath!, 'run', 'db:init'], {
    stdio: 'inherit',
  })
  const { database } = await import('../src/lib/database.js')
  const { getContactOptions, listContacts } = await import('../src/contacts/list-contacts.js')
  try {
    // These 25 names sort before Amara. Each fails one of the two filters.
    for (let index = 0; index < 25; index++) {
      const sameCompany = index % 2 === 0
      await database.contact.create({
        data: {
          firstName: 'A',
          lastName: 'Amara',
          searchName: 'a amara',
          company: sameCompany ? 'Fieldwork Studio' : 'Other',
          tags: { create: { tagId: sameCompany ? 'customer' : 'vip' } },
        },
      })
    }

    // Exercise both the empty-search and substring-search paths.
    for (const q of ['', 'Amara']) {
      const { contacts } = await listContacts({ q, company: 'Fieldwork Studio', tagId: 'vip' })
      assert.deepEqual(contacts.map((contact) => contact.id), ['seed-contact-01'])
      assert.deepEqual(contacts[0]?.tags.map((tag) => tag.id), ['customer', 'vip'])
    }

    const options = await getContactOptions()
    assert.ok(options.companies.includes('Other'))
    assert.equal(options.companies.filter((company) => company === 'Fieldwork Studio').length, 1)
  } finally {
    await database.$disconnect()
  }
})
