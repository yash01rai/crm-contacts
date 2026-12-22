import { useEffect } from 'react'
import { Link } from 'react-router'

export function NotFoundPage() {
  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Page not found | CRM Workspace'
    return () => { document.title = previousTitle }
  }, [])

  return (
    <main className="page">
      <h1>Page not found</h1>
      <p>Check the address, or return to the directory.</p>
      <Link className="button quiet back-link" to="/">Go to contacts</Link>
    </main>
  )
}
