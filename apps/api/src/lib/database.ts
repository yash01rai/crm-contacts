import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { PrismaLibSql } from '@prisma/adapter-libsql/web'
import { setTimeout as delay } from 'node:timers/promises'
import { Prisma, PrismaClient } from '../generated/prisma/client.js'
import { databaseUrl } from './database-url.js'

// Vercel does not keep local files, so the deployed API reaches a hosted SQLite database over HTTPS.
const hostedUrl = process.env.TURSO_DATABASE_URL
const adapter = hostedUrl
  ? new PrismaLibSql({ url: hostedUrl, authToken: process.env.TURSO_AUTH_TOKEN })
  : new PrismaBetterSqlite3({ url: databaseUrl })

// Share one Prisma client per process so each HTTP request can reuse the database connection.
export const database = new PrismaClient({ adapter })

function isBusy(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.message.includes('SQLITE_BUSY')
}

// The hosted database rejects a write while another is in progress instead of queueing it.
// Retry the whole transaction so every attempt reads the current version again.
export async function writeTransaction<T>(work: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await database.$transaction(work)
    } catch (error) {
      if (attempt === 10 || !isBusy(error)) throw error
      // Random waits stop competing requests from retrying in step.
      await delay(Math.random() * 60 * attempt)
    }
  }
}
