import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { PrismaClient } from '../generated/prisma/client.js'
import { databaseUrl } from './database-url.js'

// Share one Prisma client per process so each HTTP request can reuse the SQLite connection.
export const database = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
})
