import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Server, Wifi, Users, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { ApiError, type RecordData } from '@/api/client'
import { canonical, nodeKeys, pick, saveNode, ReadbackError } from '@/domain/node'
import { date, text, traffic } from '@/domain/format'
import {
  PageTitle,
  ErrorBox,
  Loading,
  Empty,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
const basics: FieldSpec[] = [
  { key: 'name', label: '节点名称', required: true },
  { key: 'host', label: '连接地址', required: true },
  {
    key: 'port',
    label: '连接端口',
    required: true,
    hint: '支持后端允许的端口或范围，按原格式保留。',
  },
  { key: 'server_port', label: '服务端口', required: true },
  { key: 'rate', label: '流量倍率', kind: 'number', min: 0, required: true },
  { key: 'show', label: '对用户显示', kind: 'boolean' },
  { key: 'enabled', label: '节点启用', kind: 'boolean' },
]
const protocol: FieldSpec[] = [
  {
    key: 'protocol_settings',
    label: '完整协议配置',
    kind: 'json',
    hint: '保留 TLS、Reality、传输、多路复用和 ECH 的完整嵌套配置。',
  },
]
const routing: FieldSpec[] = [
  {
    key: 'route_ids',
    label: '引用路由 ID',
    kind: 'json',
    hint: '沿用现有 route_ids；不生成出口配置。',
  },
  { key: 'group_ids', label: '权限组 ID', kind: 'json' },
  { key: 'custom_outbounds', label: '自定义出站', kind: 'json' },
  { key: 'custom_routes', label: '自定义规则', kind: 'json' },
]
const advanced: FieldSpec[] = [
  { key: 'tags', label: '标签', kind: 'json' },
  { key: 'parent_id', label: '父节点 ID', kind: 'number' },
  { key: 'machine_id', label: '机器 ID', kind: 'number' },
  { key: 'transfer_enable', label: '流量上限（字节）', kind: 'number', min: 0 },
  { key: 'rate_time_enable', label: '分时倍率', kind: 'boolean' },
  { key: 'rate_time_ranges', label: '分时倍率区间', kind: 'json' },
  { key: 'cert_config', label: '证书配置', kind: 'json' },
]
const all = [...basics, ...protocol, ...routing, ...advanced]
function NodeEditor({
  node,
  onClose,
  onSaved,
}: {
  node: RecordData
  onClose: () => void
  onSaved: (r: RecordData) => void
}) {
  const { api } = useSession()
  const [draft, setDraft] = useState(() => fieldsToDraft(node, all))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [verified, setVerified] = useState(false)
  const [source, setSource] = useState(node)
  const blocked = error instanceof ReadbackError || (error instanceof ApiError && error.uncertain)
  const dirty = canonical(draft) !== canonical(fieldsToDraft(source, all))
  useEffect(() => {
    if (!dirty) return
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [dirty])
  function close() {
    if (busy) return
    if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return
    onClose()
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setVerified(false)
    try {
      const parsed = parseDraft(draft, all)
      const changes = Object.fromEntries(
        Object.entries(parsed).filter(
          ([key]) =>
            Object.hasOwn(source, key) ||
            canonical(draft[key]) !== canonical(fieldsToDraft(source, all)[key]),
        ),
      )
      const saved = await saveNode(api, source, changes)
      setSource(saved)
      setDraft(fieldsToDraft(saved, all))
      setVerified(true)
      toast.success('节点已保存，回读一致')
      onSaved(saved)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  async function reload() {
    if (busy || (dirty && !window.confirm('重新加载将丢弃未保存的修改，继续？'))) return
    setBusy(true)
    try {
      const fresh = (await api.list('server/manage/getNodes')).find((n) => n.id === source.id)
      if (!fresh) throw new Error('节点已不存在')
      setSource(fresh)
      setDraft(fieldsToDraft(fresh, all))
      setError(null)
      setVerified(false)
      onSaved(fresh)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  function fields(specs: FieldSpec[]) {
    return (
      <div className="form-grid">
        {specs.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(v) => {
              setDraft({ ...draft, [spec.key]: v })
              setVerified(false)
            }}
          />
        ))}
      </div>
    )
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="editor-dialog" onInteractOutside={(e) => e.preventDefault()}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>编辑节点 · {text(source.name)}</DialogTitle>
            <DialogDescription>
              ID {text(source.id)} · {text(source.type).toUpperCase()} · 保存后自动重新查询核对。
            </DialogDescription>
          </DialogHeader>
          <div className="editor-scroll">
            <Tabs defaultValue="basic">
              <TabsList className="mb-5">
                <TabsTrigger value="basic">基本信息</TabsTrigger>
                <TabsTrigger value="protocol">协议</TabsTrigger>
                <TabsTrigger value="routing">路由与权限</TabsTrigger>
                <TabsTrigger value="advanced">高级</TabsTrigger>
              </TabsList>
              <TabsContent value="basic">
                {fields(basics)}
                <div className="mt-6 border-t pt-4">
                  <p className="text-sm text-muted-foreground">
                    最后心跳：{date(source.last_check_at)} · 在线用户：{text(source.online)}
                  </p>
                </div>
              </TabsContent>
              <TabsContent value="protocol">{fields(protocol)}</TabsContent>
              <TabsContent value="routing">{fields(routing)}</TabsContent>
              <TabsContent value="advanced">
                {fields(advanced)}
                <details className="mt-4 text-sm">
                  <summary>其他保留字段</summary>
                  <p className="mt-2 break-all text-muted-foreground">
                    {Object.keys(pick(source, nodeKeys))
                      .filter((k) => !all.some((s) => s.key === k))
                      .join('、')}
                  </p>
                </details>
              </TabsContent>
            </Tabs>
            {error != null && (
              <div className="mt-5">
                <ErrorBox error={error} retry={reload} />
              </div>
            )}
            {verified && (
              <p role="status" className="mt-4 rounded-md border p-3 text-sm">
                已保存，并已重新查询确认配置一致。
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              关闭
            </Button>
            <Button type="submit" disabled={busy || !dirty || blocked}>
              {busy ? '保存并核对中…' : '保存并核对'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
export function Nodes() {
  const { api } = useSession()
  const cache = useQueryClient()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [editing, setEditing] = useState<RecordData | null>(null)
  const q = useQuery({
    queryKey: ['nodes'],
    queryFn: ({ signal }) => api.list('server/manage/getNodes', signal),
  })
  const nodes = q.data ?? []
  const filtered = nodes.filter(
    (n) =>
      (type === 'all' || n.type === type) &&
      (status === 'all' || String(Number(n.available_status)) === status) &&
      (!search || `${n.name} ${n.host} ${n.id}`.toLowerCase().includes(search.toLowerCase())),
  )
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / size)))
  return (
    <>
      <PageTitle
        title="节点管理"
        description="查看连接状态，管理节点参数与访问权限。"
        actions={<Refresh busy={q.isFetching} onClick={() => q.refetch()} />}
      />
      <div className="node-summary">
        {[
          [Server, '全部节点', nodes.length],
          [Wifi, '运行正常', nodes.filter((n) => Number(n.available_status) === 2).length],
          [Users, '在线用户', nodes.reduce((a, n) => a + Number(n.online ?? 0), 0)],
          [Settings2, '协议类型', new Set(nodes.map((n) => n.type)).size],
        ].map(([Icon, label, value]) => {
          const SummaryIcon = Icon as typeof Server
          return (
            <div key={String(label)}>
              <SummaryIcon size={17} />
              <span>{String(label)}</span>
              <strong>{String(value)}</strong>
            </div>
          )
        })}
      </div>
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder="搜索节点、地址或 ID"
          />
          <NativeSelect
            label="协议"
            value={type}
            onChange={(v) => {
              setType(v)
              setPage(1)
            }}
            options={[
              ['all', '全部协议'],
              ...[...new Set(nodes.map((n) => String(n.type)))]
                .sort()
                .map((t) => [t, t.toUpperCase()] as [string, string]),
            ]}
          />
          <NativeSelect
            label="状态"
            value={status}
            onChange={(v) => {
              setStatus(v)
              setPage(1)
            }}
            options={[
              ['all', '全部状态'],
              ['2', '正常'],
              ['1', '在线未推送'],
              ['0', '离线'],
            ]}
          />
          <span className="ml-auto text-xs text-muted-foreground">
            筛选与分页在全部节点结果中进行
          </span>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !filtered.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  '节点',
                  '协议',
                  '连接地址',
                  '状态',
                  '在线用户',
                  '倍率 / 已用流量',
                  '显示',
                  '操作',
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.slice((current - 1) * size, current * size).map((n) => (
                <TableRow key={text(n.id)}>
                  <TableCell>
                    <strong className="font-medium">{text(n.name)}</strong>
                    <span className="cell-meta">ID {text(n.id)}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{text(n.type).toUpperCase()}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-xs">{text(n.host)}</span>
                    <span className="cell-meta">端口 {text(n.port)}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {['离线', '在线未推送', '正常'][Number(n.available_status)] ?? '未知'}
                    </Badge>
                    {!n.enabled && <span className="cell-meta">已禁用</span>}
                  </TableCell>
                  <TableCell>{text(n.online)}</TableCell>
                  <TableCell>
                    {text(n.rate)}×
                    <span className="cell-meta">{traffic(Number(n.u) + Number(n.d))}</span>
                  </TableCell>
                  <TableCell>{n.show ? '显示' : '隐藏'}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing(n)}
                      aria-label={`编辑节点 ${n.name}`}
                    >
                      <Pencil size={14} />
                      编辑
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.error && (
          <Pager
            page={current}
            size={size}
            total={filtered.length}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {editing && (
        <NodeEditor
          key={text(editing.id)}
          node={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            cache.setQueryData<RecordData[]>(['nodes'], (old) =>
              old?.map((r) => (r.id === saved.id ? saved : r)),
            )
            q.refetch()
          }}
        />
      )}
    </>
  )
}
