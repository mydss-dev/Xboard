import { useEffect, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  extensionCatalog,
  loadExtension,
  extensionPage,
  extensionRecord,
  extensionDraft,
  saveExtension,
  deleteExtension,
  type ExtensionContext,
  type ExtensionQuery,
  type ExtensionColumn,
} from '@/domain/plugin-extensions'
import { canonical } from '@/domain/records'
import { date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import {
  PageTitle,
  Refresh,
  Loading,
  ErrorBox,
  Empty,
  Pager,
  SearchBox,
  NativeSelect,
} from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { DynamicFields } from '@/components/dynamic-fields'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
const href = (code: string, path: string) => '/plugin-extensions/' + code + '/' + path
export function PluginExtensions() {
  const { api } = useSession(),
    q = useQuery({ queryKey: ['plugin-extension-catalog'], queryFn: () => extensionCatalog(api) })
  return (
    <>
      <PageTitle
        title="插件扩展"
        description="仅展示插件实际声明的菜单与标准CRUD页面；启用状态和后端权限仍须逐次检查。"
        actions={<Refresh busy={q.isFetching} onClick={() => void q.refetch()} />}
      />
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : !q.data.length ? (
        <div className="rounded-lg border p-10 text-center">
          <p className="font-medium">当前插件未声明扩展页面</p>
          <p className="mt-2 text-sm text-muted-foreground">
            可继续在插件管理中配置插件；不会创建演示菜单或虚构业务数据。
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.map((e) => (
            <section className="rounded-lg border p-5" key={e.code + '/' + e.path}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="font-semibold">{e.title}</h2>
                <Badge variant="outline">
                  {!e.installed || !e.enabled
                    ? '未启用'
                    : e.kind === 'crud'
                      ? '标准CRUD'
                      : e.kind === 'menu'
                        ? '菜单说明'
                        : '暂不兼容'}
                </Badge>
              </div>
              <p className="mb-2 text-xs text-muted-foreground">
                {e.pluginName} · {e.code} · {e.path}
              </p>
              <p className="mb-4 text-sm text-muted-foreground">{e.reason ?? e.description}</p>
              {e.enabled && e.installed ? (
                <Button asChild variant="outline">
                  <Link to={href(e.code, e.path)}>打开扩展</Link>
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">
                  启用并安装后才可访问；这里不改变插件状态。
                </p>
              )}
            </section>
          ))}
        </div>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        自定义菜单未附标准表单定义时只显示说明，不运行插件脚本或内嵌外站。声明不符合支持范围的页面停止API访问。
      </p>
    </>
  )
}
function cellValue(c: ExtensionColumn, value: unknown) {
  if (c.sensitive) return '[已隐藏]'
  if (value == null) return '—'
  if (c.type === 'boolean')
    return value === true || value === 1 || value === '1'
      ? '是'
      : value === false || value === 0 || value === '0'
        ? '否'
        : '未知'
  if (c.type === 'datetime') {
    let v: unknown = value
    if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v)
    if (typeof v === 'number' && v >= 1e12) v = v / 1000
    return date(v)
  }
  if (c.type === 'tag')
    return c.options.find((o) => o.value === String(value))?.label ?? text(value)
  return text(value)
}
function ExtensionEditor({
  context,
  id,
  onClose,
  onSaved,
}: {
  context: ExtensionContext
  id: string | number | null
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [source, setSource] = useState<RecordData | null>(null),
    [draft, setDraft] = useState<RecordData>({}),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(true),
    [secrets, setSecrets] = useState(false),
    operation = useOperation()
  async function load(signal?: AbortSignal) {
    setLoading(true)
    setError(null)
    try {
      await loadExtension(api, context.entry.code, context.entry.path, context)
      const row = id === null ? null : await extensionRecord(api, context, id)
      if (!signal?.aborted) {
        setSource(row)
        setDraft(extensionDraft(context.schema, row ?? undefined))
        setLoaded(true)
        setSecrets(false)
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
  }, [api, id])
  const dirty =
    loaded &&
    (id === null ||
      canonical(draft) !== canonical(extensionDraft(context.schema, source ?? undefined)))
  return (
    <EditorDialog
      title={id === null ? '新增插件记录' : '编辑插件记录 #' + id}
      description="保存到插件提供的后端API。仅编辑已声明字段，关闭后卸载完整记录；高级字段通过回读检查保留。"
      dirty={dirty}
      busy={loading || operation.busy}
      blocked={!loaded || error !== null || operation.reviewRequired}
      onClose={onClose}
      onReload={() => void load()}
      onSave={() => {
        if (window.confirm('保存此插件记录并回读核对？插件可能包含额外业务逻辑。'))
          operation.run(
            () => saveExtension(api, context, source, draft),
            () => {
              onSaved()
              onClose()
            },
          )
      }}
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        loaded && (
          <>
            <Button
              type="button"
              className="mb-5"
              variant="outline"
              disabled={operation.busy || operation.reviewRequired}
              onClick={() => setSecrets(!secrets)}
            >
              {secrets ? '隐藏敏感字段' : '编辑敏感字段（含密钥）'}
            </Button>
            <fieldset disabled={operation.busy || operation.reviewRequired}>
              <DynamicFields
                schema={context.schema.form}
                draft={draft}
                onChange={(k, v) => {
                  operation.clearVerified()
                  setDraft((d) => ({ ...d, [k]: v }))
                }}
                editSecrets={secrets}
              />
            </fieldset>
            <p className="mt-4 text-sm text-muted-foreground">
              查询结果不足以完整核对、超过1000条或插件定义变化时，会停止写入。窗口内的敏感字段不进入列表缓存。
            </p>
            <OperationFeedback operation={operation} />
          </>
        )
      )}
    </EditorDialog>
  )
}
function CrudPage({ context }: { context: ExtensionContext }) {
  const { api } = useSession(),
    cache = useQueryClient(),
    [query, setQuery] = useState<ExtensionQuery>({
      page: 1,
      size: 20,
      search: '',
      sort: '',
      order: 'asc',
    }),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<{ id: string | number | null } | null>(null),
    operation = useOperation(),
    q = useQuery({
      queryKey: [
        'plugin-extension-records',
        context.entry.code,
        context.entry.path,
        context.entry.version,
        query,
      ],
      queryFn: ({ signal }) => extensionPage(api, context, query, signal),
    }),
    schema = context.schema,
    blocked = operation.busy || operation.reviewRequired
  useEffect(() => {
    if (q.data && query.page > q.data.lastPage) setQuery((v) => ({ ...v, page: q.data!.lastPage }))
  }, [q.data, query.page])
  const refresh = () =>
    void cache.invalidateQueries({
      queryKey: ['plugin-extension-records', context.entry.code, context.entry.path],
    })
  return (
    <>
      <PageTitle
        title={schema.title}
        description={schema.description || context.entry.pluginName + ' · 标准扩展记录'}
        actions={
          <>
            <Refresh
              busy={q.isFetching || operation.busy}
              onClick={async () => {
                const r = await q.refetch()
                if (!r.error) operation.reset()
              }}
            />
            {schema.actions.create && (
              <Button disabled={blocked || !!q.error} onClick={() => setEditing({ id: null })}>
                新增记录
              </Button>
            )}
          </>
        }
      />
      <p className="mb-4 text-sm text-muted-foreground">
        {context.entry.pluginName} · v{context.entry.version} ·
        查询/保存/删除权限以后端为准。敏感列只展示遮蔽值。
      </p>
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            setQuery({ ...query, search, page: 1 })
          }}
        >
          {schema.columns.some((c) => c.searchable) && (
            <>
              <SearchBox value={search} onChange={setSearch} placeholder="搜索插件声明字段" />
              <Button type="submit" disabled={q.isFetching || blocked}>
                查询
              </Button>
            </>
          )}
          <NativeSelect
            label="扩展排序字段"
            value={query.sort}
            onChange={(v) => setQuery({ ...query, sort: v, page: 1 })}
            options={[
              ['', '默认顺序'],
              ...schema.columns
                .filter((c) => c.sortable)
                .map((c) => [c.key, c.title] as [string, string]),
            ]}
          />
          <NativeSelect
            label="扩展排序方向"
            value={query.order}
            onChange={(v) => setQuery({ ...query, order: v as 'asc' | 'desc', page: 1 })}
            options={[
              ['asc', '升序'],
              ['desc', '降序'],
            ]}
          />
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.rows.length ? (
          <Empty filtered={!!query.search} />
        ) : (
          <Table className="min-w-[720px]">
            <TableHeader>
              <TableRow>
                {schema.columns.map((c) => (
                  <TableHead key={c.key}>{c.title}</TableHead>
                ))}
                {(schema.actions.edit || schema.actions.delete) && <TableHead>操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r) => (
                <TableRow key={r.id}>
                  {schema.columns.map((c) => (
                    <TableCell className="max-w-72 break-words whitespace-normal" key={c.key}>
                      {cellValue(c, r.values[c.key])}
                    </TableCell>
                  ))}
                  {(schema.actions.edit || schema.actions.delete) && (
                    <TableCell>
                      <div className="flex gap-2">
                        {schema.actions.edit && (
                          <Button
                            aria-label={'编辑扩展记录 ' + r.id}
                            size="sm"
                            variant="outline"
                            disabled={blocked}
                            onClick={() => setEditing({ id: r.id })}
                          >
                            编辑
                          </Button>
                        )}
                        {schema.actions.delete && (
                          <Button
                            aria-label={'删除扩展记录 ' + r.id}
                            size="sm"
                            variant="outline"
                            disabled={blocked}
                            onClick={() => {
                              if (
                                window.confirm(
                                  '删除插件记录 #' +
                                    r.id +
                                    '？插件可能执行关联逻辑，此操作不可撤回。',
                                )
                              )
                                operation.run(async () => {
                                  const source = await extensionRecord(api, context, r.id)
                                  return deleteExtension(api, context, source)
                                }, refresh)
                            }}
                          >
                            删除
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
        {q.data && !q.error && (
          <Pager
            page={query.page}
            size={query.size}
            total={q.data.total}
            onPage={(page) => setQuery({ ...query, page })}
            onSize={(size) => setQuery({ ...query, size, page: 1 })}
          />
        )}
      </section>
      {editing && (
        <ExtensionEditor
          context={context}
          id={editing.id}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </>
  )
}
export function PluginExtensionPage() {
  const params = useParams({ strict: false }) as { pluginCode?: string; _splat?: string },
    code = params.pluginCode ?? '',
    path = params._splat ?? '',
    { api } = useSession(),
    [context, setContext] = useState<ExtensionContext | null>(null),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    catalog = useQuery({
      queryKey: ['plugin-extension-catalog'],
      queryFn: () => extensionCatalog(api),
    }),
    entry = catalog.data?.find((e) => e.code === code && e.path === path)
  useEffect(() => {
    let active = true
    setContext(null)
    setError(null)
    setLoading(true)
    if (entry?.kind === 'menu') {
      setLoading(false)
      return
    }
    loadExtension(api, code, path)
      .then((c) => {
        if (active) setContext(c)
      })
      .catch((e) => {
        if (active) setError(e)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [api, code, path, revision, entry?.kind])
  return (
    <>
      <div className="mb-4 flex gap-3">
        <Link to="/plugin-extensions" className="text-sm underline">
          返回扩展目录
        </Link>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void catalog.refetch()
            setRevision((v) => v + 1)
          }}
        >
          重新读取插件定义
        </Button>
      </div>
      {loading ? (
        <Loading />
      ) : entry?.kind === 'menu' ? (
        <>
          <PageTitle title={entry.title} description={entry.description || '插件菜单说明'} />
          <div className="rounded-lg border p-6">
            <p>
              {entry.installed && entry.enabled
                ? '该菜单未声明标准CRUD；需要单独实现专用页面。'
                : '插件未安装或启用。'}
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              不会执行自定义脚本、打开外站或发送未声明的请求。
            </p>
          </div>
        </>
      ) : error ? (
        <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} />
      ) : context ? (
        <CrudPage key={code + '/' + path + '/' + revision} context={context} />
      ) : null}
    </>
  )
}
