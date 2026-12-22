import type { ContactListCriteria } from '@crm/contracts'
import { Button } from '../../components/Button'
import { Select } from '../../components/Select'
import { useContactOptions } from './contacts-api'

interface FilterProps {
  criteria: ContactListCriteria
  setFilter: (name: 'company' | 'tagId', selection: string) => void
}

export function ContactFilters({ criteria, setFilter }: FilterProps) {
  const options = useContactOptions()
  const { company, tagId } = criteria
  const companies = (options.data?.companies ?? []).map(name => ({ value: name, label: name }))
  const tags = (options.data?.tags ?? []).map(({ id, name }) => ({ value: id, label: name }))

  // Keep a saved selection visible even if the catalog changed or failed to load.
  if (company && !companies.some(({ value }) => value === company)) companies.unshift({ value: company, label: company })
  if (tagId && !tags.some(({ value }) => value === tagId)) tags.unshift({ value: tagId, label: tagId })

  return (
    <>
      <Select label="Company" value={company} disabled={!options.data}
        options={[{ value: '', label: 'All companies' }, ...companies]}
        onChange={selection => setFilter('company', selection)} />
      <Select label="Tag" value={tagId} disabled={!options.data}
        options={[{ value: '', label: 'All tags' }, ...tags]}
        onChange={selection => setFilter('tagId', selection)} />
      {options.isPending && <span className="visually-hidden" role="status">Loading filters…</span>}
      {options.isError && (
        <div className="filter-error">
          <span role="alert">Could not load filters.</span>
          <Button variant="secondary" onClick={() => void options.refetch()}>Retry filters</Button>
        </div>
      )}
    </>
  )
}
