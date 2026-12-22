import { useEffect } from 'react'
import { Button } from './components/Button'

export function LoadErrorPage() {
  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Page could not load | CRM Workspace'
    return () => { document.title = previousTitle }
  }, [])

  return (
    <main className="page">
      <h1>This page could not load</h1>
      <p role="alert">Check your connection, then try again.</p>
      {/* A browser can remember a failed module, and a new release can rename it. Reloading fixes both. */}
      <Button onClick={() => window.location.reload()}>Try again</Button>
    </main>
  )
}
