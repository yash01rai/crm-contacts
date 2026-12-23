import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from 'react-router'
import { ContactsPage } from './features/contacts/ContactsPage'
import { LoadErrorPage } from './LoadErrorPage'
import { NotFoundPage } from './NotFoundPage'
import './styles.css'

// Create the in-memory cache once so React renders can reuse earlier search results.
// Queries pause without a message while offline by default. Let them fail instead, so the page
// explains the problem and offers a retry, then refetch when the connection returns.
const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: 'always', refetchOnReconnect: true } },
})

// Most visits start on the directory, so fetch the contact page and its editor on first use.
const ContactDetailsPage = lazy(async () => {
  const page = await import('./features/contacts/ContactDetailsPage')
  return { default: page.ContactDetailsPage }
})

// The router remembers scroll positions by history key. Opening a page from a link, including the logo,
// can reuse an earlier key, so give it a new one to start at the top. Reload and Back keep theirs.
const [pageLoad] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
if (pageLoad?.type === 'navigate') history.replaceState({ ...history.state, key: String(Date.now()) }, '')

// A data router lets a dirty editor block in-app navigation and browser Back.
// TanStack Query still owns server data, so these routes need no loaders.
const router = createBrowserRouter([{
  // The browser forgets the list's position when the discard dialog interrupts Back. The router keeps it.
  element: <><Outlet /><ScrollRestoration /></>,
  children: [
    { path: '/', element: <ContactsPage /> },
    {
      path: '/contacts/:id',
      element: (
        <Suspense fallback={<main className="page"><p role="status">Loading contact…</p></main>}>
          <ContactDetailsPage />
        </Suspense>
      ),
      errorElement: <LoadErrorPage />,
    },
    { path: '*', element: <NotFoundPage /> },
  ],
}])

// StrictMode checks component behavior in development. The provider lets every
// query hook below it access the same client without passing it through props.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* Only the active page changes. Both routes share the workspace header and cache. */}
      <header className="top-bar">
        {/* A plain link reloads the app, so home always means fresh contacts with no search, filters or selection. */}
        <div className="top-bar-inner">
          <a className="home-link" href="/" aria-label="CRM Workspace home">
            <span className="workspace-mark" aria-hidden="true">C</span> CRM Workspace
          </a>
        </div>
      </header>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
