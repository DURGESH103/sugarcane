import { Search, X } from 'lucide-react'
import { Input } from './Input'

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  label,
  id,
  autoFocus,
  inputSize = 'md',
  invalid,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label: string
  id?: string
  autoFocus?: boolean
  inputSize?: 'md' | 'lg'
  invalid?: boolean
}) {
  return (
    <Input
      id={id}
      autoFocus={autoFocus}
      inputSize={inputSize}
      invalid={invalid}
      type="search"
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      leading={<Search className="size-4" />}
      trailing={
        value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            className="inline-flex size-9 items-center justify-center rounded-md text-slate-400 hover:text-slate-700"
            aria-label="Clear search"
          >
            <X className="size-4" />
          </button>
        ) : undefined
      }
      className="[&::-webkit-search-cancel-button]:hidden"
    />
  )
}
