import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  themeList,
  themeSummaries,
  themeConfig,
  themeSchema,
  findTheme,
  saveTheme,
  switchTheme,
  removeTheme,
  uploadTheme,
  assertThemeRemovable,
  type ThemeRow,
  type ThemeSummary,
  type ThemePackage,
} from '@/domain/theme'
import { inspectThemePackage } from '@/domain/theme-package'
import { dynamicDraft } from '@/domain/dynamic'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { PageTitle, Refresh, Loading, ErrorBox, Empty, SearchBox } from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { DynamicFields } from '@/components/dynamic-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function ThemeEditor({
  summary,
  onClose,
  onSaved,
}: {
  summary: ThemeSummary
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [row, setRow] = useState<ThemeRow | null>(null),
    [values, setValues] = useState<RecordData>({}),
    [draft, setDraft] = useState<RecordData>({}),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null),
    [secrets, setSecrets] = useState(false),
    operation = useOperation()
  const accept = (theme: ThemeRow, config: RecordData) => {
    setRow(theme)
    setValues(config)
    setDraft(dynamicDraft(themeSchema(theme, config), config))
    setSecrets(false)
  }
  const load = async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      const { row } = await findTheme(api, summary),
        config = await themeConfig(api, row.id, signal)
      if (!signal?.aborted) {
        accept(row, config)
        operation.reset()
      }
    } catch (e) {
      if (!signal?.aborted) setError(e)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }
  useEffect(() => {
    const c = new AbortController()
    void load(c.signal)
    return () => c.abort()
  }, [api, summary.id])
  const dirty =
    row !== null && canonical(draft) !== canonical(dynamicDraft(themeSchema(row, values), values))
  return (
    <EditorDialog
      title={summary.id + ' · 配置'}
      description="读取可能在后端初始化默认值。仅提交已修改字段，完整回读核对高级字段；配置不在管理端执行。"
      dirty={dirty}
      busy={loading || operation.busy}
      blocked={error !== null || !row || operation.reviewRequired}
      onClose={onClose}
      onReload={() => void load()}
      onSave={() => {
        if (row && window.confirm('保存此主题配置？使用该主题的用户端可能立即受影响。'))
          operation.run(
            () => saveTheme(api, row, values, draft),
            (saved) => {
              accept(row, saved)
              onSaved()
            },
          )
      }}
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        row && (
          <>
            <p className="mb-4 text-sm text-muted-foreground">
              版本 {row.version} · {Object.keys(row.schema).length} 个定义字段 ·{' '}
              {Object.keys(values).filter((k) => !Object.hasOwn(row.schema, k)).length}{' '}
              个未展示高级字段保留。HTML、脚本和图片地址仅作为配置文本编辑，不在本后台预览或加载。
            </p>
            <Button
              type="button"
              variant="outline"
              className="mb-5"
              disabled={operation.busy || operation.reviewRequired}
              onClick={() => setSecrets(!secrets)}
            >
              {secrets ? '隐藏敏感字段' : '编辑敏感字段（含密钥）'}
            </Button>
            <fieldset disabled={operation.busy || operation.reviewRequired}>
              <DynamicFields
                schema={themeSchema(row, values)}
                draft={draft}
                onChange={(key, value) => setDraft((d) => ({ ...d, [key]: value }))}
                editSecrets={secrets}
              />
            </fieldset>
            {!Object.keys(row.schema).length && <p>此主题没有声明配置字段。</p>}
            <OperationFeedback operation={operation} />
          </>
        )
      )}
    </EditorDialog>
  )
}
function ThemeUpload({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { api } = useSession(),
    [file, setFile] = useState<File | null>(null),
    [pack, setPack] = useState<ThemePackage | null>(null),
    [checking, setChecking] = useState(false),
    [error, setError] = useState<unknown>(null),
    operation = useOperation()
  return (
    <EditorDialog
      title="上传新主题"
      description="主题包包含服务端模板，只上传可信来源。该入口不覆盖已有主题，也不会自动切换主题。"
      dirty={!!file}
      busy={checking || operation.busy}
      blocked={!pack || !file || operation.reviewRequired}
      onClose={onClose}
      saveLabel="上传并核对"
      onSave={() => {
        if (
          file &&
          pack &&
          window.confirm(`上传新主题 ${pack.name}（${pack.version}）？将安装服务端模板文件。`)
        )
          operation.run(
            () => uploadTheme(api, file, pack),
            () => {
              setFile(null)
              setPack(null)
              onSaved()
            },
          )
      }}
    >
      <label htmlFor="theme-package" className="mb-2 block text-sm font-medium">
        ZIP 主题包
      </label>
      <Input
        id="theme-package"
        type="file"
        accept=".zip,application/zip"
        disabled={operation.reviewRequired || operation.busy || checking}
        onChange={async (e) => {
          const f = e.target.files?.[0] ?? null
          setFile(f)
          setPack(null)
          setError(null)
          if (!f) return
          setChecking(true)
          try {
            setPack(await inspectThemePackage(f))
          } catch (e) {
            setError(e)
          } finally {
            setChecking(false)
          }
        }}
      />
      <p className="my-4 text-sm text-muted-foreground">
        文件名仅英文、数字、点、横线或下划线，最大10MiB。需包含同一根目录的 config.json 和
        dashboard.blade.php；禁止危险路径、加密、符号链接、重复目录名和多配置入口。已有主题升级需另行处理。
      </p>
      {checking && <Loading />}
      {error !== null && <ErrorBox error={error} />}{' '}
      {pack && (
        <dl className="detail-grid">
          <div>
            <dt>主题目录</dt>
            <dd>{pack.name}</dd>
          </div>
          <div>
            <dt>版本</dt>
            <dd>{pack.version}</dd>
          </div>
          <div>
            <dt>归档项</dt>
            <dd>{pack.entryCount}</dd>
          </div>
          <div>
            <dt>声明解压大小</dt>
            <dd>{(pack.expandedBytes / 1024).toFixed(1)} KiB</dd>
          </div>
        </dl>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function Themes() {
  const { api } = useSession(),
    cache = useQueryClient(),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<ThemeSummary | null>(null),
    [upload, setUpload] = useState(false),
    operation = useOperation(),
    q = useQuery({
      queryKey: ['themes'],
      queryFn: async ({ signal }) => themeSummaries(await themeList(api, signal)),
    }),
    refresh = () => void cache.invalidateQueries({ queryKey: ['themes'] }),
    blocked = operation.busy || operation.reviewRequired
  const rows =
    q.data?.rows.filter((r) =>
      (r.id + ' ' + r.description).toLowerCase().includes(search.toLowerCase()),
    ) ?? []
  function configure(row: ThemeSummary) {
    if (window.confirm('读取主题配置时，后端可能初始化并保存默认值。继续打开？')) setEditing(row)
  }
  return (
    <>
      <PageTitle
        title="后端内置主题"
        description="兼容旧版后端内置模板。前后端分离部署通常不适用，不管理独立用户端或本 React 管理端的外观。"
        actions={
          <>
            <Refresh
              busy={q.isFetching || operation.busy}
              onClick={async () => {
                const r = await q.refetch()
                if (!r.error) operation.reset()
              }}
            />
            <Button disabled={blocked} onClick={() => setUpload(true)}>
              上传新主题
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      {q.data && (
        <div className="mb-5 rounded-lg border p-4 text-sm">
          <p>
            后端配置的当前主题：<strong>{q.data.active || '未设置'}</strong>
          </p>
          {q.data.active && !q.data.rows.some((r) => r.id === q.data.active) && (
            <p className="mt-2 text-muted-foreground">
              当前主题未出现在可管理目录中；可能与 API
              部署或主题目录有关。该结果不能用于确认用户站点实际渲染，本页不会自动修复或切换。
            </p>
          )}
        </div>
      )}
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} placeholder="搜索主题目录或描述" />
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
                {['主题', '版本', '类型', '配置项', '操作'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <p className="font-medium">
                      {row.id}
                      {q.data?.active === row.id && (
                        <Badge variant="outline" className="ml-2">
                          当前配置
                        </Badge>
                      )}
                    </p>
                    <p className="max-w-80 text-xs break-words text-muted-foreground">
                      {row.description}
                    </p>
                  </TableCell>
                  <TableCell>{row.version}</TableCell>
                  <TableCell>{row.isSystem ? '系统' : '用户安装'}</TableCell>
                  <TableCell>{row.fieldCount}</TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={blocked}
                        aria-label={'配置主题 ' + row.id}
                        onClick={() => configure(row)}
                      >
                        配置
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={blocked || q.data?.active === row.id}
                        aria-label={'设置主题 ' + row.id}
                        onClick={() => {
                          if (
                            q.data &&
                            window.confirm(
                              `将用户端主题设置为 ${row.id}？可能复制或清理后端公开主题文件。API-only 部署下可能仅修改配置；需另行检查实际用户站点。`,
                            )
                          )
                            operation.run(async () => {
                              const fresh = await findTheme(api, row)
                              return switchTheme(api, fresh.row, q.data!.active)
                            }, refresh)
                        }}
                      >
                        设为当前
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={'删除主题 ' + row.id}
                        disabled={
                          blocked || row.isSystem || !row.canDelete || q.data?.active === row.id
                        }
                        onClick={() => {
                          if (
                            q.data &&
                            window.confirm(
                              `删除主题 ${row.id}？安装文件、公开资源和该主题配置会被移除，无法撤回。`,
                            )
                          )
                            operation.run(async () => {
                              const fresh = await findTheme(api, row)
                              assertThemeRemovable(fresh.row, fresh.list.active)
                              return removeTheme(api, fresh.row)
                            }, refresh)
                        }}
                      >
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      <p className="mt-4 text-sm text-muted-foreground">
        列表不加载主题截图或外部资源。切换回读只确认后端配置，不等同用户端资源发布或实际页面验收。
      </p>
      {editing && (
        <ThemeEditor
          key={editing.id}
          summary={editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}{' '}
      {upload && <ThemeUpload onClose={() => setUpload(false)} onSaved={refresh} />}
    </>
  )
}
