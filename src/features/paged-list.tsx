import { useState, type FormEvent } from 'react'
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
import { date, money, traffic, text } from '@/domain/format'
const statuses = ['待支付', '开通中', '已取消', '已完成', '已折抵']
export function PagedList({ resource }: { resource: 'user' | 'order' }) {
  const { api } = useSession()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('new')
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
  })
  const rows = q.data?.data ?? []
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
        actions={<Refresh busy={q.isFetching} onClick={() => q.refetch()} />}
      />
      <section className="data-panel">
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
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {(users
                  ? ['用户', '套餐', '状态', '已用 / 总流量', '余额（元）', '到期时间']
                  : ['订单号', '用户 ID', '套餐 / 周期', '金额（元）', '状态', '创建时间']
                ).map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={text(row.id ?? row.trade_no)}>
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
                        <span className="cell-meta">{text(row.period)}</span>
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
    </>
  )
}
