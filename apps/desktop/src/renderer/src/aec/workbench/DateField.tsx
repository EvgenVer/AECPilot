// A date typed or picked (tasks T101, T160). The browser reports a change after every digit,
// and «0002-12-15» is a date to it: a typed one is saved on Enter or on leaving the field, one
// picked in the calendar at once.

import { useRef } from 'react'

import { isDay } from './gantt/gantt-pure'

export function DateField({
  value: written,
  onSave,
  ...rest
}: {
  value: string
  /** False when it was not saved: the field shows the card's date again. */
  onSave: (value: string) => Promise<boolean>
} & Omit<
  React.ComponentProps<'input'>,
  'value' | 'defaultValue' | 'type' | 'onChange' | 'onBlur' | 'onKeyDown'
>): React.JSX.Element {
  // A date written into the file by hand may be no day: the field is empty then, and leaving it
  // untouched does not erase what is written.
  const value = isDay(written) ? written : ''
  const typing = useRef(false)
  const saved = useRef(value)
  const save = (input: HTMLInputElement): void => {
    const next = input.value
    // Half a date, or a year still being typed, is not «no date».
    if (input.validity.badInput || (next && next < '1900')) {
      input.value = value
      return
    }
    if (next === saved.current) return
    saved.current = next
    void onSave(next).then((kept) => {
      if (kept) return
      input.value = input.defaultValue
      saved.current = input.defaultValue
    })
  }
  return (
    <input
      {...rest}
      key={value}
      ref={(input) => {
        if (input) saved.current = value
      }}
      type="date"
      defaultValue={value}
      onChange={(event) => {
        if (!typing.current) save(event.currentTarget)
      }}
      onPointerDown={() => {
        typing.current = false
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        else if (event.key === 'Escape') {
          event.currentTarget.value = saved.current
          event.currentTarget.blur()
        } else if (event.key !== 'Tab') typing.current = true
      }}
      onBlur={(event) => {
        typing.current = false
        save(event.currentTarget)
      }}
    />
  )
}
