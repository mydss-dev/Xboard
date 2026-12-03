import { type ReactNode, useId } from 'react'
import { AlertCircle, RefreshCw, Search } from 'lucide-react'
import { ApiError } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
export function PageTitle({
  title,
  description,
  actions,
}: {
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>
    </div>
  )
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="error-box">
      <AlertCircle size={18} />
      <div>
        <strong>{error instanceof Error ? error.message : '请求失败'}</strong>
        {error instanceof ApiError &&
          Object.entries(error.fields).map(([k, v]) => (
            <p key={k}>
              {k}：{v.join('；')}
            </p>
          ))}
        {retry && (
          <Button variant="outline" size="sm" onClick={retry}>
            重新查询
          </Button>
        )}
      </div>
    </div>
  )
}
export function Loading() {
  return (
    <div role="status" className="p-12 text-center text-muted-foreground">
      正在读取…
    </div>
  )
}
export function Empty({ filtered = false }: { filtered?: boolean }) {
  return (
    <div className="p-12 text-center">
      <p className="font-medium">{filtered ? '没有符合条件的记录' : '暂无记录'}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {filtered ? '调整搜索关键词或筛选条件后重试。' : '新的记录会显示在这里。'}
      </p>
    </div>
  )
}
export function Refresh({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  return (
    <Button variant="outline" onClick={onClick} disabled={busy}>
      <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
      刷新
    </Button>
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder = '搜索名称或 ID',
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <div className="relative max-w-sm flex-1">
      <Search
        size={16}
        className="pointer-events-none absolute top-3 left-3 text-muted-foreground"
      />
      <Input
        aria-label={placeholder}
        className="pl-9"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  )
}
export function NativeSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  const id = useId()
  return (
    <label className="flex items-center gap-2 text-sm" htmlFor={id}>
      <span className="sr-only">{label}</span>
      <select
        id={id}
        aria-label={label}
        className="native-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, l]) => (
          <option value={v} key={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Pager({
  page,
  size,
  total,
  onPage,
  onSize,
}: {
  page: number
  size: number
  total: number
  onPage: (n: number) => void
  onSize: (n: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <div className="pager">
      <span>共 {total} 条</span>
      <div className="flex items-center gap-2">
        <NativeSelect
          label="每页条数"
          value={String(size)}
          onChange={(v) => onSize(Number(v))}
          options={[10, 20, 50, 100].map((n) => [String(n), `${n} 条 / 页`])}
        />
        <span className="px-2 tabular-nums">
          {page} / {pages}
        </span>
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          上一页
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          下一页
        </Button>
      </div>
    </div>
  )
}
export function Field({
  spec,
  value,
  onChange,
}: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
}) {
  const id = useId()
  const hint = id + '-hint'
  return (
    <div
      className={spec.kind === 'json' || spec.kind === 'textarea' ? 'field col-span-full' : 'field'}
    >
      <Label htmlFor={id}>
        {spec.label}
        {spec.required && ' *'}
      </Label>
      {spec.kind === 'boolean' ? (
        <select
          id={id}
          aria-label={spec.label}
          className="native-select"
          value={value === true || value === 1 || value === '1' ? '1' : '0'}
          onChange={(e) => onChange(e.target.value === '1')}
          disabled={spec.disabled}
        >
          <option value="1">是</option>
          <option value="0">否</option>
        </select>
      ) : spec.options ? (
        <select
          id={id}
          aria-label={spec.label}
          className="native-select"
          value={value == null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value)}
          disabled={spec.disabled}
        >
          {!spec.options.some(([option]) => option === (value == null ? '' : String(value))) && (
            <option value={value == null ? '' : String(value)}>
              {value == null || value === '' ? '未设置' : `当前值：${String(value)}`}
            </option>
          )}
          {spec.options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ) : spec.kind === 'json' || spec.kind === 'textarea' ? (
        <textarea
          id={id}
          aria-label={spec.label}
          className={`text-area ${spec.kind === 'json' ? 'font-mono' : ''}`}
          spellCheck={false}
          rows={spec.kind === 'json' ? 8 : 3}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={spec.hint ? hint : undefined}
          disabled={spec.disabled}
        />
      ) : (
        <Input
          id={id}
          aria-label={spec.label}
          type={
            spec.kind === 'datetime'
              ? 'datetime-local'
              : spec.kind === 'email'
                ? 'email'
                : spec.kind === 'number'
                  ? 'number'
                  : spec.kind === 'password'
                    ? 'password'
                    : 'text'
          }
          required={spec.required}
          min={spec.min}
          max={spec.max}
          step={spec.step ?? (spec.integer ? '1' : 'any')}
          disabled={spec.disabled}
          value={value == null ? '' : String(value)}
          onChange={(e) =>
            onChange(
              spec.kind === 'number'
                ? e.target.value === ''
                  ? null
                  : Number(e.target.value)
                : e.target.value,
            )
          }
          aria-describedby={spec.hint ? hint : undefined}
        />
      )}
      {spec.hint && <p id={hint}>{spec.hint}</p>}
    </div>
  )
}
