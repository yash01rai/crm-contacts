import { fileURLToPath } from 'node:url'

// Use a decoded filesystem path so Prisma Migrate and the adapter open the same file.
const defaultPath = fileURLToPath(new URL('../../prisma/contacts.db', import.meta.url))
// An override lets tests run migrations and seed a disposable file without touching demo data.
export const databaseUrl = process.env.DATABASE_URL ?? `file:${defaultPath}`
