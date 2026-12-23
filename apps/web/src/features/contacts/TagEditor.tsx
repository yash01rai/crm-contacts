import type { Contact } from '@crm/contracts'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { useContactOptions, type ContactTagChange } from './contacts-api'

interface TagEditorProps {
  contact: Contact
  change: ContactTagChange
  onChange: (tagId: string, assigned: boolean) => void
}

export function TagEditor({ contact, change, onChange }: TagEditorProps) {
  const options = useContactOptions()
  // A toggle represents one membership. Keep assigned tags removable even if options fail.
  const tags = options.data?.tags ?? contact.tags
  return (
    <section className="tag-editor" aria-label="Manage tags">
      <h2>Tags</h2>
      <div className="tag-buttons">
        {tags.map(tag => {
          const active = contact.tags.some(item => item.id === tag.id)
          return (
            <button key={tag.id} type="button" className="tag-toggle" data-tag={tag.id} aria-pressed={active}
              // Keep keyboard focus on the tag while it saves, and ignore presses until then.
              aria-disabled={change.isPending || undefined}
              onClick={() => { if (!change.isPending) onChange(tag.id, !active) }}>
              {tag.name} <Icon name={active ? 'check' : 'plus'} />
            </button>
          )
        })}
      </div>
      <p className="hint" role="status">
        {change.isPending ? 'Updating tags…' : options.isPending ? 'Loading tags…'
          : change.isSuccess ? 'Tags updated.' : 'Select a tag to add or remove it immediately.'}
      </p>
      {options.isError && <Button variant="secondary" onClick={() => void options.refetch()}>Retry loading tags</Button>}
      {change.isError && <p className="hint invalid" role="alert">Could not confirm the tag change. Select it again to retry.</p>}
    </section>
  )
}
