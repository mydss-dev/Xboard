import { useNavigate, useSearch } from '@tanstack/react-router'
import { toast } from 'sonner'
import { removeUser, userDetail, resetUserSecret } from '@/domain/user'
import { confirmAction } from '@/components/confirm-action'
import { useOperation } from '@/hooks/use-operation'
import { OperationFeedback } from '@/components/editor-dialog'
import { RowActions } from '@/components/row-actions'
import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import {
  PageTitle,
  ErrorBox,
  Loading,
  Empty,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
} from '@/components/common'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Plus } from 'lucide-react'
import { UserEditor, UserCreateDialog } from '@/features/user-editor'
import { TrafficResetDialog } from '@/features/traffic-reset'
import { OrderDetail, OrderCreateDialog } from '@/features/order-detail'
import {
  orderStatuses as statuses,
  orderPeriods,
  updateCommission,
  changeOrderState,
  orderPeriodFilter,
  orderPeriodLabel,
} from '@/domain/order'
import { date, money, traffic, text } from '@/domain/format'
import { UserExportDialog } from '@/features/user-export'
import { BulkMailDialog } from '@/features/bulk-mail'
import { UserBanDialog } from '@/features/user-ban'
import { SelectionToolbar } from '@/components/selection-toolbar'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { Checkbox } from '@/components/ui/checkbox'
import { pageSelection, updateSelection } from '@/domain/selection'
import { UserFiltersDialog } from '@/features/user-filters'
import { userConditionsQuery, type UserCondition } from '@/domain/user-filters'
export function PagedList({ resource }: { resource: 'user' | 'order' }) {
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const { api } = useSession(),
    navigate = useNavigate(),
    operation = useOperation()
  const routeSearch = useSearch({ strict: false }) as { user_id?: number; order_id?: number }
  const [assignment, setAssignment] = useState<{ id: number; email: string } | null>(null)
  const [loadingAssignment, setLoadingAssignment] = useState(false)
  const [copying, setCopying] = useState(false)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('new')
  const [conditions, setConditions] = useState<UserCondition[]>([])
  const [filtering, setFiltering] = useState(false)
  const [orderType, setOrderType] = useState('all')
  const [orderPeriod, setOrderPeriod] = useState('all')
  const [commissionState, setCommissionState] = useState('all')
  const [detail, setDetail] = useState<{
    id: unknown
    action: 'detail' | 'password' | 'traffic-reset'
  } | null>(null)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [banDraft, setBanDraft] = useState<{ filters: RecordData[]; ids: number[] } | null>(null)
  const [mailDraft, setMailDraft] = useState<{
    filters: RecordData[]
    summary: string
    ids: number[]
  } | null>(null)
  const [exportDraft, setExportDraft] = useState<{
    filters: RecordData[]
    summary: string
    ids: number[]
  } | null>(null)
  const users = resource === 'user'
  const linkedOrderId = users ? undefined : routeSearch.order_id
  const activeDetail = detail ?? (linkedOrderId ? { id: linkedOrderId, action: 'detail' } : null)
  const filter: RecordData[] = []
  if (search) filter.push({ id: users ? 'email' : 'trade_no', value: `like:${search}` })
  if (status !== 'all') filter.push({ id: users ? 'banned' : 'status', value: `eq:${status}` })
  if (users) filter.push(...userConditionsQuery(conditions))
  else
    for (const [id, value] of [
      ['type', orderType],
      ['period', orderPeriod],
      ['commission_status', commissionState],
    ])
      if (value !== 'all')
        filter.push({ id, value: id === 'period' ? orderPeriodFilter(value) : 'eq:' + value })
  if (!users && routeSearch.user_id)
    filter.push({ id: 'user_id', value: 'eq:' + routeSearch.user_id })
  const query = {
    current: page,
    pageSize: size,
    filter,
    sort: [
      {
        id: users && sort.startsWith('online-') ? 'online_count' : users ? 'id' : 'created_at',
        desc: sort === 'new' || sort === 'online-desc',
      },
    ],
  }
  const q = useQuery({
    queryKey: [resource, query],
    queryFn: ({ signal }) => api.paged(resource, query, signal),
    // Re-entering a page after its total shrank must read it again, even when
    // the previous page result is still within the shared cache freshness window.
    staleTime: 0,
  })
  const rows = q.data?.data ?? []
  useEffect(() => {
    if (q.data && !q.error && page > q.data.last_page) setPage(q.data.last_page)
  }, [q.data, q.error, page])
  useEffect(() => setSelected(new Set()), [search, status, resource, conditions])
  async function copySubscription(id: unknown) {
    setCopying(true)
    try {
      const result = await api.paged('user', {
        current: 1,
        pageSize: 10,
        filter: [{ id: 'id', value: 'eq:' + id }],
      })
      const row = result.data.find((r) => Number(r.id) === Number(id))
      if (typeof row?.subscribe_url !== 'string' || !row.subscribe_url)
        throw Error('未取得该用户的订阅链接')
      await navigator.clipboard.writeText(row.subscribe_url)
      toast.success('已复制订阅链接')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '复制失败')
    } finally {
      setCopying(false)
    }
  }
  async function resetSubscription(id: unknown, email: unknown) {
    if (
      !(await confirmAction({
        title: '重置订阅链接？',
        description: String(email) + ' 的旧订阅链接和设备密钥将失效。',
        confirmLabel: '确认重置',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () => resetUserSecret(api, id),
      async () => {
        await q.refetch()
        toast.success('已重置订阅链接')
      },
    )
  }
  async function startAssignment(id: number) {
    setLoadingAssignment(true)
    try {
      const target = await userDetail(api, id)
      if (typeof target.email !== 'string' || !target.email.trim()) throw Error('未读取到用户邮箱')
      setAssignment({ id, email: target.email })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '读取用户失败')
    } finally {
      setLoadingAssignment(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    setPage(1)
    setSearch(draft.trim())
  }
  const filterSummary =
    (search ? '邮箱包含“' + search + '”；' : '邮箱不限；') +
    (status === 'all' ? '账号状态不限。' : status === '1' ? '仅封禁账号。' : '仅正常账号。') +
    (conditions.length ? `附加 ${conditions.length} 项筛选条件。` : '')
  function openMail(ids: number[] = []) {
    setMailDraft({ filters: filter.map((f) => ({ ...f })), summary: filterSummary, ids })
  }
  function openExport(ids: number[] = []) {
    setExportDraft({ filters: filter.map((f) => ({ ...f })), summary: filterSummary, ids })
  }
  return (
    <>
      <PageTitle
        title={users ? '用户管理' : '订单管理'}
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error, operation.error]}
              busy={q.isFetching}
              onClick={async () => {
                const result = await q.refetch()
                if (!result.error) {
                  setSelected(new Set())
                  operation.reset()
                }
              }}
            />
            <Button
              disabled={loadingAssignment}
              onClick={() =>
                !users && routeSearch.user_id
                  ? void startAssignment(routeSearch.user_id)
                  : setCreating(true)
              }
            >
              <Plus size={16} />
              {users ? '新增用户' : routeSearch.user_id ? '分配订单' : '创建订单'}
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      {filtering && (
        <UserFiltersDialog
          conditions={conditions}
          onClose={() => setFiltering(false)}
          onApply={(value) => {
            setConditions(value)
            setPage(1)
          }}
        />
      )}
      {mailDraft && (
        <BulkMailDialog
          filters={mailDraft.filters}
          summary={mailDraft.summary}
          selectedIds={mailDraft.ids}
          onClose={() => setMailDraft(null)}
        />
      )}
      {banDraft && (
        <UserBanDialog
          filters={banDraft.filters}
          ids={banDraft.ids}
          onClose={() => setBanDraft(null)}
          onBanned={() => {
            setSelected(new Set())
            void q.refetch()
          }}
        />
      )}
      <section className="data-panel">
        <form className="toolbar toolbar-filters-first" onSubmit={submit}>
          <ToolbarFilters
            active={
              Number(status !== 'all') +
              conditions.length +
              (!users
                ? Number(orderType !== 'all') +
                  Number(orderPeriod !== 'all') +
                  Number(commissionState !== 'all') +
                  Number(!!routeSearch.user_id)
                : 0)
            }
          >
            <NativeSelect
              label={users ? '账号状态' : '订单状态'}
              value={status}
              onChange={(v) => {
                setStatus(v)
                setPage(1)
              }}
              options={
                users
                  ? [
                      ['all', '全部状态'],
                      ['0', '正常'],
                      ['1', '已封禁'],
                    ]
                  : [
                      ['all', '全部状态'],
                      ...statuses.map((s, i) => [String(i), s] as [string, string]),
                    ]
              }
            />
            {users && (
              <Button type="button" variant="outline" onClick={() => setFiltering(true)}>
                高级筛选{conditions.length ? `（${conditions.length}）` : ''}
              </Button>
            )}
            {!users && (
              <>
                {routeSearch.user_id && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => navigate({ to: '/orders', search: { user_id: undefined } })}
                  >
                    用户 #{routeSearch.user_id} · 清除筛选
                  </Button>
                )}
                <NativeSelect
                  label="订单类型"
                  value={orderType}
                  onChange={(v) => {
                    setOrderType(v)
                    setPage(1)
                  }}
                  options={[
                    ['all', '全部类型'],
                    ['1', '新购'],
                    ['2', '续费'],
                    ['3', '升级'],
                    ['4', '流量重置'],
                  ]}
                />
                <NativeSelect
                  label="订阅周期"
                  value={orderPeriod}
                  onChange={(v) => {
                    setOrderPeriod(v)
                    setPage(1)
                  }}
                  options={[['all', '全部周期'], ...orderPeriods]}
                />
                <NativeSelect
                  label="佣金状态"
                  value={commissionState}
                  onChange={(v) => {
                    setCommissionState(v)
                    setPage(1)
                  }}
                  options={[
                    ['all', '全部佣金状态'],
                    ['0', '待确认'],
                    ['1', '发放中'],
                    ['2', '已结算'],
                    ['3', '无效'],
                  ]}
                />
              </>
            )}
            {(status !== 'all' ||
              conditions.length > 0 ||
              (!users &&
                (orderType !== 'all' || orderPeriod !== 'all' || commissionState !== 'all'))) && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraft('')
                  setSearch('')
                  setStatus('all')
                  setConditions([])
                  setOrderType('all')
                  setOrderPeriod('all')
                  setCommissionState('all')
                  setPage(1)
                  setSelected(new Set())
                  if (!users && routeSearch.user_id)
                    void navigate({ to: '/orders', search: { user_id: undefined } })
                }}
              >
                清除筛选
              </Button>
            )}
          </ToolbarFilters>
          <div className="toolbar-query-pair">
            <SearchBox
              value={draft}
              onChange={setDraft}
              onClear={
                draft || search
                  ? () => {
                      setDraft('')
                      setSearch('')
                      setPage(1)
                    }
                  : undefined
              }
              placeholder={users ? '搜索用户邮箱' : '搜索订单号'}
            />
            <Button type="submit" variant="outline" className="shrink-0">
              查询
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm whitespace-nowrap text-muted-foreground">列表排序</span>
            <NativeSelect
              label="列表排序"
              value={sort}
              onChange={(v) => {
                setSort(v)
                setPage(1)
              }}
              options={[
                ['new', '最新优先'],
                ['old', '最早优先'],
                ...(users
                  ? ([
                      ['online-desc', '在线设备最多'],
                      ['online-asc', '在线设备最少'],
                    ] as [string, string][])
                  : []),
              ]}
            />
          </div>
          {users && (
            <div
              ref={setSelectionAnchor}
              className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
            />
          )}
        </form>
        {users && (
          <SelectionToolbar
            anchor={selectionAnchor}
            count={selected.size}
            noun="用户"
            disabled={q.isFetching || !!q.error}
            onClear={() => setSelected(new Set())}
            scopeActions={[
              {
                label: filter.length ? '导出当前筛选结果' : '导出全部用户',
                run: () => openExport(),
              },
              {
                label: filter.length ? '封禁筛选结果中的用户' : '封禁全部用户',
                run: () => setBanDraft({ filters: filter.map((f) => ({ ...f })), ids: [] }),
              },
              {
                label: filter.length ? '向筛选结果发送邮件' : '向全部用户发送邮件',
                run: () => openMail(),
              },
            ]}
            actions={[
              { label: '导出所选用户', run: () => openExport([...selected]) },
              {
                label: '封禁所选用户',
                run: () => setBanDraft({ filters: [], ids: [...selected] }),
              },
              {
                label: '向所选用户发送邮件',
                disabled: selected.size > 500,
                run: () => openMail([...selected]),
              },
            ]}
          />
        )}
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !rows.length ? (
          <Empty filtered={!!search || status !== 'all'} />
        ) : (
          <Table
            columns={
              users
                ? [
                    'selection',
                    'text',
                    'text',
                    'metric',
                    'text',
                    'status',
                    'metric',
                    'number',
                    'text',
                    'actions',
                  ]
                : [
                    'text',
                    'text',
                    'status',
                    'status',
                    'number',
                    'status',
                    'number',
                    'status',
                    'text',
                    'actions',
                  ]
            }
          >
            <TableHeader>
              <TableRow>
                {users && (
                  <TableHead className="w-12 px-4">
                    <Checkbox
                      aria-label="选择当前页用户"
                      checked={pageSelection(
                        rows.map((row) => Number(row.id)),
                        selected,
                      )}
                      disabled={q.isFetching}
                      onCheckedChange={(checked) =>
                        setSelected((old) =>
                          updateSelection(
                            old,
                            rows.map((row) => Number(row.id)),
                            checked === true,
                            500,
                          ),
                        )
                      }
                    />
                  </TableHead>
                )}
                {(users
                  ? [
                      'ID',
                      '用户邮箱',
                      '在线设备 / 上限',
                      '套餐',
                      '状态',
                      '已用 / 总流量',
                      '余额（元）',
                      '到期时间',
                    ]
                  : [
                      '订单号',
                      '套餐',
                      '订单类型',
                      '订阅周期',
                      '金额（元）',
                      '状态',
                      '佣金（元）',
                      '佣金状态',
                      '创建时间',
                    ]
                ).map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={text(row.id ?? row.trade_no)}
                  data-state={users && selected.has(Number(row.id)) ? 'selected' : undefined}
                >
                  {users && (
                    <TableCell className="w-12 px-4">
                      <Checkbox
                        aria-label={'选择用户 ID ' + row.id}
                        checked={selected.has(Number(row.id))}
                        disabled={
                          q.isFetching || (!selected.has(Number(row.id)) && selected.size >= 500)
                        }
                        onCheckedChange={(checked) =>
                          setSelected((old) =>
                            updateSelection(old, [Number(row.id)], checked === true, 500),
                          )
                        }
                      />
                    </TableCell>
                  )}
                  {users ? (
                    <>
                      <TableCell className="w-20 text-muted-foreground">{text(row.id)}</TableCell>
                      <TableCell>
                        <span className="font-medium">{text(row.email)}</span>
                      </TableCell>
                      <TableCell
                        className="tabular-nums whitespace-nowrap"
                        title="在线数按后端上报的IP去重，更新可能延迟"
                      >
                        {row.online_count == null ? '—' : text(row.online_count)} /{' '}
                        {row.device_limit == null ? '不限' : text(row.device_limit)}
                      </TableCell>
                      <TableCell>{isRecord(row.plan) ? text(row.plan.name) : '无套餐'}</TableCell>
                      <TableCell>
                        <Badge variant={row.banned ? 'destructive' : 'secondary'}>
                          {row.banned ? '已封禁' : '正常'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="tabular-nums">
                          {traffic(Number(row.u) + Number(row.d))}
                        </span>
                        / {traffic(row.transfer_enable)}
                      </TableCell>
                      <TableCell className="tabular-nums">{money(row.balance, 'yuan')}</TableCell>
                      <TableCell>{row.expired_at ? date(row.expired_at) : '长期有效'}</TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className="font-mono text-xs">{text(row.trade_no)}</TableCell>
                      <TableCell>{isRecord(row.plan) ? text(row.plan.name) : '—'}</TableCell>
                      <TableCell>
                        {['—', '新购', '续费', '升级', '流量重置'][Number(row.type)] ??
                          text(row.type)}
                      </TableCell>
                      <TableCell>{orderPeriodLabel(row.period)}</TableCell>
                      <TableCell className="tabular-nums font-medium">
                        {money(row.total_amount, 'cent')}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {statuses[Number(row.status)] ?? text(row.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {money(row.commission_balance, 'cent')}
                      </TableCell>
                      <TableCell>
                        {['待确认', '发放中', '已结算', '无效'][Number(row.commission_status)] ??
                          text(row.commission_status)}
                      </TableCell>
                      <TableCell>{date(row.created_at)}</TableCell>
                    </>
                  )}
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={`查看${users ? '用户' : '订单'} ${users ? row.email : row.trade_no}`}
                      disabled={q.isFetching || operation.busy || operation.reviewRequired}
                      actions={
                        users
                          ? [
                              {
                                label: '编辑信息',
                                run: () => {
                                  setDetail({ id: row.id, action: 'detail' })
                                },
                              },
                              {
                                label: '复制订阅链接',
                                disabled: copying,
                                run: () => void copySubscription(row.id),
                              },
                              {
                                label: '重置订阅链接',
                                disabled: copying,
                                run: () => void resetSubscription(row.id, row.email),
                              },
                              {
                                label: '重置用户流量',
                                run: () => setDetail({ id: row.id, action: 'traffic-reset' }),
                              },
                              {
                                label: '修改用户密码',
                                run: () => setDetail({ id: row.id, action: 'password' }),
                              },
                              {
                                label: '删除账户',
                                run: async () => {
                                  if (
                                    await confirmAction({
                                      title: '删除账户？',
                                      description: '用户及关联数据将删除，无法恢复。',
                                      confirmLabel: '删除账户',
                                      destructive: true,
                                    })
                                  )
                                    operation.run(
                                      () => removeUser(api, row),
                                      () => {
                                        void q.refetch()
                                        toast.success('已删除账户')
                                      },
                                    )
                                },
                              },
                            ]
                          : [
                              {
                                label: '查看详情',
                                run: () => setDetail({ id: row.id, action: 'detail' }),
                              },
                              ...(Number(row.status) === 0
                                ? (['paid', 'cancel'] as const).map((action) => ({
                                    label: action === 'paid' ? '标记已支付' : '取消订单',
                                    run: async () => {
                                      if (
                                        await confirmAction({
                                          title: action === 'paid' ? '标记已支付？' : '取消订单？',
                                          description:
                                            action === 'paid'
                                              ? '请先确认实际收款。此操作将开通套餐并可能发放邀请佣金，无法撤回。'
                                              : '将取消此待支付订单。',
                                          confirmLabel:
                                            action === 'paid' ? '确认已支付' : '取消订单',
                                          destructive: true,
                                        })
                                      )
                                        operation.run(
                                          () => changeOrderState(api, row, action),
                                          async () => {
                                            await q.refetch()
                                            toast.success(
                                              action === 'paid' ? '已更新支付状态' : '已取消订单',
                                            )
                                          },
                                        )
                                    },
                                  }))
                                : []),
                              ...(Number(row.status) === 3 &&
                              Number(row.commission_status) === 0 &&
                              Number(row.commission_balance) > 0
                                ? [
                                    {
                                      label: '确认佣金',
                                      run: () =>
                                        operation.run(
                                          () => updateCommission(api, row, 1),
                                          () => {
                                            void q.refetch()
                                            toast.success('佣金已确认')
                                          },
                                        ),
                                    },
                                    {
                                      label: '设为无效',
                                      run: () =>
                                        operation.run(
                                          () => updateCommission(api, row, 3),
                                          () => {
                                            void q.refetch()
                                            toast.success('佣金已设为无效')
                                          },
                                        ),
                                    },
                                  ]
                                : []),
                            ]
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isLoadingError && (
          <Pager
            page={q.data.current_page}
            size={q.data.per_page}
            total={q.data.total}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {activeDetail != null &&
        (activeDetail.action === 'traffic-reset' ? (
          <TrafficResetDialog id={String(activeDetail.id)} onClose={() => setDetail(null)} />
        ) : users ? (
          <UserEditor
            id={activeDetail.id}
            passwordOnly={activeDetail.action === 'password'}
            onClose={() => setDetail(null)}
            onChanged={() => q.refetch()}
          />
        ) : (
          <OrderDetail
            id={activeDetail.id}
            onClose={() => {
              setDetail(null)
              if (linkedOrderId)
                void navigate({
                  to: '/orders',
                  search: { user_id: routeSearch.user_id, order_id: undefined },
                  replace: true,
                })
            }}
            onChanged={() => q.refetch()}
          />
        ))}
      {!users && assignment && assignment.id === routeSearch.user_id && (
        <OrderCreateDialog
          initialEmail={assignment.email}
          onClose={() => setAssignment(null)}
          onCreated={() => q.refetch()}
        />
      )}
      {creating &&
        (users ? (
          <UserCreateDialog onClose={() => setCreating(false)} onCreated={() => q.refetch()} />
        ) : (
          <OrderCreateDialog onClose={() => setCreating(false)} onCreated={() => q.refetch()} />
        ))}
      {exportDraft && (
        <UserExportDialog
          filters={exportDraft.filters}
          summary={exportDraft.summary}
          selectedIds={exportDraft.ids}
          onClose={() => setExportDraft(null)}
        />
      )}
    </>
  )
}
