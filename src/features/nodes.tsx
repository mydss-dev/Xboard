import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Server, Wifi, Users, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  newNode,
  copyNode,
  updateNodes,
  deleteNodes,
  resetNodeTraffic,
  sortNodes,
} from '@/domain/node-operations'
import { upsertRecord } from '@/domain/records'
import { text, traffic } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { NodeEditor } from '@/features/node-editor'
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
} from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ActionSelect } from '@/components/action-select'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
export function Nodes() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation()
  useUnsaved(false, operation.busy)
  const [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [status, setStatus] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20)
  const [editing, setEditing] = useState<RecordData | null>(null),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [opening, setOpening] = useState(false),
    [batchMachine, setBatchMachine] = useState(false),
    [machineId, setMachineId] = useState<number | null>(null)
  const q = useQuery({
    queryKey: ['nodes'],
    queryFn: ({ signal }) => api.list('server/manage/getNodes', signal),
  })
  const machines = useQuery({
    queryKey: ['resource', 'machines'],
    queryFn: ({ signal }) => api.list('server/machine/fetch', signal),
    enabled: batchMachine,
  })
  const nodes = q.data ?? [],
    filtered = nodes.filter(
      (n) =>
        (type === 'all' || n.type === type) &&
        (status === 'all' || String(Number(n.available_status)) === status) &&
        (!search || `${n.name} ${n.host} ${n.id}`.toLowerCase().includes(search.toLowerCase())),
    )
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / size))),
    visible = filtered.slice((current - 1) * size, current * size),
    chosen = nodes.filter((n) => selected.has(String(n.id))),
    busy = operation.busy || opening,
    blocked = busy || operation.reviewRequired
  function accept(rows: RecordData[]) {
    cache.setQueryData(['nodes'], rows)
    setSelected(new Set())
    setBatchMachine(false)
  }
  async function refresh() {
    const result = await q.refetch()
    if (!result.error) {
      operation.reset()
      setSelected(new Set())
    }
  }
  async function open(row: RecordData, copy = false) {
    setOpening(true)
    try {
      const rows = await api.list('server/manage/getNodes'),
        fresh = rows.find((n) => n.id === row.id)
      if (!fresh) throw Error('节点已不存在')
      cache.setQueryData(['nodes'], rows)
      setEditing(copy ? copyNode(fresh) : fresh)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取节点失败')
    } finally {
      setOpening(false)
    }
  }
  function update(rows: RecordData[], changes: RecordData, label: string) {
    if (
      window.confirm(`确定${label} ${rows.length} 个节点？\n${rows.map((n) => n.name).join('、')}`)
    )
      operation.run(() => updateNodes(api, rows, changes), accept)
  }
  function remove(rows: RecordData[]) {
    if (
      window.confirm(
        `确定删除 ${rows.length} 个节点？此操作不可撤回。\n${rows.map((n) => n.name).join('、')}`,
      )
    )
      operation.run(() => deleteNodes(api, rows), accept)
  }
  function reset(rows: RecordData[]) {
    if (window.confirm(`确定清空 ${rows.length} 个节点的已用流量计数？计数无法恢复。`))
      operation.run(
        () =>
          resetNodeTraffic(
            api,
            rows.map((n) => n.id),
          ),
        accept,
      )
  }
  function move(row: RecordData, delta: number) {
    const ids = nodes.map((n) => n.id),
      index = ids.indexOf(row.id)
    if (index + delta < 0 || index + delta >= ids.length) return
    ;[ids[index], ids[index + delta]] = [ids[index + delta], ids[index]]
    operation.run(() => sortNodes(api, nodes, ids), accept)
  }
  function clearSelection() {
    setSelected(new Set())
    setPage(1)
  }
  return (
    <>
      <PageTitle
        title="节点管理"
        description="管理连接状态、协议配置、节点顺序与访问权限。"
        actions={
          <>
            <Refresh busy={q.isFetching || busy} onClick={refresh} />
            <Button disabled={blocked} onClick={() => setEditing(newNode())}>
              <Plus size={16} />
              新增节点
            </Button>
          </>
        }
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
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(value) => {
              setSearch(value)
              clearSelection()
            }}
            placeholder="搜索节点、地址或 ID"
          />
          <NativeSelect
            label="协议"
            value={type}
            onChange={(value) => {
              setType(value)
              clearSelection()
            }}
            options={[
              ['all', '全部协议'],
              ...[...new Set(nodes.map((n) => String(n.type)))].map(
                (t) => [t, t.toUpperCase()] as [string, string],
              ),
            ]}
          />
          <NativeSelect
            label="状态"
            value={status}
            onChange={(value) => {
              setStatus(value)
              clearSelection()
            }}
            options={[
              ['all', '全部状态'],
              ['2', '正常'],
              ['1', '在线未推送'],
              ['0', '离线'],
            ]}
          />
          <span className="ml-auto text-xs text-muted-foreground">
            全部结果内筛选；排序需清除筛选条件。
          </span>
        </div>
        {chosen.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-3 text-sm">
            <span>已选择 {chosen.length} 个节点</span>
            <ActionSelect
              label="批量节点操作"
              disabled={blocked}
              actions={[
                { label: '显示所选节点', run: () => update(chosen, { show: true }, '显示') },
                { label: '隐藏所选节点', run: () => update(chosen, { show: false }, '隐藏') },
                { label: '启用所选节点', run: () => update(chosen, { enabled: true }, '启用') },
                { label: '禁用所选节点', run: () => update(chosen, { enabled: false }, '禁用') },
                {
                  label: '关联机器',
                  run: () => {
                    setMachineId(null)
                    setBatchMachine(true)
                  },
                },
                { label: '清空已用流量', run: () => reset(chosen) },
                { label: '删除所选节点', run: () => remove(chosen) },
              ]}
            />
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              清除选择
            </Button>
          </div>
        )}
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={refresh} />
        ) : !filtered.length ? (
          <Empty filtered={!!search || type !== 'all' || status !== 'all'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <input
                    type="checkbox"
                    aria-label="选择当前页节点"
                    checked={visible.length > 0 && visible.every((n) => selected.has(String(n.id)))}
                    onChange={(event) => {
                      const next = new Set(selected)
                      for (const n of visible) {
                        if (event.target.checked) next.add(String(n.id))
                        else next.delete(String(n.id))
                      }
                      setSelected(next)
                    }}
                  />
                </TableHead>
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
              {visible.map((n) => (
                <TableRow key={text(n.id)}>
                  <TableCell>
                    <input
                      type="checkbox"
                      aria-label={`选择节点 ${n.name}`}
                      checked={selected.has(String(n.id))}
                      onChange={(event) => {
                        const next = new Set(selected)
                        if (event.target.checked) next.add(String(n.id))
                        else next.delete(String(n.id))
                        setSelected(next)
                      }}
                    />
                  </TableCell>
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
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={blocked}
                        aria-label={`编辑节点 ${n.name}`}
                        onClick={() => open(n)}
                      >
                        <Pencil size={14} />
                        编辑
                      </Button>
                      <ActionSelect
                        label={`节点 ${n.name} 更多操作`}
                        disabled={blocked}
                        actions={[
                          { label: '复制为禁用节点', run: () => open(n, true) },
                          {
                            label: n.show ? '隐藏' : '显示',
                            run: () => update([n], { show: !n.show }, n.show ? '隐藏' : '显示'),
                          },
                          {
                            label: n.enabled ? '禁用' : '启用',
                            run: () =>
                              update([n], { enabled: !n.enabled }, n.enabled ? '禁用' : '启用'),
                          },
                          {
                            label: '上移',
                            disabled:
                              !!search ||
                              type !== 'all' ||
                              status !== 'all' ||
                              nodes[0]?.id === n.id,
                            run: () => move(n, -1),
                          },
                          {
                            label: '下移',
                            disabled:
                              !!search ||
                              type !== 'all' ||
                              status !== 'all' ||
                              nodes.at(-1)?.id === n.id,
                            run: () => move(n, 1),
                          },
                          { label: '清空流量', run: () => reset([n]) },
                          { label: '删除节点', run: () => remove([n]) },
                        ]}
                      />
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
            total={filtered.length}
            onPage={setPage}
            onSize={(value) => {
              setSize(value)
              setPage(1)
            }}
          />
        )}
      </section>
      {editing && (
        <NodeEditor
          key={String(editing.id ?? 'new')}
          node={editing}
          nodes={nodes}
          onReloadList={async () => {
            const result = await q.refetch()
            if (result.error) throw result.error
          }}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            cache.setQueryData<RecordData[]>(['nodes'], (old) => upsertRecord(old, saved))
            q.refetch()
          }}
        />
      )}
      {batchMachine && (
        <EditorDialog
          title="批量关联机器"
          description={
            '将修改所选 ' + chosen.length + ' 个节点。关联机器后，启用的节点可能由该机器进程加载。'
          }
          dirty
          busy={operation.busy}
          blocked={operation.reviewRequired}
          onClose={() => setBatchMachine(false)}
          onSave={() =>
            operation.run(() => updateNodes(api, chosen, { machine_id: machineId }), accept)
          }
        >
          <Field
            spec={{
              key: 'machine_id',
              label: '目标机器',
              options: [
                ['', '不关联机器'],
                ...(machines.data ?? []).map(
                  (m) => [String(m.id), String(m.name)] as [string, string],
                ),
              ],
            }}
            value={machineId}
            onChange={(value) => setMachineId(value === '' ? null : Number(value))}
          />
          {machines.error && <ErrorBox error={machines.error} />}
          <OperationFeedback operation={operation} />
        </EditorDialog>
      )}
    </>
  )
}
