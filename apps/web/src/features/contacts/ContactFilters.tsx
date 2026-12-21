import type { ContactListCriteria } from '@crm/contracts'
import { useContactOptions } from './contacts-api'

interface FilterProps {
  criteria: ContactListCriteria
  setFilter: (name: 'company' | 'tagId', selection: string) => void
  clearAll: () => void
}

export function ContactFilters({ criteria, setFilter, clearAll }: FilterProps) {
  const options = useContactOptions()
  const { company, tagId } = criteria
  const companies = options.data?.companies ?? []
  const tags = options.data?.tags ?? []

  // Keep a saved selection visible even if the catalog changed or failed to load.
  return (
    <div className="filters">
      <label>
        Company
        <select value={company} disabled={!options.data} onChange={(event) => setFilter('company', event.target.value)}>
          <option value="">All companies</option>
          {company && !companies.includes(company) && <option value={company}>{company}</option>}
          {companies.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label>
        Tag
        <select value={tagId} disabled={!options.data} onChange={(event) => setFilter('tagId', event.target.value)}>
          <option value="">All tags</option>
          {tagId && !tags.some((tag) => tag.id === tagId) && <option value={tagId}>{tagId}</option>}
          {tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
        </select>
      </label>
      {(company || tagId) && <button type="button" className="secondary" onClick={clearAll}>Clear all</button>}
      {options.isPending && <span className="hint">Loading filters…</span>}
      {options.isError && (
        <div className="filter-error">
          <span role="alert">Could not load filters.</span>
          <button type="button" className="secondary" onClick={() => void options.refetch()}>Retry filters</button>
        </div>
      )}
    </div>
  )
}
