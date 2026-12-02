import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { isRecord } from '@/api/client'
import {
  defaultDays,
  dayRange,
  orderStatistics,
  statisticsOverview,
  trafficRanking,
  rankQuery,
  type OrderMetric,
} from '@/domain/statistics'
import { money, traffic, text } from '@/domain/format'
import { localDateTime } from '@/domain/forms'
import {
  PageTitle,
  Refresh,
  ErrorBox,
  Loading,
  Empty,
  Pager,
  NativeSelect,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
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
    max = Math.max(1, ...values),
    amount = measure.endsWith('total')
  useEffect(() => {
    setPage(1)
  }, [range])
  return (
    <>
      <form
        className="toolbar rounded-lg border"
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
        <Input
          className="max-w-60"
          type="date"
          aria-label="财务开始日期"
          value={draft.start}
          onChange={(e) => setDraft({ ...draft, start: e.target.value })}
        />
        <Input
          className="max-w-60"
          type="date"
          aria-label="财务结束日期"
          value={draft.end}
          onChange={(e) => setDraft({ ...draft, end: e.target.value })}
        />
        <Button type="submit" disabled={q.isFetching}>
          查询财务
        </Button>
        <Refresh busy={q.isFetching} onClick={() => void q.refetch()} />
      </form>
      <p className="my-4 text-sm text-muted-foreground">
        按后端时区的自然日，含结束日期。金额以站点主货币单位显示；来自每日汇总快照，可能落后于实时订单。不补造缺失日期。
      </p>
      {error !== null && <ErrorBox error={error} />}
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <div className="metric-grid">
            <StatCard label="区间收款金额" value={money(s.paid_total, 'cent')} />
            <StatCard label="区间收款笔数" value={text(s.paid_count)} />
            <StatCard label="区间已发佣金" value={money(s.commission_total, 'cent')} />
            <StatCard label="区间佣金笔数" value={text(s.commission_count)} />
          </div>
          <div className="my-4 flex flex-wrap gap-5 rounded-lg border p-4 text-sm">
            <span>平均收款：{money(s.avg_paid_amount, 'cent')}</span>
            <span>平均佣金：{money(s.avg_commission_amount, 'cent')}</span>
            <span>佣金/收款：{s.commission_rate == null ? '—' : s.commission_rate + '%'}</span>
            <span>
              已应用：{range.start} 至 {range.end}
            </span>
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
                <svg
                  viewBox="0 0 800 180"
                  role="img"
                  aria-label="每日统计趋势，精确数值见下方表格"
                  className="h-44 w-full"
                >
                  <line x1="8" y1="168" x2="792" y2="168" stroke="currentColor" opacity=".2" />
                  <polyline
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    points={values
                      .map(
                        (v, i) =>
                          `${rows.length === 1 ? 400 : 8 + (i * 784) / (rows.length - 1)},${168 - (v / max) * 150}`,
                      )
                      .join(' ')}
                  />
                  {values.length === 1 && (
                    <circle cx="400" cy={168 - (values[0] / max) * 150} r="3" fill="currentColor" />
                  )}
                </svg>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{rows[0]?.date}</span>
                  <span>{rows.at(-1)?.date}</span>
                </div>
              </>
            )}
          </section>
          <section className="data-panel">
            {!rows.length ? (
              <Empty />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      '日期',
                      '收款金额',
                      '收款笔数',
                      '已发佣金',
                      '佣金笔数',
                      '平均收款',
                      '平均佣金',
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
          <p className="mt-3 text-sm text-muted-foreground">
            表格在已返回记录中分页，上方汇总覆盖整个查询区间。
          </p>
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
      <form
        className="toolbar rounded-lg border"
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
        <NativeSelect
          label="排行对象"
          value={draft.type}
          onChange={(v) => setDraft({ ...draft, type: v as 'user' | 'node' })}
          options={[
            ['node', '节点'],
            ['user', '用户'],
          ]}
        />
        <Input
          className="max-w-60"
          type="datetime-local"
          aria-label="排行开始时间"
          value={draft.start}
          onChange={(e) => setDraft({ ...draft, start: e.target.value })}
        />
        <Input
          className="max-w-60"
          type="datetime-local"
          aria-label="排行结束时间"
          value={draft.end}
          onChange={(e) => setDraft({ ...draft, end: e.target.value })}
        />
        <Button type="submit" disabled={q.isFetching}>
          查询排行
        </Button>
        <Refresh busy={q.isFetching} onClick={() => void q.refetch()} />
      </form>
      <p className="my-4 text-sm text-muted-foreground">
        时间按浏览器时区转换。后端最多返回前10名；对比上一个等长区间。上期为0时增长率无基数，显示“—”；用户名邮箱已遮蔽。
      </p>
      <p className="mb-4 text-sm">
        已应用：{filter.type === 'node' ? '节点' : '用户'} · {filter.start.replace('T', ' ')} 至{' '}
        {filter.end.replace('T', ' ')}
      </p>
      {error !== null && <ErrorBox error={error} />}
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['名次', 'ID / 名称', '区间流量', '上期流量', '变化'].map((l) => (
                  <TableHead key={l}>{l}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell>{i + 1}</TableCell>
                  <TableCell>
                    <p>#{r.id}</p>
                    <p className="text-xs text-muted-foreground">{r.name}</p>
                  </TableCell>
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
function Overview() {
  const { api } = useSession(),
    q = useQuery({
      queryKey: ['detailed-overview'],
      queryFn: ({ signal }) => statisticsOverview(api, signal),
    }),
    d = q.data ?? {}
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Refresh busy={q.isFetching} onClick={() => void q.refetch()} />
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <div className="metric-grid">
            {[
              ['今日收入', 'todayIncome'],
              ['本月收入', 'currentMonthIncome'],
              ['上月收入', 'lastMonthIncome'],
              ['本月佣金发放', 'currentMonthCommissionPayout'],
              ['上月佣金发放', 'lastMonthCommissionPayout'],
            ].map(([label, key]) => (
              <StatCard key={key} label={label} value={money(d[key], 'cent')} />
            ))}
            {[
              ['本月新增用户', 'currentMonthNewUsers'],
              ['总用户', 'totalUsers'],
              ['未过期/无期限用户', 'activeUsers'],
              ['在线用户', 'onlineUsers'],
              ['在线设备', 'onlineDevices'],
              ['在线节点', 'onlineNodes'],
              ['待处理佣金订单', 'commissionPendingTotal'],
            ].map(([label, key]) => (
              <StatCard key={key} label={label} value={text(d[key])} />
            ))}
          </div>
          <section className="data-panel mt-5">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>流量区间</TableHead>
                  <TableHead>上传</TableHead>
                  <TableHead>下载</TableHead>
                  <TableHead>合计</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[
                  ['今日', 'todayTraffic'],
                  ['本月', 'monthTraffic'],
                  ['全部记录', 'totalTraffic'],
                ].map(([label, key]) => {
                  const t = isRecord(d[key]) ? d[key] : {}
                  return (
                    <TableRow key={key}>
                      <TableCell>{label}</TableCell>
                      <TableCell>{traffic(t.upload)}</TableCell>
                      <TableCell>{traffic(t.download)}</TableCell>
                      <TableCell>{traffic(t.total)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </section>
          <p className="mt-4 text-sm text-muted-foreground">
            固定今日/本月/上月口径，以后端时区和查询时间为准，不随其他标签的日期筛选变化。收入按订单创建时间且排除待支付/取消；未过期用户统计未额外排除封禁账号。
          </p>
        </>
      )}
    </>
  )
}
export function Statistics() {
  const [tab, setTab] = useState('daily')
  return (
    <>
      <PageTitle
        title="详细统计"
        description="查看每日收款、已发佣金、用户与节点流量排行，以及固定区间概况。"
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-5">
          <TabsTrigger value="daily">收款与佣金</TabsTrigger>
          <TabsTrigger value="ranking">流量排行</TabsTrigger>
          <TabsTrigger value="overview">统计概况</TabsTrigger>
          <TabsTrigger value="records">历史记录</TabsTrigger>
        </TabsList>
        <TabsContent value="daily">
          <DailyStats />
        </TabsContent>
        <TabsContent value="ranking">
          <Ranking />
        </TabsContent>
        <TabsContent value="overview">
          <Overview />
        </TabsContent>
        <TabsContent value="records">
          <section className="rounded-lg border p-5" aria-label="历史统计记录">
            <h2 className="font-semibold">历史统计记录尚未启用</h2>
            <p className="my-4 text-sm text-muted-foreground">
              参考后端的历史记录接口尚未提供可靠的日期范围。此处暂不读取，避免把范围不明确的数据当作完整统计。
            </p>
            <p className="mb-4 text-sm">
              收款与佣金可继续按日期查询；新增用户数量可在统计概况查看。
            </p>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" onClick={() => setTab('daily')}>
                查看收款与佣金
              </Button>
              <Button variant="outline" onClick={() => setTab('overview')}>
                查看统计概况
              </Button>
            </div>
          </section>
        </TabsContent>
      </Tabs>
    </>
  )
}
