// Empty strings represent unrestricted criteria. The browser omits them from the URL.
export interface ContactListCriteria {
  q: string
  company: string
  tagId: string
}

export interface ContactTagOption {
  id: string
  name: string
}

// Options describe the whole directory, independent of the currently visible rows.
export interface ContactOptions {
  companies: string[]
  tags: ContactTagOption[]
}

// Both apps compile against this JSON shape. Runtime validation is a separate concern.
export interface Contact {
  id: string
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
  company: string | null
  tags: ContactTagOption[]
  // Dates cross the HTTP boundary as ISO strings and are formatted by the UI.
  createdAt: string
  updatedAt: string
  version: number
}

// The directory currently displays the same contact shape as the detail endpoint.
export type ContactListItem = Contact

// The API accepts one boundary per request. Missing fields use the original list defaults.
export interface ContactPageParams {
  sort?: 'name' | 'createdAt'
  order?: 'asc' | 'desc'
  limit?: number
  after?: string
  before?: string
}

export interface ContactListResponse {
  contacts: ContactListItem[]
  pagination: {
    nextCursor: string | null
    previousCursor: string | null
    // Counts of all matching contacts, and of those before this page, when the page was read.
    total: number
    offset: number
  }
}

// A stable code lets clients distinguish failure cases even when the message changes.
export interface ApiErrorResponse {
  code: string
  message: string
}

// Omission preserves a field. Explicit null clears a nullable field.
export type ContactChanges = Partial<Pick<Contact, 'firstName' | 'lastName' | 'email' | 'phone' | 'company'>>

export interface UpdateContactRequest {
  version: number
  changes: ContactChanges
}

export interface ContactActivity {
  id: string
  contactId: string
  type: 'CONTACT_UPDATED' | 'TAG_ADDED' | 'TAG_REMOVED'
  tagName: string | null
  createdAt: string
}

export interface BulkTagRequest {
  contactIds: string[]
  tagId: string
}

export interface BulkTagResult {
  added: number
  alreadyAssigned: number
}

// Both conflicts use HTTP 409. Only stale edits require a fresh snapshot.
export type UpdateContactError =
  | { code: 'VALIDATION_ERROR'; message: string; fieldErrors: Record<string, string> }
  | { code: 'EMAIL_IN_USE'; message: string; fieldErrors: { email: string } }
  | { code: 'STALE_CONTACT_VERSION'; message: string; latest: Contact }
  | { code: 'CONTACT_NOT_FOUND'; message: string }
