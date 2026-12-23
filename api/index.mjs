// Vercel runs the whole Express app as one function. The .mjs name keeps it an ES module, like the API.
export { app as default } from '../apps/api/dist/app.js'
