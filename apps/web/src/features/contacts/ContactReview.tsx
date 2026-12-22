import { useState } from 'react'
import type { Contact } from '@crm/contracts'
import { Button } from '../../components/Button'
import { compareDraft, compareTags, fields, type ContactDraft, type Field } from './contact-draft'

interface ReviewProps {
  original: Contact
  draft: ContactDraft
  latest: Contact
  onApply: (merged: ContactDraft) => void
}

export function ContactReview({ original, draft, latest, onApply }: ReviewProps) {
  const review = compareDraft(original, draft, latest)
  const tags = compareTags(original, latest)
  const fieldsChanged = Object.keys(review.remote).length > 0
  const [choices, setChoices] = useState<Partial<Record<Field, 'mine' | 'latest'>>>({})

  // Keep the draft intact until every overlapping edit has an explicit decision.
  function apply() {
    const merged = { ...review.merged }
    for (const name of review.conflicts) {
      if (choices[name] === 'latest') merged[name] = latest[name] ?? ''
    }
    onApply(merged)
  }

  return (
    <section className="edit-review" aria-label="Review changes">
      {fields.filter(({ name }) => name in review.remote).map(({ name, label }) => (
        review.conflicts.includes(name) ? (
          <fieldset key={name}>
            <legend>{label} · Originally {original[name] || 'empty'}</legend>
            {(['mine', 'latest'] as const).map(option => (
              <label key={option}>
                <input type="radio" name={'choice-' + name} checked={choices[name] === option}
                  onChange={() => setChoices(previous => ({ ...previous, [name]: option }))} />
                {option === 'mine' ? 'Keep mine' : 'Use latest'} — {(option === 'mine' ? draft : latest)[name] || 'empty'}
              </label>
            ))}
          </fieldset>
        ) : <p key={name}>{label} is now {latest[name] || 'empty'}.</p>
      ))}
      {tags.added.length > 0 && <p>Tags added: {tags.added.map(tag => tag.name).join(', ')}.</p>}
      {tags.removed.length > 0 && <p>Tags removed: {tags.removed.map(tag => tag.name).join(', ')}.</p>}
      <p>
        {fieldsChanged
          ? 'Independent changes will be combined. Review the result before saving.'
          : 'None of the fields you can edit here changed. Apply your draft to the newer version, then save.'}
      </p>
      <Button disabled={review.conflicts.some(name => !choices[name])}
        onClick={apply}>Apply to draft</Button>
    </section>
  )
}
