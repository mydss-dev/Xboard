import { planCopy } from '@/domain/business-copy'
import { RowActions } from '@/components/row-actions'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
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
import { PlanEditor } from '@/features/plan-editor'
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

import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/confirm-action'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { ListOrderDialog } from '@/components/list-order-dialog'
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { money, text } from '@/domain/format'
import { useRecordSelection } from '@/hooks/use-record-selection'
import { ListSelectionActions } from '@/components/list-selection-actions'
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
  const [sorting, setSorting] = useState(false)
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const selection = useRecordSelection(
    JSON.stringify([search, state]),
    rows.slice((current - 1) * size, current * size),
    '套餐',
    blocked || q.isFetching,
  )
  function accept(saved: RecordData) {
    cache.setQueryData<RecordData[]>(['resource', 'plans'], (old) => upsertRecord(old, saved))
  }
  async function refresh() {
    const result = await q.refetch()
    if (result.error) throw result.error
    operation.reset()
    selection.clear()
  }
  async function open(row: RecordData) {
    setOpening(true)
    try {
      const rows = await planList(api),
        fresh = rows.find((p) => p.id === row.id)
      if (!fresh) throw Error('套餐已不存在')
      cache.setQueryData(['resource', 'plans'], rows)
      setEditing(fresh)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setOpening(false)
    }
  }
  async function stateChange(row: RecordData, key: 'show' | 'sell' | 'renew', value: boolean) {
    await operation.run(() => updatePlanState(api, row, { [key]: value }), accept)
  }
  async function drop(row: RecordData) {
    if (
      await confirmAction({
        title: '删除套餐？',
        description: `将删除「${row.name}」，无法恢复。有用户或订单引用时不可删除。`,
        confirmLabel: '删除套餐',
        destructive: true,
      })
    )
      operation.run(
        () => removePlan(api, row),
        (rows) => {
          cache.setQueryData(['resource', 'plans'], rows)
          toast.success('已删除套餐')
        },
      )
  }
  return (
    <>
      <PageTitle
        title="套餐管理"
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error]}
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
          <ToolbarFilters active={Number(state !== 'all')}>
            <NativeSelect
              label="购买设置"
              value={state}
              onChange={(v) => {
                setState(v)
                setPage(1)
              }}
              options={[
                ['all', '全部状态'],
                ['selling', planCopy.allowPurchase],
                ['stopped', planCopy.pausePurchase],
              ]}
            />
            <Button
              type="button"
              variant="outline"
              disabled={blocked || q.isFetching || !!search || state !== 'all' || plans.length < 2}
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
        <ListSelectionActions
          anchor={selectionAnchor}
          selection={selection}
          noun="套餐"
          disabled={blocked || q.isFetching}
          columns={[
            ['id', 'ID'],
            ['name', '套餐'],
            ['show', planCopy.visibility],
            ['sell', planCopy.allowPurchase],
            ['renew', planCopy.allowRenewal],
            ['transfer_enable', '流量GiB'],
          ]}
          load={() => planList(api)}
          onChanged={() => q.refetch()}
          actions={[
            {
              label: planCopy.addToShop,
              eligible: (r) => !truth(r.show),
              run: (r) => updatePlanState(api, r, { show: true }),
            },
            {
              label: planCopy.removeFromShop,
              eligible: (r) => truth(r.show),
              run: (r) => updatePlanState(api, r, { show: false }),
            },
            {
              label: planCopy.allowPurchase,
              eligible: (r) => !truth(r.sell),
              run: (r) => updatePlanState(api, r, { sell: true }),
            },
            {
              label: planCopy.pausePurchase,
              eligible: (r) => truth(r.sell),
              run: (r) => updatePlanState(api, r, { sell: false }),
            },
            {
              label: '删除套餐',
              run: (r) => removePlan(api, r),
              warning: '永久删除所选套餐。存在用户或订单时会停止；已删除记录无法恢复。',
            },
          ]}
        />
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search || state !== 'all'} />
        ) : (
          <Table
            columns={[
              'text',
              'status',
              'text',
              'metric',
              'text',
              'text',
              'number',
              'status',
              'metric',
              'actions',
            ]}
            selection={selection.table}
          >
            <TableHeader>
              <TableRow>
                {[
                  'ID',
                  planCopy.visibility,
                  '套餐',
                  '流量额度',
                  '权限组',
                  '重置方式',
                  '周期价格（元）',
                  '购买权限',
                  '用户（有效/总数）',
                  '操作',
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((row) => (
                <TableRow key={String(row.id)} selectionKey={String(row.id)}>
                  <TableCell className="w-20 text-muted-foreground">{text(row.id)}</TableCell>
                  <TableCell>
                    <Switch
                      aria-label={row.name + ' ' + planCopy.visibility}
                      checked={truth(row.show)}
                      disabled={blocked || q.isFetching || q.isRefetchError || row.show == null}
                      onCheckedChange={(show) => void stateChange(row, 'show', show)}
                    />
                  </TableCell>
                  <TableCell>
                    <strong className="font-medium">{text(row.name)}</strong>
                  </TableCell>
                  <TableCell>{text(row.transfer_enable)} GiB</TableCell>
                  <TableCell>{isRecord(row.group) ? text(row.group.name) : '无权限组'}</TableCell>
                  <TableCell>
                    {resetMethods.find(
                      ([key]) =>
                        key ===
                        (row.reset_traffic_method == null ? '' : String(row.reset_traffic_method)),
                    )?.[1] ?? '未知重置方式'}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {(() => {
                      const prices = isRecord(row.prices)
                        ? Object.entries(row.prices).filter(([, v]) => v != null)
                        : []
                      const primary = prices.find(([key]) => key === 'monthly') ?? prices[0]
                      return primary ? (
                        <span>
                          {planPeriods.find(([key]) => key === primary[0])?.[1] ?? primary[0]}{' '}
                          {money(primary[1], 'yuan')}
                          {prices.length > 1 && (
                            <span className="ml-2 text-xs text-muted-foreground">
                              共{prices.length}个周期
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">未设置价格</span>
                      )
                    })()}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1 whitespace-nowrap">
                      <Badge variant={truth(row.sell) ? 'secondary' : 'outline'}>
                        {row.sell == null ? '新购未知' : truth(row.sell) ? '新购开启' : '新购关闭'}
                      </Badge>
                      <Badge variant={truth(row.renew) ? 'secondary' : 'outline'}>
                        {row.renew == null
                          ? '续费未知'
                          : truth(row.renew)
                            ? '续费开启'
                            : '续费关闭'}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell>
                    {text(row.active_users_count)} / {text(row.users_count)}
                  </TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'套餐 ' + row.name + ' 更多操作'}
                      disabled={blocked}
                      actions={[
                        { label: '编辑信息', run: () => open(row), disabled: blocked },
                        ...[
                          {
                            label: truth(row.sell)
                              ? planCopy.pausePurchase
                              : planCopy.allowPurchase,
                            disabled: q.isFetching || q.isRefetchError || row.sell == null,
                            run: () => stateChange(row, 'sell', !truth(row.sell)),
                          },
                          {
                            label: truth(row.renew) ? planCopy.pauseRenewal : planCopy.allowRenewal,
                            disabled: q.isFetching || q.isRefetchError || row.renew == null,
                            run: () => stateChange(row, 'renew', !truth(row.renew)),
                          },
                          { label: '删除套餐', run: () => drop(row) },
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
      {sorting && (
        <ListOrderDialog
          title="调整套餐顺序"
          items={plans}
          load={() => planList(api)}
          save={(original, ids) => sortPlans(api, original, ids)}
          onSaved={(rows) => {
            cache.setQueryData(['resource', 'plans'], rows)
            selection.clear()
          }}
          onClose={() => setSorting(false)}
        />
      )}
    </>
  )
}
