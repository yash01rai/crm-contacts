# CRM Contact Workspace

Browse and search 18 seeded contacts.

## Local setup

Use Node.js 22.12+ or Node.js 24 LTS and npm. From the repository root, run:

```sh
npm ci
npm run db:setup
npm run dev
```

Open [the contacts page](http://127.0.0.1:5173/). Vite proxies `/api` to Express on port 3001. Press Ctrl+C in the development terminal to stop both servers.

| Command | When to use it |
| --- | --- |
| `npm ci` | Install the versions in the lockfile after cloning or pulling dependency changes. |
| `npm run db:setup` | Generate Prisma Client, apply existing migrations, and add missing seed records. Safe to rerun against the demo database. |
| `npm run dev` | Start Vite and Express with file watching. |
| `npm run typecheck` | Check TypeScript in both apps without building. |
| `npm run build` | Verify both builds and emit output in each app's `dist/` directory. |
| `npm run db:migrate:dev -w @crm/api -- --name describe_change` | Create and apply a migration after a schema change. Review the SQL, then run `npm run db:setup` to regenerate the client. |

The default database is `apps/api/prisma/contacts.db`. Its data survives server restarts. For a disposable database, set `DATABASE_URL` to `file:` followed by an absolute filesystem path before running setup and starting the API.

## Smoke check

Search for `Casey Morgan` to see two contacts with the same name. Try `4155550101` to check normalized phone search and `does not exist` to see the empty state.

```sh
curl --get --data-urlencode 'q=Casey Morgan' http://127.0.0.1:3001/api/contacts
```
