import { nodeCopy } from '@/domain/business-copy'
import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Server, Wifi, Users, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  newNode,
  duplicateNode,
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

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { SelectionToolbar } from '@/components/selection-toolbar'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { pageSelection, updateSelection } from '@/domain/selection'
import { ListOrderDialog } from '@/components/list-order-dialog'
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
  const [sorting, setSorting] = useState(false)
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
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
  async function open(row: RecordData) {
    setOpening(true)
    try {
      const rows = await api.list('server/manage/getNodes'),
        fresh = rows.find((n) => n.id === row.id)
      if (!fresh) throw Error('节点已不存在')
      cache.setQueryData(['nodes'], rows)
      setEditing(fresh)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取节点失败')
    } finally {
      setOpening(false)
    }
  }
  async function update(rows: RecordData[], changes: RecordData, label: string) {
    if (rows.length === 1) {
      operation.run(() => updateNodes(api, rows, changes), accept)
      return
    }
    if (
      await confirmAction({
        title: label + '？',
        description: `将对 ${rows.length} 个节点执行“${label}”。\n${rows.map((n) => n.name).join('、')}`,
        confirmLabel: label,
        destructive: false,
      })
    )
      operation.run(() => updateNodes(api, rows, changes), accept)
  }
  async function remove(rows: RecordData[]) {
    if (
      await confirmAction({
        title: '删除节点？',
        description: `确定删除 ${rows.length} 个节点？此操作不可撤回。\n${rows.map((n) => n.name).join('、')}`,
        confirmLabel: '删除节点',
        destructive: true,
      })
    )
      operation.run(() => deleteNodes(api, rows), accept)
  }
  async function reset(rows: RecordData[]) {
    if (
      await confirmAction({
        title: '清空流量？',
        description: `确定清空 ${rows.length} 个节点的已用流量计数？计数无法恢复。`,
        confirmLabel: '清空流量',
        destructive: true,
      })
    )
      operation.run(
        () =>
          resetNodeTraffic(
            api,
            rows.map((n) => n.id),
          ),
        accept,
      )
  }
  function clearSelection() {
    setSelected(new Set())
    setPage(1)
  }
  return (
    <>
      <PageTitle
        title="节点管理"
        description=""
        actions={
          <>
            <Refresh errors={[q.error]} busy={q.isFetching || busy} onClick={refresh} />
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
          <ToolbarFilters active={Number(type !== 'all') + Number(status !== 'all')}>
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
            <Button
              type="button"
              variant="outline"
              disabled={
                blocked ||
                q.isFetching ||
                !!search ||
                type !== 'all' ||
                status !== 'all' ||
                nodes.length < 2
              }
              onClick={() => setSorting(true)}
            >
              调整顺序
            </Button>
          </ToolbarFilters>
          <div
            ref={setSelectionAnchor}
            className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
          />
        </div>
        <SelectionToolbar
          anchor={selectionAnchor}
          count={chosen.length}
          noun="节点"
          disabled={blocked || q.isFetching}
          onClear={() => setSelected(new Set())}
          actions={[
            ...[
              {
                label: nodeCopy.addToSubscription + '（所选节点）',
                run: () => update(chosen, { show: true }, nodeCopy.addToSubscription),
              },
              {
                label: nodeCopy.removeFromSubscription + '（所选节点）',
                run: () => update(chosen, { show: false }, nodeCopy.removeFromSubscription),
              },
              {
                label: nodeCopy.allowExecution + '（所选节点）',
                run: () => update(chosen, { enabled: true }, nodeCopy.allowExecution),
              },
              {
                label: nodeCopy.pauseExecution + '（所选节点）',
                run: () => update(chosen, { enabled: false }, nodeCopy.pauseExecution),
              },
              {
                label: '关联机器',
                run: () => {
                  setMachineId(null)
                  setBatchMachine(true)
                },
              },
              { label: '清零已用流量', run: () => reset(chosen) },
              { label: '删除所选节点', run: () => remove(chosen) },
            ],
          ]}
        />
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} retry={refresh} />
        ) : !filtered.length ? (
          <Empty filtered={!!search || type !== 'all' || status !== 'all'} />
        ) : (
          <Table
            columns={[
              'selection',
              'text',
              'text',
              'text',
              'text',
              'text',
              'status',
              'metric',
              'metric',
              'metric',
              'status',
              'actions',
            ]}
          >
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 px-4">
                  <Checkbox
                    aria-label="选择当前页节点"
                    checked={pageSelection(
                      visible.map((n) => String(n.id)),
                      selected,
                    )}
                    disabled={blocked || q.isFetching}
                    onCheckedChange={(checked) =>
                      setSelected((old) =>
                        updateSelection(
                          old,
                          visible.map((n) => String(n.id)),
                          checked === true,
                          500,
                        ),
                      )
                    }
                  />
                </TableHead>
                {[
                  'ID',
                  '节点',
                  '协议',
                  '连接地址',
                  '端口',
                  '状态',
                  '在线用户',
                  '倍率',
                  '已用流量',
                  '用户订阅',
                  '操作',
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((n) => (
                <TableRow
                  key={text(n.id)}
                  data-state={selected.has(String(n.id)) ? 'selected' : undefined}
                >
                  <TableCell className="w-12 px-4">
                    <Checkbox
                      aria-label={`选择节点 ${n.name}`}
                      checked={selected.has(String(n.id))}
                      disabled={
                        blocked ||
                        q.isFetching ||
                        (!selected.has(String(n.id)) && selected.size >= 500)
                      }
                      onCheckedChange={(checked) =>
                        setSelected((old) =>
                          updateSelection(old, [String(n.id)], checked === true, 500),
                        )
                      }
                    />
                  </TableCell>
                  <TableCell className="w-20 text-muted-foreground">{text(n.id)}</TableCell>
                  <TableCell>
                    <strong className="font-medium">{text(n.name)}</strong>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{text(n.type).toUpperCase()}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-xs">{text(n.host)}</span>
                  </TableCell>
                  <TableCell>{text(n.port)}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {!n.enabled
                        ? '已关闭'
                        : (['离线', '在线未推送', '正常'][Number(n.available_status)] ?? '未知')}
                    </Badge>
                  </TableCell>
                  <TableCell>{text(n.online)}</TableCell>
                  <TableCell>{text(n.rate)}×</TableCell>
                  <TableCell>{traffic(Number(n.u) + Number(n.d))}</TableCell>
                  <TableCell>
                    {n.show ? nodeCopy.inSubscription : nodeCopy.outsideSubscription}
                  </TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={`节点 ${n.name} 更多操作`}
                      disabled={blocked}
                      actions={[
                        { label: '编辑信息', run: () => open(n), disabled: blocked },
                        ...[
                          {
                            label: '复制节点',
                            run: () =>
                              operation.run(
                                () => duplicateNode(api, n),
                                (rows) => {
                                  cache.setQueryData(['nodes'], rows)
                                  toast.success('已复制节点')
                                },
                              ),
                          },
                          {
                            label: n.show
                              ? nodeCopy.removeFromSubscription
                              : nodeCopy.addToSubscription,
                            run: () =>
                              update(
                                [n],
                                { show: !n.show },
                                n.show
                                  ? nodeCopy.removeFromSubscription
                                  : nodeCopy.addToSubscription,
                              ),
                          },
                          {
                            label: n.enabled ? nodeCopy.pauseExecution : nodeCopy.allowExecution,
                            run: () =>
                              update(
                                [n],
                                { enabled: !n.enabled },
                                n.enabled ? nodeCopy.pauseExecution : nodeCopy.allowExecution,
                              ),
                          },
                          { label: '清零已用流量', run: () => reset([n]) },
                          { label: '删除节点', run: () => remove([n]) },
                        ],
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.isLoadingError && (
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
      {sorting && (
        <ListOrderDialog
          title="调整节点顺序"
          items={nodes}
          load={() => api.list('server/manage/getNodes')}
          save={(original, ids) => sortNodes(api, original, ids)}
          onSaved={(rows) => cache.setQueryData(['nodes'], rows)}
          onClose={() => setSorting(false)}
        />
      )}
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
          blocked={operation.reviewRequired || machines.isPending || !!machines.error}
          onClose={() => setBatchMachine(false)}
          onSave={() =>
            !machines.isPending &&
            !machines.error &&
            operation.run(() => updateNodes(api, chosen, { machine_id: machineId }), accept)
          }
        >
          <Field
            spec={{
              key: 'machine_id',
              label: '目标机器',
              disabled: operation.busy || machines.isPending || !!machines.error,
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
          {machines.isPending && <Loading />}
          {machines.error && (
            <ErrorBox error={machines.error} retry={() => void machines.refetch()} />
          )}
          <OperationFeedback operation={operation} />
        </EditorDialog>
      )}
    </>
  )
}
