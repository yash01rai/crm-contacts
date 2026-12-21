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
  }
}

// A stable code lets clients distinguish failure cases even when the message changes.
export interface ApiErrorResponse {
  code: string
  message: string
}
