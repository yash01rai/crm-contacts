import type { Contact } from '@crm/contracts'

// Use the reader's time zone, like the activity list, so one edit never shows two different days.
export const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

// Offer a line break before the @ so a narrow layout doesn't split the domain.
export function Email({ value }: { value: string | null }) {
  if (!value) return '—'
  const at = value.lastIndexOf('@')
  return <span className="long-value">{value.slice(0, at)}<wbr />{value.slice(at)}</span>
}

export function ContactTags({ tags }: { tags: Contact['tags'] }) {
  if (!tags.length) return <span className="missing">—</span>
  return (
    <ul className="tags" aria-label="Assigned tags">
      {tags.map((tag) => <li key={tag.id} data-tag={tag.id}>{tag.name}</li>)}
    </ul>
  )
}
