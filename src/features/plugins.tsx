import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/node'
import {
  PageTitle,
  Loading,
  ErrorBox,
  Empty,
  Refresh,
  SearchBox,
  Field,
  fieldsToDraft,
  parseDraft,
  type FieldSpec,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
const valuesOf = (config: RecordData) =>
  Object.fromEntries(
    Object.entries(config)
      .filter(([, v]) => isRecord(v))
      .map(([k, v]) => [k, (v as RecordData).value]),
  )
function PluginConfig({ plugin, onClose }: { plugin: RecordData; onClose: () => void }) {
  const { api } = useSession()
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  function close() {
    if (busy) return
    if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return
    onClose()
  }
  const q = useQuery({
    queryKey: ['plugin-config', plugin.code],
    queryFn: () => api.admin('plugin/config?code=' + encodeURIComponent(String(plugin.code))),
    staleTime: 0,
  })
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent className="editor-dialog" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{String(plugin.name)} · 配置</DialogTitle>
          <DialogDescription>保留完整配置项，保存后重新查询核对。</DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : isRecord(q.data) && Object.keys(q.data).length ? (
          <PluginConfigForm
            code={String(plugin.code)}
            config={q.data}
            onClose={close}
            onDirtyChange={setDirty}
            onBusyChange={setBusy}
          />
        ) : (
          <div className="p-6 text-muted-foreground">此插件没有可配置项。</div>
        )}
      </DialogContent>
    </Dialog>
  )
}
function PluginConfigForm({
  code,
  config,
  onClose,
  onDirtyChange,
  onBusyChange,
}: {
  code: string
  config: RecordData
  onClose: () => void
  onDirtyChange: (value: boolean) => void
  onBusyChange: (value: boolean) => void
}) {
  const { api } = useSession()
  const [source, setSource] = useState(config)
  const vals = valuesOf(source)
  const fields: FieldSpec[] = Object.entries(source)
    .filter(([, v]) => isRecord(v))
    .map(([key, raw]) => {
      const v = raw as RecordData
      let options: [string, string][] | undefined
      if (v.type === 'select') {
        if (Array.isArray(v.options))
          options = v.options.map((o) =>
            isRecord(o) ? [String(o.value), String(o.label ?? o.value)] : [String(o), String(o)],
          )
        else if (isRecord(v.options))
          options = Object.entries(v.options).map(([k, v]) => [k, String(v)])
      }
      return {
        key,
        label: String(v.label || key),
        hint: typeof v.description === 'string' ? v.description : undefined,
        kind:
          typeof v.value === 'boolean' || v.type === 'switch'
            ? 'boolean'
            : typeof v.value === 'number' || v.type === 'number'
              ? 'number'
              : isRecord(v.value) || Array.isArray(v.value)
                ? 'json'
                : /password|token|secret|key/.test(key)
                  ? 'password'
                  : v.type === 'textarea'
                    ? 'textarea'
                    : 'text',
        options,
      }
    })
  const [draft, setDraft] = useState(() => fieldsToDraft(vals, fields))
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const dirty = canonical(draft) !== canonical(fieldsToDraft(vals, fields))
  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  useEffect(() => {
    onBusyChange(busy)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const payload = parseDraft(draft, fields)
      const fresh = await api.admin('plugin/config?code=' + encodeURIComponent(code))
      if (!isRecord(fresh) || canonical(valuesOf(fresh)) !== canonical(vals))
        throw Error('插件配置已变化，请重新打开')
      await api.admin('plugin/config', { code, config: payload }, { envelope: true })
      const saved = await api.admin('plugin/config?code=' + encodeURIComponent(code))
      if (!isRecord(saved)) throw new ReadbackError(['插件配置格式'])
      const after = valuesOf(saved)
      const mismatch = Object.keys(payload).filter(
        (k) => canonical(payload[k]) !== canonical(after[k]),
      )
      if (mismatch.length) throw new ReadbackError(mismatch)
      setSource(saved)
      setDraft(fieldsToDraft(after, fields))
      toast.success('插件配置已保存，回读一致')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={save}>
      <div className="editor-scroll">
        <div className="form-grid">
          {fields.map((f) => (
            <Field
              key={f.key}
              spec={f}
              value={draft[f.key]}
              onChange={(v) => setDraft({ ...draft, [f.key]: v })}
            />
          ))}
        </div>
        {error != null && <ErrorBox error={error} />}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          关闭
        </Button>
        <Button type="submit" disabled={busy || !dirty}>
          {busy ? '保存并核对中…' : '保存并核对'}
        </Button>
      </DialogFooter>
    </form>
  )
}
export function Plugins() {
  const { api } = useSession()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<RecordData | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const q = useQuery({
    queryKey: ['plugins'],
    queryFn: ({ signal }) => api.list('plugin/getPlugins', signal),
  })
  const rows = (q.data ?? []).filter((r) =>
    `${r.name} ${r.code}`.toLowerCase().includes(search.toLowerCase()),
  )
  async function action(plugin: RecordData, kind: 'enable' | 'disable' | 'install' | 'uninstall') {
    const label = { enable: '启用', disable: '禁用', install: '安装', uninstall: '卸载' }[kind]
    if (!window.confirm(`确定${label}「${plugin.name}」？`)) return
    setBusy(true)
    setError(null)
    try {
      await api.admin('plugin/' + kind, { code: plugin.code }, { envelope: true })
      const fresh = await api.list('plugin/getPlugins')
      const updated = fresh.find((p) => p.code === plugin.code)
      if (!updated) throw new ReadbackError(['未找到插件'])
      if (
        (kind === 'enable' && updated.is_enabled !== true) ||
        (kind === 'disable' && updated.is_enabled !== false) ||
        (kind === 'install' && updated.is_installed !== true) ||
        (kind === 'uninstall' && updated.is_installed !== false)
      )
        throw new ReadbackError(['插件状态'])
      await q.refetch()
      toast.success(`${label}已核对`)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <PageTitle
        title="插件"
        description="管理已安装扩展及其配置。"
        actions={<Refresh busy={q.isFetching} onClick={() => q.refetch()} />}
      />
      {error != null && <ErrorBox error={error} />}
      <div className="mb-5">
        <SearchBox value={search} onChange={setSearch} placeholder="搜索插件名称或标识" />
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : !rows.length ? (
        <Empty />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((p) => (
            <section className="rounded-lg border p-6" key={String(p.code)}>
              <div className="mb-3 flex justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{String(p.name)}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {String(p.code)} · v{String(p.version)}
                  </p>
                </div>
                <Badge variant="secondary">
                  {p.is_installed ? (p.is_enabled ? '已启用' : '已安装') : '未安装'}
                </Badge>
              </div>
              <p className="min-h-12 text-sm leading-6 text-muted-foreground">
                {String(p.description ?? '')}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {p.is_installed ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditing(p)}
                      disabled={busy}
                    >
                      配置
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => action(p, p.is_enabled ? 'disable' : 'enable')}
                    >
                      {p.is_enabled ? '禁用' : '启用'}
                    </Button>
                    {!p.is_protected && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy || Boolean(p.is_enabled)}
                        onClick={() => action(p, 'uninstall')}
                      >
                        卸载
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => action(p, 'install')}
                  >
                    安装
                  </Button>
                )}
                {Boolean(p.is_protected) && (
                  <span className="self-center text-xs text-muted-foreground">核心插件</span>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && <PluginConfig plugin={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
