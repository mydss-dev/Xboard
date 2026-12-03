import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import {
  newPlan,
  planList,
  planPeriods,
  resetMethods,
  updatePlanState,
  removePlan,
  sortPlans,
} from '@/domain/plan'
import { upsertRecord } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { PlanEditor, PlanSyncDialog } from '@/features/plan-editor'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { OperationFeedback } from '@/components/editor-dialog'
import { ActionSelect } from '@/components/action-select'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { money, text } from '@/domain/format'
const truth = (value: unknown) => value === true || value === 1 || value === '1'
export function Plans() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [state, setState] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [editing, setEditing] = useState<RecordData | null>(null),
    [sync, setSync] = useState<RecordData | null>(null),
    [opening, setOpening] = useState(false)
  const q = useQuery({
      queryKey: ['resource', 'plans'],
      queryFn: ({ signal }) => api.list('plan/fetch', signal),
    }),
    plans = q.data ?? [],
    rows = plans.filter(
      (p) =>
        (!search || `${p.name} ${p.id}`.toLowerCase().includes(search.toLowerCase())) &&
        (state === 'all' || (state === 'selling' ? truth(p.sell) : !truth(p.sell))),
    )
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size))),
    blocked = operation.busy || operation.reviewRequired || opening
  useUnsaved(false, operation.busy)
  function accept(saved: RecordData) {
    cache.setQueryData<RecordData[]>(['resource', 'plans'], (old) => upsertRecord(old, saved))
  }
  async function refresh() {
    const result = await q.refetch()
    if (result.error) throw result.error
    operation.reset()
  }
  async function open(row: RecordData, kind = 'edit') {
    setOpening(true)
    try {
      const rows = await planList(api),
        fresh = rows.find((p) => p.id === row.id)
      if (!fresh) throw Error('套餐已不存在')
      cache.setQueryData(['resource', 'plans'], rows)
      if (kind === 'sync') setSync(fresh)
      else setEditing(fresh)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setOpening(false)
    }
  }
  function stateChange(row: RecordData, key: string, label: string) {
    if (window.confirm(`确认${label}「${row.name}」？`))
      operation.run(() => updatePlanState(api, row, { [key]: !truth(row[key]) }), accept)
  }
  function move(row: RecordData, delta: number) {
    const ids = plans.map((p) => p.id),
      index = ids.indexOf(row.id)
    if (index + delta < 0 || index + delta >= ids.length) return
    ;[ids[index], ids[index + delta]] = [ids[index + delta], ids[index]]
    operation.run(
      () => sortPlans(api, plans, ids),
      (rows) => {
        cache.setQueryData(['resource', 'plans'], rows)
      },
    )
  }
  function drop(row: RecordData) {
    if (window.confirm(`删除套餐「${row.name}」？存在用户或订单时将拒绝删除。`))
      operation.run(
        () => removePlan(api, row),
        (rows) => {
          cache.setQueryData(['resource', 'plans'], rows)
          toast.success('套餐删除已回读确认')
        },
      )
  }
  return (
    <>
      <PageTitle
        title="套餐管理"
        description="管理套餐周期价格、销售状态及用户额度同步。"
        actions={
          <>
            <Refresh
              busy={q.isFetching || operation.busy || opening}
              onClick={() => {
                refresh().catch((e) => toast.error(e.message))
              }}
            />
            <Button disabled={blocked} onClick={() => setEditing(newPlan())}>
              <Plus size={16} />
              新增套餐
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            placeholder="搜索套餐名称或 ID"
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
          />
          <NativeSelect
            label="销售状态"
            value={state}
            onChange={(v) => {
              setState(v)
              setPage(1)
            }}
            options={[
              ['all', '全部状态'],
              ['selling', '可购买'],
              ['stopped', '停售'],
            ]}
          />
          <p className="ml-auto text-xs text-muted-foreground">
            全部结果内筛选；排序需清除筛选条件。
          </p>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search || state !== 'all'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  '套餐',
                  '额度与权限',
                  '周期价格（元）',
                  '显示 / 销售 / 续费',
                  '用户数',
                  '操作',
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((row) => (
                <TableRow key={String(row.id)}>
                  <TableCell>
                    <strong className="font-medium">{text(row.name)}</strong>
                    <span className="cell-meta">ID {text(row.id)}</span>
                  </TableCell>
                  <TableCell>
                    {text(row.transfer_enable)} GiB
                    <span className="cell-meta">
                      {isRecord(row.group) ? text(row.group.name) : '无权限组'} ·{' '}
                      {resetMethods.find(
                        ([k]) =>
                          k ===
                          (row.reset_traffic_method == null
                            ? ''
                            : String(row.reset_traffic_method)),
                      )?.[1] ?? '未知重置方式'}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex max-w-sm flex-wrap gap-x-3 gap-y-1 text-xs">
                      {isRecord(row.prices) &&
                        Object.entries(row.prices).map(([key, value]) => (
                          <span key={key}>
                            {planPeriods.find(([k]) => k === key)?.[1] ?? key}：
                            {value == null ? '未启用' : money(value, 'yuan')}
                          </span>
                        ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant="outline">{truth(row.show) ? '显示' : '隐藏'}</Badge>
                      <Badge variant="secondary">{truth(row.sell) ? '可购买' : '停售'}</Badge>
                      <Badge variant="outline">{truth(row.renew) ? '可续费' : '停续费'}</Badge>
                    </div>
                  </TableCell>
                  <TableCell>
                    {text(row.active_users_count)} 有效
                    <span className="cell-meta">共 {text(row.users_count)} 个</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={blocked}
                        aria-label={'编辑套餐 ' + row.name}
                        onClick={() => open(row)}
                      >
                        <Pencil size={14} />
                        编辑
                      </Button>
                      <ActionSelect
                        label={'套餐 ' + row.name + ' 更多操作'}
                        disabled={blocked}
                        actions={[
                          {
                            label: truth(row.show) ? '隐藏套餐' : '显示套餐',
                            run: () => stateChange(row, 'show', truth(row.show) ? '隐藏' : '显示'),
                          },
                          {
                            label: truth(row.sell) ? '停售' : '允许购买',
                            run: () =>
                              stateChange(row, 'sell', truth(row.sell) ? '停售' : '允许购买'),
                          },
                          {
                            label: truth(row.renew) ? '停止续费' : '允许续费',
                            run: () =>
                              stateChange(row, 'renew', truth(row.renew) ? '停止续费' : '允许续费'),
                          },
                          {
                            label: '上移',
                            disabled: !!search || state !== 'all' || row.id === plans[0]?.id,
                            run: () => move(row, -1),
                          },
                          {
                            label: '下移',
                            disabled: !!search || state !== 'all' || row.id === plans.at(-1)?.id,
                            run: () => move(row, 1),
                          },
                          { label: '同步到全部套餐用户', run: () => open(row, 'sync') },
                          { label: '删除套餐', run: () => drop(row) },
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
        <PlanEditor
          record={editing}
          onClose={() => setEditing(null)}
          onSaved={accept}
          onReloadList={refresh}
        />
      )}{' '}
      {sync && <PlanSyncDialog record={sync} onClose={() => setSync(null)} onSaved={accept} />}
    </>
  )
}
