# CRM Contact Workspace

Browse, search, edit and tag 120 seeded contacts, with activity history and review of conflicting edits.

**Live demo:** https://crm-contacts-sand.vercel.app. The sample data is shared, so you may see other visitors' edits.

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, React Router, TanStack Query and plain CSS.
- **Backend:** Node.js, Express 5, Zod, Prisma 7 and SQLite.
- **Testing:** Node's test runner, Playwright, ESLint and GitHub Actions.
- **Hosting:** Vercel for the web app and API, with Turso as the hosted SQLite database.

The brief prefers Vue and accepts other modern frameworks. I chose React with TanStack Query and React Router because they cover the main frontend risks here: canceled and stale requests, cached results, URL state and unsaved edits. The same structure would carry over to Vue Router and TanStack Query for Vue.

## Local setup

Use Node.js 22.12+ or Node.js 24 LTS and npm. From the repository root, run:

```sh
npm ci
npm run db:setup
npm run dev
```

Open [the contacts page](http://127.0.0.1:5173/). Vite proxies `/api` to Express on port 3001. Press Ctrl+C in the development terminal to stop both servers.

Local runs use a SQLite file and need no accounts or environment variables. They never touch the live demo's data.

`npm ci` currently reports four high severity advisories. They come from the Prisma command-line tool, which runs migrations, and the running API does not load the affected packages. npm's suggested fix is a downgrade to Prisma 6, so I kept version 7.

| Command | When to use it |
| --- | --- |
| `npm ci` | Install the versions in the lockfile after cloning or pulling dependency changes. |
| `npm run db:setup` | Generate Prisma Client, apply existing migrations, and add missing seed records. Safe to rerun against the demo database. |
| `npm run dev` | Start Vite and Express with file watching. |
| `npm test` | Run the API integration suite with temporary databases and 18 fixed contacts, then the frontend unit tests. |
| `npm test -w @crm/web` | Check draft creation, normalization, change detection, field validation and page position. |
| `npm run test:browser` | Run `npx playwright install chromium` once first. Builds both apps and exercises the UI in Chromium against a disposable seeded database. |
| `npm run lint` | Run ESLint with TypeScript, React Hooks and accessibility rules. Warnings fail the command. |
| `npm run typecheck` | Check TypeScript in both apps without building. |
| `npm run build` | Verify both builds and emit output in each app's `dist/` directory. |
| `npm run db:migrate:dev -w @crm/api -- --name describe_change` | Create and apply a migration after a schema change. Review the SQL, then run `npm run db:setup` to regenerate the client. |

The default database is `apps/api/prisma/contacts.db`. Its data survives server restarts. For a disposable database, set `DATABASE_URL` to `file:` followed by an absolute filesystem path before running setup and starting the API.

## Deployment

A push to `main` starts a Vercel build and the GitHub Actions checks together. The new version goes live only after linting, type checks and all tests pass.

The API uses Turso when `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are set, and the local file otherwise. Migrations are applied to the hosted database separately. The automated tests run against local SQLite.

## Smoke check

Search for `Casey Morgan` to see two contacts with the same name. Try `4155550101` to check normalized phone search and `does not exist` to see the empty state. `Maximiliana` shows very long values, `No-Details` a contact with only a name, and `Busy Timeline` a full activity history.

```sh
curl --get --data-urlencode 'q=Casey Morgan' http://127.0.0.1:3001/api/contacts
```

The UI starts with five rows sorted by name. Sort by name or creation date in either direction and choose 5, 10, or 25 rows. Previous and Next update the URL, and the pager shows the current page and range, such as Page 2 of 24 and 6–10 of 120 contacts. A change in search, filters, sort, or page size returns to the first page. Select a company and tag to narrow the list immediately. The clear button in the search box removes the search and Clear all resets the filters and search. The search updates the URL after a 300 ms pause or immediately when you press Enter. Reload or use Back and Forward to revisit searches.

## List API

Try `GET /api/contacts?sort=createdAt&order=desc&limit=5`. The API accepts `name` or `createdAt`, `asc` or `desc`, and a limit of 1–25. Defaults are name, ascending, and 25. Each response includes `contacts` and `pagination`. Send the returned `nextCursor` as `after` or `previousCursor` as `before`. A null cursor marks the end in that direction. `total` counts every match and `offset` counts the matches before this page. Keep the same search, filters, sort and limit for that traversal. Start a new traversal by omitting both cursors whenever these change.

## Contact details

Open a name in the table or mobile cards to view the contact. Back to contacts restores the originating directory URL. A direct link such as [Leah Nguyen](http://127.0.0.1:5173/contacts/seed-contact-13) opens independently and returns to the default directory.

`GET /api/contacts/:id` returns one contact with assigned tags, timestamps and the current version. An unknown ID returns HTTP 404 with code `CONTACT_NOT_FOUND`. Try `curl -i http://127.0.0.1:3001/api/contacts/seed-contact-13` to inspect Leah Nguyen's record.

## Editing API

Select **Edit contact**, change a field and choose **Save changes**. To demonstrate conflict handling, open the same contact in two tabs and start editing in both. Change the company differently in each, save the first tab, then save the second. Choose a value, apply it to the draft and save again if changes remain.

Send `PATCH /api/contacts/:id` with JSON such as `{"version":1,"changes":{"company":"Harbor Labs","phone":null}}`. Use the version returned by GET when editing began. Include only changed fields among firstName, lastName, company, phone and email. Null or blank clears an optional field. The API trims text and lowercases emails. Phone accepts 7–15 digits with common formatting.

A successful edit returns the saved contact. An unchanged normalized patch preserves the version and activity history. Invalid fields return 400. Duplicate email returns 409 with `EMAIL_IN_USE`. A stale version returns 409 with `STALE_CONTACT_VERSION` and the latest contact for review. Each effective edit increments the version and records one event in a single transaction.

`GET /api/contacts/:id/activity` returns up to 20 recent events, newest first. Existing contacts without events return an empty array. Both endpoints return 404 for unknown IDs.

## Tagging and activity

Select a tag on a contact to add or remove it immediately. In the list, select rows or the current page, choose a tag and assign it. Selection resets when the list criteria or page change. Assignment is atomic for up to 25 contacts. Tag changes also increment the contact version, so an editor with an older copy reviews them before saving. Repeated assignments leave existing memberships alone. Recent activity shows the latest 20 events with local timestamps.

## Technical decisions

- SQLite keeps local setup simple, with no database service to install. The live demo uses Turso because Vercel functions have no permanent disk for a database file.
- The URL owns search, filters, sorting and cursor boundaries, so any view can be shared or reloaded. TanStack Query owns server state and the edit form owns the draft.
- Cursor pagination continues from the last row shown, so contacts added or removed on earlier pages do not cause repeats or gaps. A unique ID breaks sort ties. The API provides forward and reverse traversal. Edits can move rows across live page boundaries.

See [design and API](DESIGN.md) for the reasoning and trade-offs.

## Data model

- **Contact** stores profile fields, an optional unique email, search keys, timestamps and a version.
- **Tag** holds the fixed tag catalog. **ContactTag** joins Contact to Tag with a composite primary key.
- **ContactActivity** records the contact ID, event type, time and an optional tag label.

## Concurrent updates

Each contact has a version. Editing captures the original version separately from the query cache, and the database checks the ID and version in the write itself. A stale save changes nothing and returns the latest contact.

The editor then combines independent changes, asks about overlapping changes and requires review before saving again. Failed requests preserve the draft in memory. On success the saved record replaces its detail cache entry, and affected lists, options and history refresh.

## Known issues and limitations

- Contacts can be viewed and edited, but not added or deleted. The brief does not ask for either, so every contact comes from the seed data.
- This is a single-account demo with no authentication and a fixed tag catalog. Anyone with the live link can edit its data.
- Drafts are lost when a tab closes, after the browser's unsaved changes warning.
- Phone validation covers common formats without extensions.
- Other tabs discover changes on refetch or save.
- The pager has no jump to a page number.
- SQLite serializes writes, and literal substring searches can scan rows.
- Browser tests run in Chromium only.

## Scaling

- **Millions of contacts per account:** scope authorization, unique email and cursor indexes by account. Paginate company suggestions, and cap or cache the total count.
- **Millions of updates per day:** keep transactions short, partition history by time and archive older events.
- **Frequent searches and filters:** use PostgreSQL with indexed normalized search, such as trigram indexes for substring lookups. Measure query plans for common filter combinations.
- **Many simultaneous users:** pool connections, retain conditional writes and monitor contention. Consider targeted invalidation events for frequently viewed contacts.

## AI assistance

I used AI tools as assistants and made the design decisions myself. ChatGPT and Codex helped with design discussions, code, tests, debugging and documentation. Claude Code helped review the app against the brief and implement follow-up improvements, such as interface refinements, page counts, offline handling, bug fixes and tests.

**Suggestions I rejected:** Claude Code suggested that tag changes stop incrementing the contact version, to avoid conflicts caused only by tags. I kept the increment because an editor should know the record changed since they opened it. The conflict review now lists the tag changes instead. I also dropped an early AI proposal to use React Hook Form and Tailwind. Five controlled fields and plain CSS keep the draft comparison explicit with fewer dependencies.
