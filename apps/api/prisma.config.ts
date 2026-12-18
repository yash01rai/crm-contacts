import { defineConfig } from 'prisma/config'
import { databaseUrl } from './src/lib/database-url.js'

// Point the Prisma CLI at the same database as the API when applying schema changes.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: databaseUrl },
})
