import { useId } from 'react'
export function ActionSelect({
  label,
  disabled = false,
  actions,
}: {
  label: string
  disabled?: boolean
  actions: { label: string; run: () => void; disabled?: boolean }[]
}) {
  const id = useId()
  return (
    <select
      id={id}
      aria-label={label}
      value=""
      disabled={disabled}
      className="native-select text-sm"
      onChange={(event) => {
        const index = Number(event.target.value)
        event.target.value = ''
        actions[index]?.run()
      }}
    >
      <option value="" disabled>
        更多操作
      </option>
      {actions.map((action, index) => (
        <option key={action.label} value={index} disabled={action.disabled}>
          {action.label}
        </option>
      ))}
    </select>
  )
}
