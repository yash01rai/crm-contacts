import type { ApiErrorResponse, UpdateContactError } from '@crm/contracts'
import { recentActivity } from './contacts/contact-activity.js'
import { updateContactSchema } from './contacts/contact-validation.js'
import { updateContact } from './contacts/update-contact.js'
import express, { type ErrorRequestHandler } from 'express'
import { getContactById } from './contacts/contact.js'
import { getContactOptions, listContacts } from './contacts/list-contacts.js'
import { parsePage } from './contacts/pagination.js'
import { tagRoutes } from './contacts/tag-routes.js'

export const app = express()
app.use('/api/contacts', tagRoutes)
const missing = { code: 'CONTACT_NOT_FOUND', message: 'Contact not found.' } satisfies UpdateContactError

// Keep the full catalog available even when the active list has zero matches.
app.get('/api/contacts/options', async (_request, response) => {
  response.json(await getContactOptions())
})

// Keep literal paths such as /options above this dynamic ID route.
app.get('/api/contacts/:id', async (request, response) => {
  const contact = await getContactById(request.params.id)
  if (!contact) {
    response.status(404).json(missing)
    return
  }

  response.json(contact)
})

app.get('/api/contacts/:id/activity', async (request, response) => {
  const events = await recentActivity(request.params.id)
  if (!events) response.status(404).json(missing)
  else response.json(events)
})

// Limit parsing to this write route. The public contract accepts five short fields.
app.patch('/api/contacts/:id', express.json({ limit: '16kb' }), async (request, response) => {
  const parsed = updateContactSchema.safeParse(request.body)
  if (!parsed.success) {
    // Keep the first message for each input. Root errors describe the request itself.
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = String(issue.path.at(-1) ?? 'request')
      fieldErrors[key] ??= issue.message
    }
    response.status(400).json({
      code: 'VALIDATION_ERROR', message: 'Check the submitted fields.', fieldErrors,
    } satisfies UpdateContactError)
    return
  }

  // Distinct conflict codes let the editor choose between inline feedback and draft review.
  const result = await updateContact(request.params.id, parsed.data)
  switch (result.status) {
    case 'missing':
      response.status(404).json(missing)
      break
    case 'duplicate':
      response.status(409).json({
        code: 'EMAIL_IN_USE', message: 'Email already in use.',
        fieldErrors: { email: 'Another contact already uses this email.' },
      } satisfies UpdateContactError)
      break
    case 'stale':
      response.status(409).json({
        code: 'STALE_CONTACT_VERSION', message: 'This contact has changed.', latest: result.latest,
      } satisfies UpdateContactError)
      break
    case 'saved':
      response.json(result.contact)
  }
})

app.get('/api/contacts', async (request, response) => {
  // Omitting q requests the initial list. Validate again here because callers can bypass the form.
  const query = request.query.q ?? ''
  // Repeated q parameters can produce an array, but this endpoint accepts one search term.
  if (typeof query !== 'string' || query.trim().length === 1 || query.length > 100) {
    const error: ApiErrorResponse = {
      code: 'INVALID_QUERY',
      message: 'Search must be empty or between 2 and 100 characters.',
    }
    response.status(400).json(error)
    return
  }

  // Reject repeated or malformed values. A well-formed selection that disappeared
  // since the link was saved simply matches zero rows.
  const { company = '', tagId = '' } = request.query
  if (typeof company !== 'string' || typeof tagId !== 'string' ||
      company.length > 200 || tagId.length > 100 || /[\u0000-\u001f]/.test(company + tagId)) {
    response.status(400).json({
      code: 'INVALID_FILTER',
      message: 'Choose one company and one tag at most.',
    } satisfies ApiErrorResponse)
    return
  }

  // Validate the cursor against the same search and filters used by the database.
  const criteria = { q: query, company, tagId }
  const page = parsePage(request.query, criteria)
  if ('code' in page) {
    response.status(400).json(page)
    return
  }
  response.json(await listContacts(criteria, page))
})

// Without this, Express answers unknown API addresses with an HTML page.
app.use('/api', (_request, response) => {
  response.status(404).json({ code: 'NOT_FOUND', message: 'No such API route.' } satisfies ApiErrorResponse)
})

const handleError: ErrorRequestHandler = (error: unknown, request, response, next) => {
  // Express must finish handling a partially sent response to avoid writing headers twice.
  if (response.headersSent) {
    next(error)
    return
  }

  // Express reports malformed percent-encoded path parameters before the route runs.
  if (error instanceof URIError && 'status' in error && error.status === 400) {
    response.status(400).json({
      code: 'INVALID_PATH',
      message: 'Invalid URL encoding.',
    } satisfies ApiErrorResponse)
    return
  }

  // Body parser errors carry the matching 4xx status. Never echo submitted contact data in the response.
  if (error instanceof Error && 'status' in error && typeof error.status === 'number' &&
      error.status >= 400 && error.status < 500) {
    if (error.status === 415) {
      response.status(415).json({
        code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send UTF-8 JSON in a supported encoding.',
      } satisfies ApiErrorResponse)
      return
    }
    const large = error.status === 413
    response.status(large ? 413 : 400).json({
      code: 'VALIDATION_ERROR', message: large ? 'Request too large.' : 'Invalid JSON.', fieldErrors: {},
    } satisfies UpdateContactError)
    return
  }

  // Keep diagnostic details on the server and give clients a predictable error code.
  console.error(request.method, request.path, error)
  const body: ApiErrorResponse = { code: 'INTERNAL_ERROR', message: 'Could not complete the contact request.' }
  response.status(500).json(body)
}

// Register last so failures from the async route reach this handler.
app.use(handleError)
