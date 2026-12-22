import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'

// Exercise the public Express endpoint and real SQLite migrations in an isolated process.
export async function startTestApi() {
  const directory = await mkdtemp(join(tmpdir(), 'crm-test-'))
  process.env.DATABASE_URL = `file:${join(directory, 'test.db')}`
  process.env.SEED_SET = 'core'
  execFileSync(process.execPath, [process.env.npm_execpath!, 'run', 'db:init'])
  const { database } = await import('../src/lib/database.js')
  const { app } = await import('../src/app.js')

  const server = app.listen(0, '127.0.0.1')
  after(async () => {
    server.close()
    await database.$disconnect()
    await rm(directory, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { database, baseUrl: `http://127.0.0.1:${address.port}/api/contacts` }
}
