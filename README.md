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
