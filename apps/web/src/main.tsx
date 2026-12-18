import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ContactsPage } from './features/contacts/ContactsPage'
import './styles.css'

// Create the in-memory cache once so React renders can reuse earlier search results.
const queryClient = new QueryClient()

// StrictMode checks component behavior in development. The provider lets every
// query hook below it access the same client without passing it through props.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <header className="top-bar">
        <div className="top-bar-inner"><span className="workspace-mark" aria-hidden="true">C</span> CRM Workspace</div>
      </header>
      <ContactsPage />
    </QueryClientProvider>
  </StrictMode>,
)
