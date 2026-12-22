import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './Icon'

export interface SelectOption {
  value: string
  label: string
}

interface SelectProps {
  label: string
  value: string
  options: readonly SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  hideLabel?: boolean
  className?: string
}

const typeaheadMs = 500
const pageStep = 10
// Keep in step with .select-menu and .select-option in styles.css.
const rowHeight = 44
const menuMaxHeight = 304

// Follows the ARIA select-only combobox pattern. Focus stays on the trigger and
// aria-activedescendant points at the highlighted option.
export function Select({
  label, value, options, onChange, placeholder = '', disabled = false, hideLabel = false, className = '',
}: SelectProps) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [expanded, setExpanded] = useState(false)
  const [active, setActive] = useState(0)
  const [placement, setPlacement] = useState('')
  // A control can become disabled while its menu is open, for example during a refetch.
  const open = expanded && !disabled
  const selectedIndex = options.findIndex(option => option.value === value)

  useEffect(() => {
    if (!open) return
    // Tapping blank space on touch devices does not always blur the trigger.
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setExpanded(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  function show(index = Math.max(selectedIndex, 0)) {
    const box = trigger.current?.getBoundingClientRect()
    if (box) {
      // Open upward or align to the right edge when the menu would leave the viewport.
      const height = Math.min(options.length * rowHeight, menuMaxHeight)
      const below = window.innerHeight - box.bottom
      const above = below < height && box.top > below ? 'above' : ''
      setPlacement(`${above} ${box.left > window.innerWidth / 2 ? 'align-end' : ''}`)
    }
    setActive(index)
    setExpanded(true)
  }

  function close() {
    typed.current = { text: '', at: 0 }
    setExpanded(false)
  }

  function choose(index: number) {
    const option = options[index]
    close()
    if (option && option.value !== value) onChange(option.value)
  }

  // Space normally selects. It counts as typing only while it continues a name, such as "name z".
  function continuesName() {
    const { text, at } = typed.current
    return open && Boolean(text) && Date.now() - at < typeaheadMs &&
      options.some(option => option.label.toLowerCase().startsWith(text + ' '))
  }

  // Letters typed in quick succession form a prefix. Repeating one letter cycles its matches.
  function findTyped(key: string) {
    const now = Date.now()
    const text = (now - typed.current.at < typeaheadMs ? typed.current.text : '') + key.toLowerCase()
    typed.current = { text, at: now }
    const repeated = [...text].every(letter => letter === text[0])
    const prefix = repeated ? text.charAt(0) : text
    const from = open ? active : selectedIndex
    const start = repeated ? from + 1 : Math.max(from, 0)
    for (let step = 0; step < options.length; step++) {
      const index = (start + step) % options.length
      if (options[index]?.label.toLowerCase().startsWith(prefix)) return index
    }
    return -1
  }

  function onKeyDown(event: KeyboardEvent) {
    if (disabled) return
    const { key } = event
    if (event.ctrlKey || event.metaKey) return
    const last = options.length - 1
    const typing = key.length === 1 && (key !== ' ' || continuesName())

    if (typing) {
      const match = findTyped(key)
      if (match >= 0) {
        if (open) setActive(match)
        else show(match)
      }
    } else if (!open) {
      if (key === 'Home') show(0)
      else if (key === 'End') show(last)
      else if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) show()
      else return
    } else if (key === 'Tab') {
      // Accept the highlighted option and let focus move on normally.
      choose(active)
      return
    } else if (key === 'Enter' || key === ' ' || (key === 'ArrowUp' && event.altKey)) choose(active)
    else if (key === 'Escape') close()
    else if (key === 'ArrowDown') setActive(Math.min(active + 1, last))
    else if (key === 'ArrowUp') setActive(Math.max(active - 1, 0))
    else if (key === 'Home') setActive(0)
    else if (key === 'End') setActive(last)
    else if (key === 'PageDown') setActive(Math.min(active + pageStep, last))
    else if (key === 'PageUp') setActive(Math.max(active - pageStep, 0))
    else return
    event.preventDefault()
  }

  return (
    <div ref={root} className={`select ${className}`}>
      <span id={`${id}-label`} className={hideLabel ? 'visually-hidden' : 'field-label'}>{label}</span>
      <div className="select-control">
        <button ref={trigger} type="button" role="combobox" className="select-trigger" aria-disabled={disabled || undefined}
          aria-labelledby={`${id}-label`} aria-haspopup="listbox" aria-expanded={open}
          aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${active}` : undefined}
          onClick={() => {
            // Safari does not focus a clicked button, and the keyboard handling depends on focus.
            trigger.current?.focus()
            if (disabled) return
            if (open) close()
            else show()
          }}
          onKeyDown={onKeyDown}
          // Firefox clicks a button when Space is released, which would undo the key press.
          onKeyUp={event => { if (event.key === ' ') event.preventDefault() }}
          onBlur={close}>
          <span className={selectedIndex < 0 ? 'select-value placeholder' : 'select-value'}>
            {options[selectedIndex]?.label ?? placeholder}
          </span>
          <Icon name="chevron" />
        </button>
        <ul ref={list} id={`${id}-list`} role="listbox" tabIndex={-1} aria-labelledby={`${id}-label`}
          className={`select-menu ${placement}`} hidden={!open}
          // Keep focus on the trigger so its blur handler does not close the menu before a click.
          onMouseDown={event => event.preventDefault()}>
          {options.map((option, index) => (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- The focused trigger handles every key.
            <li key={option.value} id={`${id}-${index}`} role="option" tabIndex={-1}
              aria-selected={index === selectedIndex}
              className={index === active ? 'select-option active' : 'select-option'}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(index)}>
              <span>{option.label}</span>
              {index === selectedIndex && <Icon name="check" />}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
