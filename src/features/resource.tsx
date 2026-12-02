import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { ApiError, isRecord, type RecordData } from '@/api/client'
import { type ResourceSpec, resourceSpecs } from '@/features/resource-specs'
import { canonical, differences, pick, ReadbackError } from '@/domain/node'
import { text } from '@/domain/format'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  PageTitle,
  Refresh,
  SearchBox,
  ErrorBox,
  Loading,
  Empty,
  Pager,
  Field,
  fieldsToDraft,
  parseDraft,
} from '@/components/common'
function equivalent(expected: RecordData, actual: RecordData) {
  const next = { ...actual }
  for (const k of Object.keys(expected)) {
    if (typeof expected[k] === 'number' && next[k] != null) next[k] = Number(next[k])
    if (typeof expected[k] === 'boolean' && next[k] != null) next[k] = Boolean(next[k])
    if (expected[k] === '' && next[k] === null) next[k] = ''
  }
  return differences(expected, next)
}
function ResourceEditor({
  spec,
  record,
  onClose,
  onSaved,
}: {
  spec: ResourceSpec
  record: RecordData
  onClose: () => void
  onSaved: (saved: RecordData) => void
}) {
  const { api } = useSession()
  const fields = spec.fields ?? []
  const [source, setSource] = useState(record)
  const [draft, setDraft] = useState(() => fieldsToDraft(record, fields))
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState(false)
  const [reviewRequired, setReviewRequired] = useState(false)
  const dirty = canonical(draft) !== canonical(fieldsToDraft(source, fields))
  function close() {
    if (busy) return
    if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return
    onClose()
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!spec.save) return
    setBusy(true)
    setError(null)
    let posted = false
    try {
      const values = parseDraft(draft, fields)
      if (
        spec.path === 'server/route/fetch' &&
        (!Array.isArray(values.match) ||
          !values.match.length ||
          !values.match.every((v) => typeof v === 'string' && v.trim()))
      )
        throw Error('匹配规则需要至少一条非空字符串')
      const before = await api.list(spec.path)
      if (source.id != null) {
        let fresh = before.find((r) => r.id === source.id)
        if (!fresh) throw Error('记录已不存在')
        if (spec.detail) {
          const data = await api.admin(spec.detail + '?id=' + source.id)
          if (!isRecord(data)) throw Error('详情格式不匹配')
          fresh = data
        }
        if (
          canonical(
            pick(
              fresh,
              fields.map((f) => f.key),
            ),
          ) !==
          canonical(
            pick(
              source,
              fields.map((f) => f.key),
            ),
          )
        )
          throw Error('记录已变更，请重新打开编辑器')
      }
      const payload = { ...(source.id != null ? { id: source.id } : {}), ...values }
      await api.admin(spec.save, payload)
      posted = true
      const after = await api.list(spec.path)
      let saved =
        source.id != null
          ? after.find((r) => r.id === source.id)
          : after
              .filter((r) => !before.some((b) => b.id === r.id))
              .find((r) => equivalent(values, r).length === 0)
      if (!saved) throw new ReadbackError(['未找到保存后的记录'])
      if (spec.detail) {
        const data = await api.admin(spec.detail + '?id=' + saved.id)
        if (!isRecord(data)) throw new ReadbackError(['详情格式'])
        saved = data
      }
      const mismatch = equivalent(values, saved)
      if (mismatch.length) throw new ReadbackError(mismatch)
      setSource(saved)
      setDraft(fieldsToDraft(saved, fields))
      setVerified(true)
      setReviewRequired(false)
      toast.success('已保存，回读一致')
      onSaved(saved)
    } catch (e) {
      setError(e)
      if (posted || e instanceof ReadbackError || (e instanceof ApiError && e.uncertain))
        setReviewRequired(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent className="editor-dialog" onInteractOutside={(e) => e.preventDefault()}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>
              {source.id != null ? '编辑' : '新增'} · {spec.title}
            </DialogTitle>
            <DialogDescription>保存后重新读取，确认实际配置。</DialogDescription>
          </DialogHeader>
          <div className="editor-scroll">
            <div className="form-grid">
              {fields.map((f) => (
                <Field
                  key={f.key}
                  spec={f}
                  value={draft[f.key]}
                  onChange={(v) => {
                    setDraft({ ...draft, [f.key]: v })
                    setVerified(false)
                  }}
                />
              ))}
            </div>
            {error != null && (
              <div className="mt-4">
                <ErrorBox error={error} />
                {reviewRequired && (
                  <p className="mt-3 text-sm text-muted-foreground">
                    请关闭并刷新列表核对结果，再继续编辑，以免重复提交。
                  </p>
                )}
              </div>
            )}
            {verified && (
              <p role="status" className="mt-4 rounded-md border p-3 text-sm">
                已保存，并已重新查询确认配置一致。
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={close} disabled={busy}>
              关闭
            </Button>
            <Button
              type="submit"
              disabled={busy || reviewRequired || (!dirty && source.id != null)}
            >
              {busy ? '保存并核对中…' : '保存并核对'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
export function ResourcePage({ name }: { name: string }) {
  const spec = resourceSpecs[name]
  const { api } = useSession()
  const cache = useQueryClient()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [editing, setEditing] = useState<RecordData | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const q = useQuery({
    queryKey: ['resource', name],
    queryFn: ({ signal }) => api.list(spec.path, signal),
  })
  const rows = (q.data ?? []).filter((r) =>
    [r.id, r.name, r.title, r.code, r.remarks].some((v) =>
      String(v ?? '')
        .toLowerCase()
        .includes(search.toLowerCase()),
    ),
  )
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)))
  async function edit(r: RecordData) {
    setError(null)
    if (!spec.detail) {
      setEditing(r)
      return
    }
    try {
      setBusy(true)
      const detail = await api.admin(spec.detail + '?id=' + r.id)
      if (!isRecord(detail)) throw Error('详情返回格式不匹配')
      setEditing(detail)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  async function drop(r: RecordData) {
    if (
      !spec.drop ||
      !window.confirm(`确定删除「${r.name ?? r.title ?? r.remarks ?? r.id}」？此操作不可撤回。`)
    )
      return
    setBusy(true)
    setError(null)
    try {
      await api.admin(spec.drop, { id: r.id })
      const after = await api.list(spec.path)
      if (after.some((a) => a.id === r.id)) throw new ReadbackError(['记录仍然存在'])
      await q.refetch()
      toast.success('删除已确认')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <PageTitle
        title={spec.title}
        description={spec.description}
        actions={
          <>
            <Refresh onClick={() => q.refetch()} busy={q.isFetching} />
            {spec.create && (
              <Button onClick={() => setEditing(spec.defaults ?? {})}>
                <Plus size={16} />
                新增
              </Button>
            )}
          </>
        }
      />
      {error != null && <ErrorBox error={error} />}
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
          />
          <span className="ml-auto text-xs text-muted-foreground">全部结果内筛选</span>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !rows.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {spec.columns.map((c) => (
                  <TableHead key={c.label}>{c.label}</TableHead>
                ))}
                {spec.save && <TableHead>操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={text(r.id ?? r.code)}>
                  {spec.columns.map((c) => (
                    <TableCell className="max-w-sm whitespace-normal" key={c.label}>
                      {c.render(r)}
                    </TableCell>
                  ))}
                  {spec.save && (
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => edit(r)}
                          disabled={busy}
                          aria-label={`编辑 ${r.name ?? r.title ?? r.remarks ?? r.id}`}
                        >
                          <Pencil size={14} />
                          编辑
                        </Button>
                        {spec.drop && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`删除 ${r.name ?? r.title ?? r.remarks ?? r.id}`}
                            onClick={() => drop(r)}
                            disabled={busy}
                          >
                            <Trash2 size={14} />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.error && (
          <Pager
            page={current}
            size={size}
            total={rows.length}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {editing && (
        <ResourceEditor
          spec={spec}
          record={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            cache.setQueryData<RecordData[]>(['resource', name], (old) =>
              old?.some((r) => r.id === saved.id)
                ? old.map((r) => (r.id === saved.id ? saved : r))
                : [...(old ?? []), saved],
            )
            q.refetch()
          }}
        />
      )}
    </>
  )
}
