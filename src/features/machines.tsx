import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Server } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import {
  machines,
  saveMachine,
  machineCredentials,
  resetMachineToken,
  machineNodes,
  machineHistory,
  changeMachineNodes,
  removeMachine,
  machineToken,
  installationPanel,
} from '@/domain/machine'
import { canonical, upsertRecord } from '@/domain/records'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Field,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { IdChoices } from '@/components/id-choices'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { date, text, traffic } from '@/domain/format'
const cpuPercent = (v: unknown) =>
  v != null && Number.isFinite(Number(v)) ? Number(v).toFixed(2) + '%' : '—'
const fields: FieldSpec[] = [
  { key: 'name', label: '机器名称', required: true },
  {
    key: 'is_active',
    label: '允许机器认证',
    kind: 'boolean',
    hint: '禁用后机器的新认证请求将被拒绝，关联节点仍保留。',
  },
  { key: 'notes', label: '备注', kind: 'textarea' },
]
function MachineEditor({
  record,
  onClose,
  onSaved,
  onRefresh,
}: {
  record: RecordData
  onClose: () => void
  onSaved: (r: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, fields)),
    dirty = source.id == null || canonical(draft) !== canonical(fieldsToDraft(source, fields))
  const accept = (r: RecordData) => {
    setSource(r)
    setDraft(fieldsToDraft(r, fields))
    onSaved(r)
  }
  return (
    <EditorDialog
      title={source.id == null ? '新增服务器' : '编辑服务器 · ' + source.name}
      description={
        source.id == null
          ? '新机器默认禁用。创建后可在详情中读取令牌和安装命令。'
          : '更新名称、备注和机器认证开关。'
      }
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      saveLabel={source.id == null ? '创建并核对' : '保存并核对'}
      onSave={() =>
        operation.run(
          () => saveMachine(api, source, parseDraft(draft, fields)),
          (saved) => {
            accept(saved)
            toast.success('机器已保存，回读一致')
          },
        )
      }
      onReload={async () => {
        try {
          if (source.id == null) {
            await onRefresh()
            onClose()
            return
          }
          const r = (await machines(api)).find((m) => m.id === source.id)
          if (!r) throw Error('机器已不存在')
          accept(r)
          operation.reset()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : '读取失败')
        }
      }}
    >
      <div className="form-grid">
        {fields.map((f) => (
          <Field
            key={f.key}
            spec={f}
            value={draft[f.key]}
            onChange={(v) => {
              setDraft({ ...draft, [f.key]: v })
              operation.clearVerified()
            }}
          />
        ))}
      </div>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
function CpuChart({ rows }: { rows: RecordData[] }) {
  const points = rows.filter(
      (r) =>
        r.recorded_at != null &&
        Number.isFinite(Number(r.recorded_at)) &&
        r.cpu != null &&
        Number.isFinite(Number(r.cpu)),
    ),
    first = Number(points[0]?.recorded_at),
    last = Number(points.at(-1)?.recorded_at),
    span = last - first || 1
  return (
    <div className="rounded-lg border p-4">
      <p className="mb-3 text-sm font-medium">CPU 使用率 · 0–100%</p>
      {points.length ? (
        <>
          <svg
            viewBox="0 0 600 120"
            role="img"
            aria-label={'CPU 历史，' + points.length + ' 个真实采样点'}
            className="h-32 w-full"
          >
            <path d="M 0 110 H 600 M 0 10 H 600" fill="none" stroke="currentColor" opacity=".12" />
            {points.length === 1 ? (
              <circle
                cx="0"
                cy={110 - Math.min(100, Math.max(0, Number(points[0].cpu)))}
                r="3"
                fill="currentColor"
              />
            ) : (
              <polyline
                points={points
                  .map(
                    (p) =>
                      `${((Number(p.recorded_at) - first) / span) * 600},${110 - Math.min(100, Math.max(0, Number(p.cpu)))}`,
                  )
                  .join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            )}
          </svg>
          <div className="flex justify-between gap-3 text-xs text-muted-foreground">
            <span>{date(first)}</span>
            <span>{date(last)}</span>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">暂无负载采样；机器上报后显示。</p>
      )}
    </div>
  )
}
function MachineDetail({
  record,
  onClose,
  onChanged,
}: {
  record: RecordData
  onClose: () => void
  onChanged: (r: RecordData) => void
}) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [hours, setHours] = useState('1'),
    [secret, setSecret] = useState<{ token: string; command: string } | null>(null),
    [revealed, setRevealed] = useState(false),
    [loadingSecret, setLoadingSecret] = useState(false),
    [resetPending, setResetPending] = useState(false),
    [reloading, setReloading] = useState(false),
    [secretError, setSecretError] = useState<unknown>(null),
    [selection, setSelection] = useState<unknown[]>([]),
    [linking, setLinking] = useState(false),
    [deleteName, setDeleteName] = useState('')
  const nodes = useQuery({
      queryKey: ['machine-nodes', source.id],
      queryFn: () => machineNodes(api, source.id),
      staleTime: 0,
    }),
    history = useQuery({
      queryKey: ['machine-history', source.id, hours],
      queryFn: () => machineHistory(api, source.id, Number(hours)),
      staleTime: 0,
    }),
    all = useQuery({
      queryKey: ['nodes'],
      queryFn: () => api.list('server/manage/getNodes'),
      enabled: linking,
    })
  async function reload() {
    setReloading(true)
    setSecret(null)
    setRevealed(false)
    setSecretError(null)
    setSelection([])
    setDeleteName('')
    try {
      const rows = await machines(api),
        r = rows.find((m) => m.id === source.id)
      if (!r) {
        cache.setQueryData(['resource', 'machines'], rows)
        cache.setQueryData(['nodes'], await api.list('server/manage/getNodes'))
        onClose()
        toast.success('机器列表已确认该记录不存在，请核对节点列表')
        return
      }
      setSource(r)
      onChanged(r)
      const [n, h] = await Promise.all([nodes.refetch(), history.refetch()])
      if (n.error) throw n.error
      if (h.error) throw h.error
      if (resetPending) {
        await machineToken(api, source.id)
        setResetPending(false)
      }
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setReloading(false)
    }
  }
  async function readSecret() {
    setLoadingSecret(true)
    setSecretError(null)
    setSecret(null)
    setRevealed(false)
    try {
      setSecret(await machineCredentials(api, source.id))
    } catch (e) {
      setSecretError(e)
    } finally {
      setLoadingSecret(false)
    }
  }
  async function afterNodes(rows: RecordData[]) {
    cache.setQueryData(['nodes'], rows)
    setSelection([])
    await nodes.refetch()
    const r = (await machines(api)).find((m) => m.id === source.id)
    if (r) {
      setSource(r)
      onChanged(r)
    }
  }
  const selected = (all.data ?? []).filter((n) =>
      selection.some((id) => String(id) === String(n.id)),
    ),
    busy = operation.busy || loadingSecret || reloading,
    blocked = busy || operation.reviewRequired
  function attach() {
    if (!selected.length) return
    if (
      window.confirm(
        `将 ${selected.length} 个节点关联到「${source.name}」？\n${selected.map((n) => n.name).join('、')}\n已有机器关联会被替换，启用节点的进程归属可能改变。`,
      )
    )
      operation.run(() => changeMachineNodes(api, source, selected), afterNodes)
  }
  function detach(n: RecordData) {
    if (
      window.confirm(
        '解除节点「' + n.name + '」与此机器的关联？节点配置保留，原机器进程可能停止加载它。',
      )
    )
      operation.run(
        () => changeMachineNodes(api, source, [{ ...n, machine_id: source.id }], true),
        afterNodes,
      )
  }
  return (
    <EditorDialog
      title={'服务器详情 · ' + source.name}
      description={
        'ID ' +
        source.id +
        ' · 最近心跳 ' +
        date(source.last_seen_at) +
        ' · ' +
        (source.is_active ? '允许认证' : '已禁用认证')
      }
      dirty={!!deleteName}
      busy={busy}
      onClose={onClose}
      onReload={reload}
    >
      <Tabs defaultValue="nodes">
        <TabsList className="mb-5">
          <TabsTrigger value="nodes">关联节点</TabsTrigger>
          <TabsTrigger value="history">负载历史</TabsTrigger>
          <TabsTrigger value="credentials">令牌与安装</TabsTrigger>
          <TabsTrigger value="delete">删除机器</TabsTrigger>
        </TabsList>
        <TabsContent value="nodes">
          {nodes.isPending ? (
            <Loading />
          ) : nodes.error ? (
            <ErrorBox error={nodes.error} />
          ) : (
            <>
              {!(nodes.data ?? []).length ? (
                <p className="text-sm text-muted-foreground">暂无关联节点。</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {['节点', '协议 / 端口', '启用', '操作'].map((t) => (
                        <TableHead key={t}>{t}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {nodes.data!.map((n) => (
                      <TableRow key={String(n.id)}>
                        <TableCell>
                          {text(n.name)}
                          <span className="cell-meta">#{text(n.id)}</span>
                        </TableCell>
                        <TableCell>
                          {text(n.type)} · {text(n.port)}
                        </TableCell>
                        <TableCell>{n.enabled ? '启用' : '禁用'}</TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={blocked}
                            onClick={() => detach(n)}
                          >
                            解除关联
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
          <Button
            className="mt-5"
            type="button"
            variant="outline"
            disabled={blocked}
            onClick={() => {
              setLinking(!linking)
              setSelection([])
            }}
          >
            {linking ? '收起节点选择' : '关联节点'}
          </Button>
          {linking && (
            <div className="mt-5 space-y-4">
              {all.isPending ? (
                <Loading />
              ) : all.error ? (
                <ErrorBox error={all.error} />
              ) : (
                <IdChoices
                  label="选择要关联的节点"
                  value={selection}
                  rows={(all.data ?? [])
                    .filter((n) => Number(n.machine_id) !== Number(source.id))
                    .map((n) => ({
                      ...n,
                      name:
                        String(n.name) +
                        (n.machine_id != null ? ' · 当前机器 #' + n.machine_id : ' · 未关联机器'),
                    }))}
                  onChange={setSelection}
                />
              )}
              <Button type="button" disabled={blocked || !selected.length} onClick={attach}>
                关联所选并核对
              </Button>
            </div>
          )}
        </TabsContent>
        <TabsContent value="history">
          <NativeSelect
            label="负载时间范围"
            value={hours}
            onChange={setHours}
            options={[
              ['1', '最近 1 小时'],
              ['6', '最近 6 小时'],
              ['24', '最近 24 小时'],
            ]}
          />
          {history.isPending ? (
            <Loading />
          ) : history.error ? (
            <ErrorBox error={history.error} />
          ) : (
            <div className="mt-5 space-y-5">
              <CpuChart rows={history.data ?? []} />
              {!!history.data?.length && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {['采样时间', 'CPU', '内存已用 / 总量', '磁盘已用 / 总量', '入站 / 出站'].map(
                        (t) => (
                          <TableHead key={t}>{t}</TableHead>
                        ),
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.data
                      .slice(-60)
                      .reverse()
                      .map((r, i) => (
                        <TableRow key={String(r.recorded_at) + '-' + i}>
                          <TableCell>{date(r.recorded_at)}</TableCell>
                          <TableCell>{cpuPercent(r.cpu)}</TableCell>
                          <TableCell>
                            {traffic(r.mem_used)} / {traffic(r.mem_total)}
                          </TableCell>
                          <TableCell>
                            {traffic(r.disk_used)} / {traffic(r.disk_total)}
                          </TableCell>
                          <TableCell>
                            {r.net_in_speed == null ? '—' : traffic(r.net_in_speed) + '/s'} /{' '}
                            {r.net_out_speed == null ? '—' : traffic(r.net_out_speed) + '/s'}
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              )}
              <p className="text-xs text-muted-foreground">
                最多读取 1440 点；表格显示最新 60 点。数据来自机器上报，离线不等于没有历史。
              </p>
            </div>
          )}
        </TabsContent>
        <TabsContent value="credentials">
          <p className="mb-4 text-sm text-muted-foreground">
            令牌和安装命令仅保存在此窗口内存，关闭后清除。安装命令由后端生成；执行前确认其中的面板地址可由服务器访问。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={blocked} onClick={readSecret}>
              读取安装信息
            </Button>
            {secret && (
              <Button
                type="button"
                variant="ghost"
                disabled={blocked}
                onClick={() => {
                  setSecret(null)
                  setRevealed(false)
                }}
              >
                清除已读取信息
              </Button>
            )}
          </div>
          {secretError != null && <ErrorBox error={secretError} />}{' '}
          {secret && (
            <p className="mt-4 rounded-md border p-3 text-sm break-all">
              安装命令面板地址：{installationPanel(secret.command) ?? '未能识别，请在命令中确认'}
              。当前管理 API：{api.config.apiOrigin}
              。两者不同的情况下，请确认面板地址的机器接口转发可用。
            </p>
          )}
          {secret && (
            <div className="mt-5 space-y-4">
              <label className="text-sm" htmlFor="machine-secret">
                机器令牌
              </label>
              <Input
                id="machine-secret"
                type={revealed ? 'text' : 'password'}
                value={secret.token}
                readOnly
                autoComplete="off"
              />
              <Button type="button" variant="outline" onClick={() => setRevealed(!revealed)}>
                {revealed ? '隐藏敏感信息' : '显示敏感信息'}
              </Button>
              {revealed && (
                <div>
                  <label htmlFor="machine-command" className="text-sm">
                    后端安装命令
                  </label>
                  <textarea
                    id="machine-command"
                    className="text-area mt-2 font-mono"
                    rows={5}
                    value={secret.command}
                    readOnly
                  />
                  <p className="mt-2 text-xs text-muted-foreground">
                    包含完整令牌。此页面不会执行安装命令。
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="mt-6 border-t pt-5">
            <p className="mb-3 text-sm text-muted-foreground">
              重置令牌后，机器后续认证需使用新令牌；需更新该机器的进程配置。
            </p>
            <Button
              type="button"
              variant="destructive"
              disabled={blocked}
              onClick={() => {
                if (
                  window.confirm(
                    '确认重置「' + source.name + '」的机器令牌？请准备更新机器进程配置。',
                  )
                ) {
                  setSecret(null)
                  setRevealed(false)
                  setResetPending(true)
                  operation.run(
                    () => resetMachineToken(api, source),
                    () => {
                      setResetPending(false)
                      toast.success('令牌已更新并回读确认；请重新读取安装信息')
                    },
                  )
                }
              }}
            >
              重置机器令牌
            </Button>
          </div>
        </TabsContent>
        <TabsContent value="delete">
          <p className="mb-5 text-sm">
            删除机器会解除全部关联节点，节点配置仍保留。当前已读取 {(nodes.data ?? []).length}{' '}
            个节点；机器进程可能停止加载这些节点。
          </p>
          <Field
            spec={{ key: 'deleteName', label: '输入完整机器名称确认删除' }}
            value={deleteName}
            onChange={(v) => setDeleteName(String(v))}
          />
          <Button
            className="mt-5"
            type="button"
            variant="destructive"
            disabled={
              blocked ||
              !!nodes.error ||
              nodes.isFetching ||
              !nodes.data ||
              deleteName !== source.name
            }
            onClick={() => {
              if (
                window.confirm(
                  '删除「' + source.name + '」并解除 ' + nodes.data!.length + ' 个节点关联？',
                )
              )
                operation.run(
                  () =>
                    removeMachine(
                      api,
                      source,
                      nodes.data!.map((n) => n.id),
                    ),
                  (result) => {
                    setSecret(null)
                    cache.setQueryData(['resource', 'machines'], result.machines)
                    cache.setQueryData(['nodes'], result.nodes)
                    onClose()
                    toast.success('机器已删除，节点解除关联已回读')
                  },
                )
            }}
          >
            删除并核对关联
          </Button>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function Machines() {
  const { api } = useSession(),
    cache = useQueryClient(),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [editing, setEditing] = useState<RecordData | null>(null),
    [detail, setDetail] = useState<RecordData | null>(null),
    [opening, setOpening] = useState(false)
  useUnsaved(false, false)
  const q = useQuery({
      queryKey: ['resource', 'machines'],
      queryFn: ({ signal }) => api.list('server/machine/fetch', signal),
    }),
    rows = (q.data ?? []).filter((r) =>
      `${r.name} ${r.id} ${r.notes ?? ''}`.toLowerCase().includes(search.toLowerCase()),
    ),
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)))
  const accept = (saved: RecordData) =>
    cache.setQueryData<RecordData[]>(['resource', 'machines'], (old) => upsertRecord(old, saved))
  async function open(row: RecordData, edit = false) {
    setOpening(true)
    try {
      const all = await machines(api),
        fresh = all.find((m) => m.id === row.id)
      if (!fresh) throw Error('机器已不存在')
      cache.setQueryData(['resource', 'machines'], all)
      if (edit) setEditing(fresh)
      else setDetail(fresh)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setOpening(false)
    }
  }
  return (
    <>
      <PageTitle
        title="服务器"
        description="管理机器认证、安装信息、关联节点与负载历史。"
        actions={
          <>
            <Refresh busy={q.isFetching || opening} onClick={() => q.refetch()} />
            <Button
              disabled={opening}
              onClick={() => setEditing({ name: '', notes: null, is_active: false })}
            >
              <Plus size={16} />
              新增服务器
            </Button>
          </>
        }
      />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder="搜索机器名称、备注或 ID"
          />
          <p className="ml-auto text-xs text-muted-foreground">全部结果内筛选</p>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['机器', '认证状态', '关联节点', '最近心跳', '负载摘要', '操作'].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell>
                    <strong className="font-medium">{text(r.name)}</strong>
                    <span className="cell-meta">
                      #{text(r.id)} · {text(r.notes)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.is_active ? '允许认证' : '已禁用'}</Badge>
                  </TableCell>
                  <TableCell>{text(r.servers_count)}</TableCell>
                  <TableCell>{date(r.last_seen_at)}</TableCell>
                  <TableCell>
                    {isRecord(r.load_status) && r.load_status.cpu != null
                      ? 'CPU ' + cpuPercent(r.load_status.cpu)
                      : '尚无上报'}
                    {isRecord(r.load_status) && (
                      <span className="cell-meta">上报于 {date(r.load_status.updated_at)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={opening}
                        aria-label={'编辑机器 ' + r.name}
                        onClick={() => open(r, true)}
                      >
                        <Pencil size={14} />
                        编辑
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={opening}
                        aria-label={'查看机器 ' + r.name}
                        onClick={() => open(r)}
                      >
                        <Server size={14} />
                        详情
                      </Button>
                    </div>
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
        <MachineEditor
          record={editing}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            accept(r)
          }}
          onRefresh={async () => {
            const r = await q.refetch()
            if (r.error) throw r.error
          }}
        />
      )}
      {detail && (
        <MachineDetail
          record={detail}
          onClose={() => setDetail(null)}
          onChanged={(r) => {
            accept(r)
          }}
        />
      )}
    </>
  )
}
