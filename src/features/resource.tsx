import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { saveResource, removeResource } from '@/domain/resource'
import { removeGroup } from '@/domain/group'
import { fieldsToDraft, parseDraft } from '@/domain/forms'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { type ResourceSpec, resourceSpecs } from '@/features/resource-specs'
import { canonical, upsertRecord } from '@/domain/records'
import { text } from '@/domain/format'
import { RouteMatchEditor } from '@/features/route-match'
import { Button } from '@/components/ui/button'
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
} from '@/components/common'
function ResourceEditor({
  spec,
  record,
  onClose,
  onSaved,
  onReloadList,
}: {
  spec: ResourceSpec
  record: RecordData
  onClose: () => void
  onSaved: (saved: RecordData) => void
  onReloadList: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record)
  const fields = spec.fields ?? [],
    [draft, setDraft] = useState(() => fieldsToDraft(record, fields))
  const dirty = canonical(draft) !== canonical(fieldsToDraft(source, fields))
  async function save() {
    await operation.run(
      async () => {
        const values = parseDraft(draft, fields)
        if (
          spec.path === 'server/route/fetch' &&
          (!Array.isArray(values.match) ||
            !values.match.length ||
            !values.match.every((v) => typeof v === 'string' && v.trim()))
        )
          throw Error('匹配规则需要至少一条非空字符串')
        if (!spec.save) throw Error('缺少保存接口')
        return saveResource(
          api,
          { path: spec.path, save: spec.save, detail: spec.detail },
          source,
          values,
        )
      },
      (saved) => {
        setSource(saved)
        setDraft(fieldsToDraft(saved, fields))
        onSaved(saved)
        toast.success('已保存，回读一致')
      },
    )
  }
  async function reload() {
    try {
      if (source.id == null) {
        await onReloadList()
        onClose()
        return
      }
      const rows = await api.list(spec.path)
      let row = rows.find((r) => r.id === source.id)
      if (!row) throw Error('记录已不存在')
      if (spec.detail) {
        const data = await api.admin(spec.detail + '?id=' + source.id)
        if (!isRecord(data)) throw Error('详情格式不匹配')
        row = data
      }
      setSource(row)
      setDraft(fieldsToDraft(row, fields))
      operation.reset()
      onSaved(row)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    }
  }
  return (
    <EditorDialog
      title={(source.id != null ? '编辑' : '新增') + ' · ' + spec.title}
      description="保存后重新读取，确认实际配置。"
      dirty={dirty || source.id == null}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onSave={save}
      onReload={reload}
    >
      <div className="form-grid">
        {fields.map((field) =>
          spec.path === 'server/route/fetch' && field.key === 'match' ? (
            <RouteMatchEditor
              key={field.key}
              value={draft.match}
              onChange={(value) => {
                setDraft({ ...draft, match: value })
                operation.clearVerified()
              }}
            />
          ) : (
            <Field
              key={field.key}
              spec={field}
              value={draft[field.key]}
              onChange={(value) => {
                setDraft({ ...draft, [field.key]: value })
                operation.clearVerified()
              }}
            />
          ),
        )}
      </div>
      <OperationFeedback operation={operation} />
    </EditorDialog>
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
  const operation = useOperation()
  useUnsaved(false, operation.busy)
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
    try {
      setBusy(true)
      const rows = await api.list(spec.path)
      const fresh = rows.find((row) => row.id === r.id)
      if (!fresh) throw Error('记录已不存在，请刷新')
      const detail = spec.detail ? await api.admin(spec.detail + '?id=' + r.id) : fresh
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
    await operation.run(
      () =>
        name === 'groups'
          ? removeGroup(api, r)
          : removeResource(api, { list: spec.path, drop: spec.drop! }, r.id),
      async () => {
        await q.refetch()
        toast.success('删除已确认')
      },
    )
  }
  return (
    <>
      <PageTitle
        title={spec.title}
        description={spec.description}
        actions={
          <>
            <Refresh
              onClick={async () => {
                const result = await q.refetch()
                if (!result.error) operation.reset()
              }}
              busy={q.isFetching || operation.busy}
            />
            {spec.create && (
              <Button
                disabled={busy || operation.busy || operation.reviewRequired}
                onClick={() => setEditing(spec.defaults ?? {})}
              >
                <Plus size={16} />
                新增
              </Button>
            )}
          </>
        }
      />
      {error != null && <ErrorBox error={error} />}
      <OperationFeedback operation={operation} />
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
          <Empty filtered={!!search} />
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
                          disabled={busy || operation.busy || operation.reviewRequired}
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
                            disabled={busy || operation.busy || operation.reviewRequired}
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
          onReloadList={async () => {
            const result = await q.refetch()
            if (result.error) throw result.error
          }}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            cache.setQueryData<RecordData[]>(['resource', name], (old) => upsertRecord(old, saved))
            q.refetch()
          }}
        />
      )}
    </>
  )
}
