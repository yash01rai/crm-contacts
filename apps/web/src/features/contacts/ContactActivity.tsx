import { Button } from '../../components/Button'
import { useActivity } from './contacts-api'

const eventLabels = { CONTACT_UPDATED: 'Contact updated', TAG_ADDED: 'Tag added', TAG_REMOVED: 'Tag removed' }
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })

export function ContactActivity({ id }: { id: string }) {
  const activity = useActivity(id)
  // Activity loads independently. A failed history request should never hide the editor.
  return (
    <section aria-label="Recent activity" className="activity directory">
      <h2>Recent activity</h2>
      {activity.isPending && <p role="status">Loading activity…</p>}
      {activity.isError && (
        <div>
          <p role="alert">Could not load recent activity.</p>
          <Button variant="secondary" onClick={() => void activity.refetch()}>Retry activity</Button>
        </div>
      )}
      {activity.data?.length === 0 && <p className="hint">No activity yet.</p>}
      {Boolean(activity.data?.length) && (
        <ol>
          {activity.data?.map(event => (
            <li key={event.id}>
              <span>{eventLabels[event.type]}{event.tagName && <strong> · {event.tagName}</strong>}</span>
              <time dateTime={event.createdAt}>{timestamp.format(new Date(event.createdAt))}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
