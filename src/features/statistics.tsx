import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  defaultDays,
  dayRange,
  orderStatistics,
  trafficRanking,
  rankQuery,
  type OrderMetric,
} from '@/domain/statistics'
import { money, traffic, text } from '@/domain/format'
import { localDateTime } from '@/domain/forms'
import { Refresh, ErrorBox, Loading, Empty, Pager, NativeSelect } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { PageLayout, PageActions } from '@/components/page-layout'
import { MetricTrend } from '@/components/metric-trend'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="py-0">
      <CardContent className="metric">
        <span>{label}</span>
        <strong className="block break-all">{value}</strong>
        {hint && <p>{hint}</p>}
      </CardContent>
    </Card>
  )
}
const metrics: [string, string][] = [
  ['paid_total', '收款金额'],
  ['commission_total', '已发佣金'],
  ['paid_count', '收款笔数'],
  ['commission_count', '佣金笔数'],
]
function DailyStats() {
  const { api } = useSession(),
    [range, setRange] = useState(defaultDays),
    [draft, setDraft] = useState(range),
    [error, setError] = useState<unknown>(null),
    [measure, setMeasure] = useState<OrderMetric>('paid_total'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(10),
    q = useQuery({
      queryKey: ['order-statistics', range],
      queryFn: ({ signal }) => orderStatistics(api, range, signal),
    }),
    s = q.data?.summary ?? {},
    rows = q.data?.rows ?? [],
    values = rows.map((r) => r[measure]),
    amount = measure.endsWith('total')
  useEffect(() => {
    setPage(1)
  }, [range])
  useEffect(() => {
    if (q.data && !q.isError)
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(q.data.rows.length / size))))
  }, [q.data, q.isError, size])
  return (
    <>
      <PageActions>
        <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
      </PageActions>
      <form
        className="grid grid-cols-2 items-end gap-3 rounded-lg border p-4"
        onSubmit={(e) => {
          e.preventDefault()
          try {
            dayRange(draft.start, draft.end)
            setError(null)
            setRange({ ...draft })
            setPage(1)
          } catch (e) {
            setError(e)
          }
        }}
      >
        <label className="grid min-w-0 gap-2 text-sm">
          开始日期
          <Input
            type="date"
            aria-label="财务开始日期"
            value={draft.start}
            onChange={(e) => setDraft({ ...draft, start: e.target.value })}
          />
        </label>
        <label className="grid min-w-0 gap-2 text-sm">
          结束日期
          <Input
            type="date"
            aria-label="财务结束日期"
            value={draft.end}
            onChange={(e) => setDraft({ ...draft, end: e.target.value })}
          />
        </label>
        <Button
          className="col-span-2 justify-self-end"
          variant="outline"
          type="submit"
          disabled={q.isFetching}
        >
          查询
        </Button>
      </form>
      <p className="my-4 text-sm text-muted-foreground">
        统计区间：{range.start} 至 {range.end}
      </p>
      {error !== null && <ErrorBox error={error} />}
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <div className="metric-grid">
            <StatCard label="区间收款金额" value={'¥' + money(s.paid_total, 'cent')} />
            <StatCard label="区间收款笔数" value={text(s.paid_count)} />
            <StatCard label="区间已发佣金" value={'¥' + money(s.commission_total, 'cent')} />
            <StatCard label="区间佣金笔数" value={text(s.commission_count)} />
          </div>
          <div className="my-4 flex flex-wrap gap-5 rounded-lg border p-4 text-sm">
            <span>平均收款：{money(s.avg_paid_amount, 'cent')} 元</span>
            <span>平均佣金：{money(s.avg_commission_amount, 'cent')} 元</span>
            <span>佣金/收款：{s.commission_rate == null ? '—' : s.commission_rate + '%'}</span>
          </div>
          <section className="mb-5 rounded-lg border p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">每日趋势 · {amount ? '金额' : '笔数'}</h2>
              <NativeSelect
                label="趋势指标"
                value={measure}
                onChange={(v) => setMeasure(v as OrderMetric)}
                options={metrics}
              />
            </div>
            {!rows.length ? (
              <Empty />
            ) : (
              <>
                <MetricTrend dates={rows.map((r) => r.date)} values={values} amount={amount} />
              </>
            )}
          </section>
          <section className="data-panel">
            {!rows.length ? (
              <Empty />
            ) : (
              <Table columns={['text', 'number', 'metric', 'number', 'metric', 'number', 'number']}>
                <TableHeader>
                  <TableRow>
                    {[
                      '日期',
                      '收款金额（元）',
                      '收款笔数',
                      '已发佣金（元）',
                      '佣金笔数',
                      '平均收款（元）',
                      '平均佣金（元）',
                    ].map((l) => (
                      <TableHead key={l}>{l}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice((page - 1) * size, page * size).map((r) => (
                    <TableRow key={r.date}>
                      <TableCell>{r.date}</TableCell>
                      <TableCell>{money(r.paid_total, 'cent')}</TableCell>
                      <TableCell>{r.paid_count}</TableCell>
                      <TableCell>{money(r.commission_total, 'cent')}</TableCell>
                      <TableCell>{r.commission_count}</TableCell>
                      <TableCell>{money(r.avg_order_amount, 'cent')}</TableCell>
                      <TableCell>{money(r.avg_commission_amount, 'cent')}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <Pager
              page={page}
              size={size}
              total={rows.length}
              onPage={setPage}
              onSize={(n) => {
                setSize(n)
                setPage(1)
              }}
            />
          </section>
        </>
      )}
    </>
  )
}
function Ranking() {
  const { api } = useSession(),
    [filter, setFilter] = useState(() => ({
      type: 'node' as 'user' | 'node',
      start: localDateTime(Math.floor(Date.now() / 1000) - 7 * 86400),
      end: localDateTime(Math.floor(Date.now() / 1000)),
    })),
    [draft, setDraft] = useState(filter),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['traffic-ranking', filter],
      queryFn: ({ signal }) => trafficRanking(api, filter.type, filter.start, filter.end, signal),
    })
  return (
    <>
      <PageActions>
        <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
      </PageActions>
      <form
        className="grid items-end gap-3 rounded-lg border p-4 sm:grid-cols-2 xl:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault()
          try {
            rankQuery(draft.type, draft.start, draft.end)
            setError(null)
            setFilter({ ...draft })
          } catch (e) {
            setError(e)
          }
        }}
      >
        <div className="grid gap-2 text-sm [&_select]:w-full">
          <span>排行对象</span>
          <NativeSelect
            label="排行对象"
            value={draft.type}
            onChange={(v) => setDraft({ ...draft, type: v as 'user' | 'node' })}
            options={[
              ['node', '节点'],
              ['user', '用户'],
            ]}
          />
        </div>
        <label className="grid min-w-0 gap-2 text-sm">
          开始时间
          <Input
            type="datetime-local"
            aria-label="排行开始时间"
            value={draft.start}
            onChange={(e) => setDraft({ ...draft, start: e.target.value })}
          />
        </label>
        <label className="grid min-w-0 gap-2 text-sm">
          结束时间
          <Input
            type="datetime-local"
            aria-label="排行结束时间"
            value={draft.end}
            onChange={(e) => setDraft({ ...draft, end: e.target.value })}
          />
        </label>
        <Button
          className="justify-self-end"
          variant="outline"
          type="submit"
          disabled={q.isFetching}
        >
          查询
        </Button>
      </form>
      <p className="my-4 text-sm text-muted-foreground">前10名 · 对比上一等长区间</p>
      {error !== null && <ErrorBox error={error} />}
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.length ? (
          <Empty />
        ) : (
          <Table columns={['metric', 'text', 'metric', 'metric', 'metric']}>
            <TableHeader>
              <TableRow>
                {[
                  '名次',
                  filter.type === 'user' ? '用户邮箱' : '节点名称',
                  '区间流量',
                  '上期流量',
                  '变化',
                ].map((l) => (
                  <TableHead key={l}>{l}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell>{i + 1}</TableCell>
                  <TableCell>{r.name}</TableCell>
                  <TableCell>{traffic(r.value)}</TableCell>
                  <TableCell>{traffic(r.previousValue)}</TableCell>
                  <TableCell>
                    {r.change == null ? '—' : `${r.change > 0 ? '+' : ''}${r.change}%`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  )
}
export function RevenueStatistics() {
  return (
    <PageLayout title="收入统计" description="">
      <DailyStats />
    </PageLayout>
  )
}

export function TrafficStatistics() {
  return (
    <PageLayout title="流量统计" description="">
      <Ranking />
    </PageLayout>
  )
}
