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
import { OrderDetail, OrderCreateDialog } from '@/features/order-detail'
import { orderStatuses as statuses, orderPeriods } from '@/domain/order'
import { date, money, traffic, text } from '@/domain/format'
import { UserExportDialog } from '@/features/user-export'
import { BulkMailDialog } from '@/features/bulk-mail'
import { UserBanDialog } from '@/features/user-ban'
export function PagedList({ resource }: { resource: 'user' | 'order' }) {
  const { api } = useSession()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('new')
  const [detailId, setDetailId] = useState<unknown>(null)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [banDraft, setBanDraft] = useState<{ filters: RecordData[]; ids: number[] } | null>(null)
  const [mailDraft, setMailDraft] = useState<{ filters: RecordData[]; summary: string } | null>(
    null,
  )
  const [exportDraft, setExportDraft] = useState<{
    filters: RecordData[]
    summary: string
    ids: number[]
  } | null>(null)
  const users = resource === 'user'
  const filter: RecordData[] = []
  if (search) filter.push({ id: users ? 'email' : 'trade_no', value: `like:${search}` })
  if (status !== 'all') filter.push({ id: users ? 'banned' : 'status', value: `eq:${status}` })
  const query = {
    current: page,
    pageSize: size,
    filter,
    sort: [{ id: users ? 'id' : 'created_at', desc: sort === 'new' }],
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
  useEffect(() => setSelected(new Set()), [search, status, sort, resource])
  function submit(e: FormEvent) {
    e.preventDefault()
    setPage(1)
    setSearch(draft.trim())
  }
  return (
    <>
      <PageTitle
        title={users ? '用户管理' : '订单管理'}
        description={
          users ? '查询账户、订阅状态与流量使用情况。' : '查询交易记录、支付状态与订阅周期。'
        }
        actions={
          <>
            <Refresh busy={q.isFetching} onClick={() => q.refetch()} />
            {users && (
              <Button
                variant="outline"
                disabled={q.isPending || !!q.error}
                onClick={() =>
                  setBanDraft({ filters: filter.map((f) => ({ ...f })), ids: [...selected] })
                }
              >
                批量封禁
              </Button>
            )}
            {users && (
              <Button
                variant="outline"
                disabled={q.isPending || !!q.error}
                onClick={() =>
                  setMailDraft({
                    filters: filter.map((f) => ({ ...f })),
                    summary:
                      (search ? '邮箱包含“' + search + '”；' : '邮箱不限；') +
                      (status === 'all'
                        ? '账号状态不限。'
                        : status === '1'
                          ? '仅封禁账号。'
                          : '仅正常账号。'),
                  })
                }
              >
                批量邮件
              </Button>
            )}
            {users && (
              <Button
                variant="outline"
                disabled={q.isPending || !!q.error}
                onClick={() =>
                  setExportDraft({
                    filters: filter.map((f) => ({ ...f })),
                    ids: [...selected],
                    summary:
                      (search ? '邮箱包含“' + search + '”；' : '邮箱不限；') +
                      (status === 'all'
                        ? '账号状态不限。'
                        : status === '1'
                          ? '仅封禁账号。'
                          : '仅正常账号。'),
                  })
                }
              >
                导出 CSV
              </Button>
            )}
            <Button onClick={() => setCreating(true)}>
              <Plus size={16} />
              {users ? '新增用户' : '创建订单'}
            </Button>
          </>
        }
      />
      {mailDraft && (
        <BulkMailDialog
          filters={mailDraft.filters}
          summary={mailDraft.summary}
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
        {users && selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b p-3 text-sm">
            <span>已选择 {selected.size} 位用户（跨页保留，最多500位）</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSelected(new Set())}
            >
              清空选择
            </Button>
          </div>
        )}
        <form className="toolbar" onSubmit={submit}>
          <SearchBox
            value={draft}
            onChange={setDraft}
            placeholder={users ? '搜索用户邮箱' : '搜索订单号'}
          />
          <Button type="submit" variant="outline">
            查询
          </Button>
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
          <NativeSelect
            label="排序"
            value={sort}
            onChange={(v) => {
              setSort(v)
              setPage(1)
            }}
            options={[
              ['new', '最新优先'],
              ['old', '最早优先'],
            ]}
          />
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !rows.length ? (
          <Empty filtered={!!search || status !== 'all'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {users && (
                  <TableHead>
                    <input
                      type="checkbox"
                      aria-label="选择当前页用户"
                      checked={!!rows.length && rows.every((r) => selected.has(Number(r.id)))}
                      onChange={(e) =>
                        setSelected((old) => {
                          const next = new Set(old)
                          for (const row of rows) {
                            if (e.target.checked && next.size < 500) next.add(Number(row.id))
                            else if (!e.target.checked) next.delete(Number(row.id))
                          }
                          return next
                        })
                      }
                    />
                  </TableHead>
                )}
                {(users
                  ? ['用户', '套餐', '状态', '已用 / 总流量', '余额（元）', '到期时间']
                  : ['订单号', '用户 ID', '套餐 / 周期', '金额（元）', '状态', '创建时间']
                ).map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={text(row.id ?? row.trade_no)}>
                  {users && (
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={'选择用户ID ' + row.id}
                        checked={selected.has(Number(row.id))}
                        disabled={!selected.has(Number(row.id)) && selected.size >= 500}
                        onChange={(e) =>
                          setSelected((old) => {
                            const next = new Set(old)
                            if (e.target.checked) next.add(Number(row.id))
                            else next.delete(Number(row.id))
                            return next
                          })
                        }
                      />
                    </TableCell>
                  )}
                  {users ? (
                    <>
                      <TableCell>
                        <span className="font-medium">{text(row.email)}</span>
                        <span className="cell-meta">ID {text(row.id)}</span>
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
                        <span className="cell-meta">总量 {traffic(row.transfer_enable)}</span>
                      </TableCell>
                      <TableCell className="tabular-nums">{money(row.balance, 'yuan')}</TableCell>
                      <TableCell>{row.expired_at ? date(row.expired_at) : '长期有效'}</TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className="font-mono text-xs">{text(row.trade_no)}</TableCell>
                      <TableCell>{text(row.user_id)}</TableCell>
                      <TableCell>
                        {isRecord(row.plan) ? text(row.plan.name) : '—'}
                        <span className="cell-meta">
                          {orderPeriods.find(([key]) => key === row.period)?.[1] ??
                            text(row.period)}
                        </span>
                      </TableCell>
                      <TableCell className="tabular-nums font-medium">
                        {money(row.total_amount, 'cent')}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {statuses[Number(row.status)] ?? text(row.status)}
                        </Badge>
                      </TableCell>
                      <TableCell>{date(row.created_at)}</TableCell>
                    </>
                  )}
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`查看${users ? '用户' : '订单'} ${users ? row.email : row.trade_no}`}
                      onClick={() => setDetailId(row.id)}
                    >
                      详情
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.error && (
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
      {detailId != null &&
        (users ? (
          <UserEditor
            id={detailId}
            onClose={() => setDetailId(null)}
            onChanged={() => q.refetch()}
          />
        ) : (
          <OrderDetail
            id={detailId}
            onClose={() => setDetailId(null)}
            onChanged={() => q.refetch()}
          />
        ))}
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
