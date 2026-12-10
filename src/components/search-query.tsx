import { ClearableInput } from '@/components/common'

// Keep the query field and its value in one control across management lists.
export function SearchQuery({
  field,
  onFieldChange,
  options,
  value,
  onChange,
  onClear,
  placeholder,
  inputType = 'text',
}: {
  field: string
  onFieldChange: (field: string) => void
  options: [string, string][]
  value: string
  onChange: (value: string) => void
  placeholder: string
  onClear?: () => void
  inputType?: 'text' | 'email'
}) {
  return (
    <div className="search-query flex min-w-0 max-w-lg flex-1 basis-full items-center rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring/30 sm:basis-80">
      <select
        aria-label="搜索字段"
        className="h-9 max-w-36 shrink-0 rounded-l-md border-0 border-r bg-transparent px-3 text-sm outline-none max-sm:max-w-28"
        value={field}
        onChange={(e) => onFieldChange(e.target.value)}
      >
        {options.map(([key, label]) => (
          <option value={key} key={key}>
            {label}
          </option>
        ))}
      </select>
      <ClearableInput
        wrapperClassName="min-w-0 flex-1"
        onClear={onClear}
        aria-label={placeholder}
        placeholder={placeholder}
        type={inputType}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 border-0 bg-transparent shadow-none focus-visible:ring-0"
      />
    </div>
  )
}
