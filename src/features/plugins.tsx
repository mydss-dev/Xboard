import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { canonical } from '@/domain/records'
import { type FieldSpec, fieldsToDraft, changedFields } from '@/domain/forms'
import { pluginConfig, pluginValues, savePluginConfig, changePluginState } from '@/domain/plugin'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { PageTitle, Loading, ErrorBox, Empty, Refresh, SearchBox, Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
function PluginDialog({ plugin, onClose }: { plugin: RecordData; onClose: () => void }) {
  const { api } = useSession(),
    q = useQuery({
      queryKey: ['plugin-config', plugin.code],
      queryFn: () => pluginConfig(api, String(plugin.code)),
      staleTime: 0,
    })
  if (!q.data || q.isFetching || q.error)
    return (
      <EditorDialog
        title={String(plugin.name) + ' · 配置'}
        description="从后端加载完整配置。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Loading />}
      </EditorDialog>
    )
  return <PluginForm record={q.data} plugin={plugin} onClose={onClose} />
}
function PluginForm({
  record,
  plugin,
  onClose,
}: {
  record: RecordData
  plugin: RecordData
  onClose: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    code = String(plugin.code)
  const fields: FieldSpec[] = Object.entries(source)
    .filter(([, value]) => isRecord(value))
    .map(([key, raw]) => {
      const meta = raw as RecordData
      let options: [string, string][] | undefined
      if (meta.type === 'select') {
        if (Array.isArray(meta.options))
          options = meta.options.map((option) =>
            isRecord(option)
              ? [String(option.value), String(option.label ?? option.value)]
              : [String(option), String(option)],
          )
        else if (isRecord(meta.options))
          options = Object.entries(meta.options).map(([key, value]) => [key, String(value)])
      }
      return {
        key,
        label: String(meta.label || key),
        hint: typeof meta.description === 'string' ? meta.description : undefined,
        kind:
          typeof meta.value === 'boolean' || meta.type === 'switch'
            ? 'boolean'
            : typeof meta.value === 'number' || meta.type === 'number'
              ? 'number'
              : isRecord(meta.value) || Array.isArray(meta.value)
                ? 'json'
                : /password|token|secret|key/.test(key)
                  ? 'password'
                  : meta.type === 'textarea'
                    ? 'textarea'
                    : 'text',
        options,
      }
    })
  const values = pluginValues(source),
    [draft, setDraft] = useState(() => fieldsToDraft(values, fields)),
    dirty = canonical(draft) !== canonical(fieldsToDraft(values, fields))
  async function reload() {
    try {
      const fresh = await pluginConfig(api, code)
      setSource(fresh)
      setDraft(fieldsToDraft(pluginValues(fresh), fields))
      operation.reset()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    }
  }
  return (
    <EditorDialog
      title={String(plugin.name) + ' · 配置'}
      description="保留全部配置项；未改动的空值和高级值按原类型保留。"
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onReload={reload}
      onSave={
        fields.length
          ? () =>
              operation.run(
                () => savePluginConfig(api, code, source, changedFields(values, draft, fields)),
                (saved) => {
                  setSource(saved)
                  setDraft(fieldsToDraft(pluginValues(saved), fields))
                  toast.success('插件配置已保存，回读一致')
                },
              )
          : undefined
      }
    >
      <div className="form-grid">
        {fields.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => {
              setDraft({ ...draft, [spec.key]: value })
              operation.clearVerified()
            }}
          />
        ))}
      </div>
      {!fields.length && <p className="text-sm text-muted-foreground">此插件没有可配置项。</p>}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function Plugins() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<RecordData | null>(null)
  useUnsaved(false, operation.busy)
  const q = useQuery({
      queryKey: ['plugins'],
      queryFn: ({ signal }) => api.list('plugin/getPlugins', signal),
    }),
    rows = (q.data ?? []).filter((row) =>
      `${row.name} ${row.code}`.toLowerCase().includes(search.toLowerCase()),
    )
  async function refresh() {
    const result = await q.refetch()
    if (!result.error) operation.reset()
  }
  function action(plugin: RecordData, kind: 'enable' | 'disable' | 'install' | 'uninstall') {
    const label = { enable: '启用', disable: '禁用', install: '安装', uninstall: '卸载' }[kind]
    if (window.confirm(`确定${label}「${plugin.name}」？`))
      operation.run(
        () => changePluginState(api, plugin.code, kind),
        (saved) => {
          cache.setQueryData(['plugins'], saved)
          toast.success(label + '已核对')
        },
      )
  }
  const disabled = operation.busy || operation.reviewRequired
  return (
    <>
      <PageTitle
        title="插件"
        description="管理已安装扩展及其配置。"
        actions={<Refresh onClick={refresh} busy={q.isFetching || operation.busy} />}
      />
      <OperationFeedback operation={operation} />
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
          {rows.map((plugin) => (
            <section className="rounded-lg border p-6" key={String(plugin.code)}>
              <div className="mb-3 flex justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{String(plugin.name)}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {String(plugin.code)} · v{String(plugin.version)}
                  </p>
                </div>
                <Badge variant="secondary">
                  {plugin.is_installed ? (plugin.is_enabled ? '已启用' : '已安装') : '未安装'}
                </Badge>
              </div>
              <p className="min-h-12 text-sm leading-6 text-muted-foreground">
                {String(plugin.description ?? '')}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {plugin.is_installed ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => setEditing(plugin)}
                    >
                      配置
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => action(plugin, plugin.is_enabled ? 'disable' : 'enable')}
                    >
                      {plugin.is_enabled ? '禁用' : '启用'}
                    </Button>
                    {!plugin.is_protected && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled || Boolean(plugin.is_enabled)}
                        onClick={() => action(plugin, 'uninstall')}
                      >
                        卸载
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => action(plugin, 'install')}
                  >
                    安装
                  </Button>
                )}
                {Boolean(plugin.is_protected) && (
                  <span className="self-center text-xs text-muted-foreground">核心插件</span>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && <PluginDialog plugin={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
