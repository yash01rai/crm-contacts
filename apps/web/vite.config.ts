import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Enable React Fast Refresh so component edits can preserve local state during development.
  plugins: [react()],
  server: {
    // Keep the documented local URL predictable and report port conflicts immediately.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      // The browser requests /api on port 5173, keeping the request on the page's origin.
      // Vite forwards the path and query string to Express, including the /api prefix.
      '/api': { target: 'http://127.0.0.1:3001' },
    },
  },
})
