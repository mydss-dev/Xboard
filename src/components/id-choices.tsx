import { useId } from 'react'
import { type RecordData } from '@/api/client'
export function IdChoices({
  label,
  value,
  rows,
  onChange,
  stringIds = false,
}: {
  label: string
  value: unknown
  rows: RecordData[]
  onChange: (value: unknown[]) => void
  stringIds?: boolean
}) {
  const id = useId(),
    selected = Array.isArray(value) ? value : []
  const unknown: RecordData[] = selected
    .filter((v) => !rows.some((row) => String(row.id) === String(v)))
    .map((v) => ({ id: v, name: `ID ${v}（当前未返回）` }))
  return (
    <fieldset className="col-span-full">
      <legend className="mb-3 text-sm font-medium">{label}</legend>
      <div className="grid max-h-52 gap-2 overflow-auto rounded-lg border p-3 sm:grid-cols-2">
        {[...rows, ...unknown].map((row) => (
          <label
            key={String(row.id)}
            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm"
            htmlFor={id + '-' + row.id}
          >
            <input
              id={id + '-' + row.id}
              type="checkbox"
              checked={selected.some((v) => String(v) === String(row.id))}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selected, stringIds ? String(row.id) : Number(row.id)]
                    : selected.filter((v) => String(v) !== String(row.id)),
                )
              }
            />
            <span>{String(row.name ?? row.remarks ?? row.id)}</span>
            <span className="text-xs text-muted-foreground">#{String(row.id)}</span>
          </label>
        ))}
        {rows.length + unknown.length === 0 && (
          <p className="text-sm text-muted-foreground">暂无可选项</p>
        )}
      </div>
    </fieldset>
  )
}
