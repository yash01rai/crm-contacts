# CRM Contact Workspace design

## Stack and structure

- **Web.** React, TypeScript, Vite, plain CSS, React Router, and TanStack Query. The URL owns list state, TanStack Query owns server state, and the form owns the draft. Local React state covers selection and dialog visibility.
- **API.** Express with TypeScript, Zod, and Prisma over a local SQLite file. The relational model fits contacts, tags, and activity. SQLite eliminates the database service from reviewer setup and supports transactions. Its single-writer model limits concurrent write throughput. PostgreSQL would be the next step if deployment or load justified it.
- **Verification.** Node’s built-in tests for draft logic, API integration tests with a temporary SQLite database, and Playwright for critical journeys. GitHub Actions runs linting, type checks, tests, and builds.

```text
apps/
  web/src/
    main.tsx                 Router and providers
    NotFoundPage.tsx         Fallback for unknown addresses
    LoadErrorPage.tsx        Retry when the contact page cannot load
    components/              Button, select, confirmation dialog and icons
    features/contacts/        List, detail, editor, list URL state, contact API hooks
  api/
    prisma/                  Schema, migrations, seed script
    src/contacts/            Routes, list queries, mutations, and activity
    src/lib/                 Prisma client and database URL
packages/
  contracts/                 Shared request and response types
```

Use npm workspaces and run both apps locally with a single development command. The Vite dev server proxies `/api` to Express.

## Data model

| Entity | Fields and constraints |
| --- | --- |
| Contact | ID, first name, last name, optional email, phone and company, created and updated timestamps, integer version starting at 1 |
| Tag | ID and unique name. Seed a fixed catalog for the demo. |
| ContactTag | Contact ID and tag ID foreign keys, with a composite primary key and reverse index on tag ID and contact ID |
| ContactActivity | ID, contact ID foreign key, type, timestamp, and optional tag name at the time of the event |

Normalize emails with trim and lowercase, store blanks as NULL, and enforce uniqueness in SQLite. Store a normalized phone search value so formatted and unformatted phone input can match. Define case-insensitive alphabetical order using a normalized sort key with the contact ID as the final tie-breaker. Index that key with ID, creation date with ID, and activity by contact ID, timestamp, and ID. Use company and tag as the two independent list filters. Seed several pages of data, including contacts with tied sort values, missing optional values, and varied tags and companies.

## API contracts

| Method and path | Contract |
| --- | --- |
| `GET /api/contacts` | Accepts `q`, `tagId`, `company`, `sort=name\|createdAt`, `order=asc\|desc`, `limit`, and one of `after` or `before`. Returns contacts, nullable previous and next cursors, the `total` matches and the `offset` of this page within them. |
| `GET /api/contacts/options` | Returns the company filter options and available tags. |
| `GET /api/contacts/:id` | Returns the contact, assigned tags, and current version. |
| `PATCH /api/contacts/:id` | Accepts `version` and a partial object of editable fields. Omitted fields are unchanged and explicit null clears optional fields. Returns the updated contact. |
| `PUT /api/contacts/:id/tags/:tagId` | Ensures the tag is assigned and returns the current contact. |
| `DELETE /api/contacts/:id/tags/:tagId` | Ensures the tag is absent and returns the current contact. |
| `POST /api/contacts/bulk-tags` | Accepts a tag ID and 1–25 unique contact IDs. Validates the targets and applies the assignment atomically. Returns added and already-assigned counts. |
| `GET /api/contacts/:id/activity` | Returns up to 20 recent events newest first, with ID as the tie-breaker. |

Use an error envelope with `code`, `message`, and optional `fieldErrors`. Invalid input or cursor gets 400, an unknown resource gets 404, and duplicate email gets 409 with a distinct `EMAIL_IN_USE` code. A stale edit gets 409 with `STALE_CONTACT_VERSION` and the latest contact snapshot.

## Search and navigation

Put the committed query, filters, sort, and cursor in the list URL. Debounce the search draft by about 300 ms and query from two trimmed characters onward. Clear the committed search when the field is cleared and show a hint for a single character. Reset pagination when query, filters, or sort change. Use the complete list parameters as the query key and forward the query's abort signal to the HTTP request. Keep prior rows visible while the next result loads and disable bulk actions on transitional data. Scope selection to the current results view. Reads fail straight away when the browser is offline, so the page shows its error and retry, and they refetch when the connection returns.

The select component follows the ARIA select-only combobox pattern, so it looks the same on every platform and keeps keyboard, typeahead and screen reader support. The trade-off is owning behavior that a native select provides for free, which the browser tests cover.

Use two-way keyset pagination. Encode the boundary sort value, contact ID, and list criteria in an opaque cursor. Validate its shape and criteria on the server. For Previous, query in the reverse direction, then restore display order before returning the rows. Use the first and last displayed records to form the navigation cursors. This makes bookmarked pages and refreshed Previous/Next links work without storing a cursor history. Results can shift if rows are edited between requests. A snapshot across pages is outside the demo scope.

A cursor has no page number, so the API counts the matches and those before the first returned row in the same transaction as the page. The browser derives the range and page number from these counts, and the same counts decide whether Previous and Next exist. The URL holds only the cursor because a stored page number would become wrong once contacts change. Direct jumps to a page number would need offset queries and are left out. Search, filters and sorting cover finding a contact. Counting reads every match, which is fast at this scale. For millions of contacts, cap or cache the total and fetch one extra row to detect the next page.

The contact page and its editor load when a contact is first opened, which keeps them out of the directory's initial download. If that request fails, the page offers a reload.

## Editing, tags, and activity

Use a transactional conditional update on contact ID and submitted version. Increment the version, set the timestamp, and insert `CONTACT_UPDATED` in the same transaction when editable fields change. A stale write never creates an activity record. The database unique constraint remains authoritative when two requests attempt the same email.

On a stale response, compare normalized editable fields across the original snapshot, local draft, and latest server snapshot. Keep server-only changes and carry forward local-only changes. If both sides changed a field differently, show both values and ask the user to choose. Retry only after confirmation, using the latest version and a patch relative to the latest snapshot. Handle a second conflict with the same flow. A tag change alone also makes an edit stale. The review lists tags added and removed, and the draft needs no field choices. Protect dirty drafts on in-app navigation and reload, and prevent duplicate submissions while a save is pending.

Tag operations express desired membership and are safe to repeat. Add or remove the join row, bump the contact version and timestamp, and record the corresponding activity together when membership actually changes. A repeated operation with an already satisfied outcome produces no duplicate event. Bulk assignment follows the same rules inside one transaction and fails as a whole for invalid targets.
