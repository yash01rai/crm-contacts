// Use the same casing and spacing for the stored full name and the incoming search.
export function normalizeSearchText(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

// Match formatted and unformatted numbers while preserving the original phone for display.
export function phoneDigits(value: string) {
  return value.replace(/\D/g, '')
}
