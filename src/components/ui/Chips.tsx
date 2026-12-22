import { clsx } from 'clsx'

interface ChipsProps<T extends string> {
  label: string
  options: readonly { id: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

/** One choice out of a few, such as a market or a filter. */
export default function Chips<T extends string>({ label, options, value, onChange }: ChipsProps<T>) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.id} type="button" aria-pressed={option.id === value} onClick={() => onChange(option.id)} className={clsx('chip', option.id === value && 'chip-on')}>
          {option.label}
        </button>
      ))}
    </div>
  )
}
