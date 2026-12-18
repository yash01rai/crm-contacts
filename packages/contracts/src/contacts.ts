// Empty strings represent unrestricted criteria. The browser omits them from the URL.
export interface ContactListCriteria {
  q: string
}

export interface ContactTagOption {
  id: string
  name: string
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

export interface ContactListResponse {
  contacts: ContactListItem[]
}

// A stable code lets clients distinguish failure cases even when the message changes.
export interface ApiErrorResponse {
  code: string
  message: string
}
