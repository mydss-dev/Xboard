import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { pluginSummaries, changePluginState } from '@/domain/plugin'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { OperationFeedback } from '@/components/editor-dialog'
import {
  PageTitle,
  Loading,
  ErrorBox,
  Empty,
  Refresh,
  SearchBox,
  NativeSelect,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PluginDialog } from '@/features/plugin-editor'
import { PluginUpload } from '@/features/plugin-upload'
import { upgradePlugin, removePlugin } from '@/domain/plugin-lifecycle'
import { Link } from '@tanstack/react-router'
export function Plugins() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [status, setStatus] = useState('all'),
    [editing, setEditing] = useState<RecordData | null>(null),
    [uploading, setUploading] = useState(false)
  useUnsaved(false, operation.busy)
  const q = useQuery({
      queryKey: ['plugins'],
      queryFn: () => pluginSummaries(api),
    }),
    rows = (q.data ?? []).filter(
      (row) =>
        `${row.name} ${row.code}`.toLowerCase().includes(search.toLowerCase()) &&
        (type === 'all' || row.type === type) &&
        (status === 'all' ||
          (status === 'uninstalled'
            ? !row.is_installed
            : row.is_installed && Boolean(row.is_enabled) === (status === 'enabled'))),
    )
  async function refresh() {
    const result = await q.refetch()
    if (!result.error) operation.reset()
  }
  function accepted(rows: RecordData[]) {
    cache.setQueryData(['plugins'], rows)
    void cache.invalidateQueries({ queryKey: ['plugin-extension-catalog'] })
    void cache.invalidateQueries({ queryKey: ['plugin-extension-records'] })
  }
  function lifecycle(plugin: RecordData, kind: 'upgrade' | 'delete') {
    const message =
      kind === 'upgrade'
        ? `升级「${plugin.name}」到本地文件版本 ${plugin.version}？后端会运行迁移和升级钩子，结束后自动启用插件。`
        : `永久删除「${plugin.name}」的插件文件？此入口只接受未安装插件，删除后无法从本后台恢复。`
    if (window.confirm(message))
      operation.run(
        () => (kind === 'upgrade' ? upgradePlugin(api, plugin) : removePlugin(api, plugin)),
        accepted,
      )
  }
  function action(plugin: RecordData, kind: 'enable' | 'disable' | 'install' | 'uninstall') {
    const label = { enable: '启用', disable: '禁用', install: '安装', uninstall: '卸载' }[kind]
    if (
      window.confirm(
        `确定${label}「${plugin.name}」？${plugin.type === 'payment' ? '支付插件的状态会影响对应渠道可用性。' : ''}${kind === 'uninstall' ? '卸载可能回滚插件数据，请先核对依赖。' : ''}`,
      )
    )
      operation.run(
        () => changePluginState(api, plugin, kind),
        (saved) => {
          accepted(saved)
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
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/plugin-extensions">扩展页面</Link>
            </Button>
            <Button
              disabled={disabled || q.isPending || !!q.error}
              onClick={() => setUploading(true)}
            >
              上传插件包
            </Button>
            <Refresh onClick={refresh} busy={q.isFetching || operation.busy} />
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <div className="mb-5 flex flex-wrap gap-3 max-sm:[&>div:first-child]:basis-full">
        <SearchBox value={search} onChange={setSearch} placeholder="搜索插件名称或标识" />
        <NativeSelect
          label="插件类型"
          value={type}
          onChange={setType}
          options={[
            ['all', '全部类型'],
            ['payment', '支付插件'],
            ['feature', '功能插件'],
          ]}
        />
        <NativeSelect
          label="插件状态"
          value={status}
          onChange={setStatus}
          options={[
            ['all', '全部状态'],
            ['enabled', '已启用'],
            ['disabled', '已安装未启用'],
            ['uninstalled', '未安装'],
          ]}
        />
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : !rows.length ? (
        <Empty filtered={!!search || type !== 'all' || status !== 'all'} />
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
                {plugin.is_installed === true && plugin.need_upgrade === true && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => lifecycle(plugin, 'upgrade')}
                  >
                    升级并启用
                  </Button>
                )}
                {plugin.is_protected === false &&
                  plugin.can_be_deleted === true &&
                  !plugin.is_installed &&
                  !plugin.is_enabled && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      onClick={() => lifecycle(plugin, 'delete')}
                    >
                      删除文件
                    </Button>
                  )}
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && <PluginDialog plugin={editing} onClose={() => setEditing(null)} />}
      {uploading && <PluginUpload onClose={() => setUploading(false)} onSaved={accepted} />}
    </>
  )
}
