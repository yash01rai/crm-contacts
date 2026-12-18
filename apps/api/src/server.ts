import { app } from './app.js'

// Keep the listener here so tests can import the Express app without binding a port.
// Vite's development proxy targets the default port below.
const port = Number(process.env.API_PORT ?? 3001)
app.listen(port, '127.0.0.1', () => {
  console.log(`Contacts API listening on http://127.0.0.1:${port}`)
})
