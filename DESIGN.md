# CRM Contact Workspace design

## Stack and structure

- **Web.** React, TypeScript, Vite, plain CSS, React Router, and TanStack Query. The URL owns list state, TanStack Query owns server state, and the form owns the draft. Local React state covers unfinished search text, row selection and dialog visibility.
- **API.** Express with TypeScript, Zod, and Prisma over SQLite, using a local file in development and Turso when hosted. The relational model fits contacts, tags, and activity. SQLite eliminates the database service from reviewer setup and supports transactions. Its single-writer model limits concurrent write throughput. PostgreSQL would be the next step if load justified it.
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

The repository uses npm workspaces, and one command runs both apps locally. The Vite dev server proxies `/api` to Express.

## Data model

| Entity | Fields and constraints |
| --- | --- |
| Contact | ID, first name, last name, optional email, phone and company, created and updated timestamps, integer version starting at 1 |
| Tag | ID and unique name. The demo seeds a fixed catalog. |
| ContactTag | Contact ID and tag ID foreign keys, with a composite primary key and reverse index on tag ID and contact ID |
| ContactActivity | ID, contact ID foreign key, type, timestamp, and optional tag name at the time of the event |

Emails are trimmed and lowercased, and SQLite keeps them unique. Blank optional fields are stored as NULL. A separate column holds only the phone's digits, so formatted and unformatted input both match. Names sort by a lowercase key, with the contact ID as the final tie-breaker.

Indexes cover the name key with ID, the creation date with ID, and activity by contact ID, timestamp and ID. Company and tag are the two list filters. The seed data spans several pages and includes tied sort values, missing optional values, and varied tags and companies.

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

Errors share an envelope with `code`, `message`, and optional `fieldErrors`. Invalid input or an invalid cursor returns 400, an unknown resource or route returns 404, and an unsupported body encoding returns 415. A duplicate email returns 409 with `EMAIL_IN_USE`. A stale edit returns 409 with `STALE_CONTACT_VERSION` and the latest contact.

## Search and navigation

The list URL holds the committed query, filters, sort, page size and cursor. The search waits for a 300 ms pause in typing and needs at least two characters. A single character shows a hint, and emptying the field clears the search. Changing the query, filters, sort or page size returns to the first page.

The complete list parameters form the query key, and the query's abort signal reaches the HTTP request. A superseded search is canceled, and a late response could only fill its own cache entry. Earlier rows stay visible while the next result loads, with bulk actions unavailable until it arrives. Unavailable controls use `aria-disabled` and ignore presses, because the `disabled` attribute would drop keyboard focus each time a page or tag change starts loading. Selection covers the current page only. Reads fail straight away when the browser is offline, so the page shows its error and retry, and they refetch when the connection returns.

The select component follows the ARIA select-only combobox pattern, so it looks the same on every platform and keeps keyboard, typeahead and screen reader support. The trade-off is owning behavior that a native select provides for free, which the browser tests cover.

Pagination uses keyset cursors in both directions. An opaque cursor encodes the boundary sort value, contact ID, and list criteria, and the server validates its shape and criteria. For Previous, the API queries in reverse and then restores the display order. The first and last displayed rows form the next cursors, so bookmarked pages and Previous/Next survive a refresh without a stored cursor history. Results can shift if rows are edited between requests. A snapshot across pages is outside the demo scope.

A cursor has no page number, so the API counts the matches and those before the first returned row in the same transaction as the page. The browser derives the range and page number from these counts, and the same counts decide whether Previous and Next exist. The URL holds only the cursor because a stored page number would become wrong once contacts change. Direct jumps to a page number would need offset queries and are left out. Search, filters and sorting cover finding a contact. Counting reads every match, which is fast at this scale. For millions of contacts, I would cap or cache the total and fetch one extra row to detect the next page.

The contact page and its editor load when a contact is first opened, which keeps them out of the directory's initial download. If that request fails, the page offers a reload.

The header, column names and pager stay pinned while the list scrolls. On a phone only the page buttons stay, and the tag bar replaces the header during a selection, so contacts keep most of the screen. Screens under 32rem tall pin only the tag bar. The tag bar also stays for the result of an assignment, which appears where the button was pressed and still arrives if the page changes first. Next and Previous start the new page from its first contact, while Back returns to the earlier scroll position, even after the discard dialog. The logo is a plain link that reloads the app, which clears the search, filters and selection, and the browser warns first if edits are unsaved.

## Editing, tags, and activity

An edit is a conditional update on contact ID and submitted version, inside a transaction. When a field changes, the same transaction increments the version, sets the timestamp, and records `CONTACT_UPDATED`. A stale write never creates an activity record. The database's unique constraint has the final say when two requests claim the same email.

On a stale response, the editor compares three versions of each field: the original, the local draft, and the latest from the server. Changes made on one side only are combined. If both sides changed a field differently, the editor shows both values and asks the user to choose. Saving again takes a separate click and sends only the differences from the latest version. A second conflict follows the same flow.

A tag change alone also makes an edit stale, because an editor should know the record changed since they opened it. The review lists the tags added and removed, and a tag-only conflict needs no field choices. If the user's own tag change is still running when they start an edit, Save waits for it and the draft moves to the new version. This happens only when the version advanced by exactly one, so another person's change still needs a review. Unsaved drafts are protected during in-app navigation, on reload, and when the tab closes. Save is disabled while a request is pending, which prevents duplicate submissions.

Tag requests state the desired result, so they are safe to repeat. When membership changes, one transaction updates the join row, the contact's version and timestamp, and the activity history. Repeating a finished request adds no event. Bulk assignment follows the same rules in a single transaction and fails as a whole if any target is invalid.
