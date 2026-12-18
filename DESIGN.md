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
