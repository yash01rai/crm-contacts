import type { ApiErrorResponse } from '@crm/contracts'
import express, { type ErrorRequestHandler } from 'express'
import { getContactById } from './contacts/contact.js'
import { getContactOptions, listContacts } from './contacts/list-contacts.js'
import { parsePage } from './contacts/pagination.js'

export const app = express()
const missing = { code: 'CONTACT_NOT_FOUND', message: 'Contact not found.' } satisfies ApiErrorResponse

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

  // Keep diagnostic details on the server and give clients a predictable error code.
  console.error(request.method, request.path, error)
  const body: ApiErrorResponse = { code: 'INTERNAL_ERROR', message: 'Could not complete the contact request.' }
  response.status(500).json(body)
}

// Register last so failures from the async route reach this handler.
app.use(handleError)
