import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { ContactsPage } from './features/contacts/ContactsPage'
import { ContactDetailsPage } from './features/contacts/ContactDetailsPage'
import { NotFoundPage } from './NotFoundPage'
import './styles.css'

// Create the in-memory cache once so React renders can reuse earlier search results.
const queryClient = new QueryClient()

// A data router lets a dirty editor block in-app navigation and browser Back.
// TanStack Query still owns server data, so these routes need no loaders.
const router = createBrowserRouter([
  { path: '/', element: <ContactsPage /> },
  { path: '/contacts/:id', element: <ContactDetailsPage /> },
  { path: '*', element: <NotFoundPage /> },
])

// StrictMode checks component behavior in development. The provider lets every
// query hook below it access the same client without passing it through props.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* Only the active page changes. Both routes share the workspace header and cache. */}
      <header className="top-bar">
        <div className="top-bar-inner"><span className="workspace-mark" aria-hidden="true">C</span> CRM Workspace</div>
      </header>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
