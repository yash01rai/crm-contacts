import { z } from 'zod'
import { phoneDigits } from './normalize.js'

// Validate the raw text before trimming so embedded control characters never reach storage.
const text = z.string().regex(/^[^\x00-\x1f\x7f]*$/, 'Remove control characters.').trim()
const name = text.min(1, 'Name is required.').max(100)

// Preserve omission in the outer schema. A supplied blank explicitly clears the field.
const nullableText = text.nullable().transform(value => value || null)
const email = nullableText.transform(value => value?.toLowerCase() ?? null)
  .pipe(z.string().max(254).pipe(z.email()).nullable())

// Store the display format separately from the digits used for searching.
const phone = nullableText.refine(value => {
  if (value === null) return true
  const length = phoneDigits(value).length
  return /^\+?[\d ().-]+$/.test(value) && length >= 7 && length <= 15
}, 'Enter 7–15 digits with optional phone formatting.')

// Strict objects reject server-owned fields at both levels, including IDs and timestamps.
export const updateContactSchema = z.strictObject({
  version: z.int().positive().max(2_147_483_647),
  changes: z.strictObject({
    firstName: name.optional(),
    lastName: name.optional(),
    email: email.optional(),
    phone: phone.optional(),
    company: nullableText.pipe(z.string().max(200).nullable()).optional(),
  }).refine(changes => Object.keys(changes).length > 0, 'Provide at least one field.'),
})
