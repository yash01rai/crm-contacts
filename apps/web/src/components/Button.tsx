import type { ComponentProps } from 'react'

interface ButtonProps extends ComponentProps<'button'> {
  variant?: 'primary' | 'secondary' | 'danger' | 'quiet'
}

// Default to type="button" so an action inside a form never submits it by accident.
// The disabled attribute would drop keyboard focus when a button turns off after a press, such as
// Next while its page loads. aria-disabled keeps focus here, and the click handler does nothing.
export function Button({
  variant = 'primary', type = 'button', className = '', disabled = false, onClick, ...props
}: ButtonProps) {
  return (
    <button type={type} className={`button ${variant} ${className}`} {...props} aria-disabled={disabled || undefined}
      onClick={event => {
        // Pressing Enter in a form also clicks its submit button, so this blocks that route too.
        if (disabled) event.preventDefault()
        else onClick?.(event)
      }} />
  )
}
