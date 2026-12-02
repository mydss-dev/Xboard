import { type ReactNode, useId } from 'react'
import { AlertCircle, RefreshCw, Search } from 'lucide-react'
import { ApiError, type RecordData } from '@/api/client'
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
      <div className="flex items-center gap-2">{actions}</div>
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
export function Empty() {
  return (
    <div className="p-12 text-center">
      <p className="font-medium">没有符合条件的记录</p>
      <p className="mt-1 text-sm text-muted-foreground">调整筛选条件后重试。</p>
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
export interface FieldSpec {
  key: string
  label: string
  kind?: 'text' | 'number' | 'boolean' | 'json' | 'textarea' | 'password'
  hint?: string
  required?: boolean
  options?: [string, string][]
  min?: number
  step?: string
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
          className="native-select"
          value={value ? '1' : '0'}
          onChange={(e) => onChange(e.target.value === '1')}
        >
          <option value="1">是</option>
          <option value="0">否</option>
        </select>
      ) : spec.options ? (
        <select
          id={id}
          className="native-select"
          value={value == null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value)}
        >
          {spec.options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ) : spec.kind === 'json' || spec.kind === 'textarea' ? (
        <textarea
          id={id}
          className={`text-area ${spec.kind === 'json' ? 'font-mono' : ''}`}
          spellCheck={false}
          rows={spec.kind === 'json' ? 8 : 3}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={spec.hint ? hint : undefined}
        />
      ) : (
        <Input
          id={id}
          type={spec.kind === 'number' ? 'number' : spec.kind === 'password' ? 'password' : 'text'}
          required={spec.required}
          min={spec.min}
          step={spec.step ?? 'any'}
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
export function fieldsToDraft(original: RecordData, fields: FieldSpec[]): RecordData {
  return Object.fromEntries(
    fields.map((f) => [
      f.key,
      f.kind === 'json'
        ? JSON.stringify(original[f.key] ?? null, null, 2)
        : (original[f.key] ?? (f.kind === 'boolean' ? false : f.kind === 'number' ? null : '')),
    ]),
  )
}
export function parseDraft(draft: RecordData, fields: FieldSpec[]): RecordData {
  return Object.fromEntries(
    fields.map((f) => {
      let v = draft[f.key]
      if (f.kind === 'json') {
        try {
          v = JSON.parse(String(v))
        } catch {
          throw Error(`${f.label}：JSON 格式错误`)
        }
      }
      if (f.kind === 'number') {
        if (v === '' || v == null) v = null
        else {
          v = Number(v)
          if (!Number.isFinite(v)) throw Error(`${f.label}需要有效数字`)
        }
      }
      if (f.required && (v == null || v === '')) throw Error(`${f.label}不能为空`)
      return [f.key, v]
    }),
  )
}
