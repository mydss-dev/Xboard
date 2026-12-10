import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  recentDays,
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
type StatisticsRange = { start: string; end: string }

function recentTrafficDays(days: number): StatisticsRange {
  const now = Math.floor(Date.now() / 1000)
  return { start: localDateTime(now - days * 86400), end: localDateTime(now) }
}

function StatisticsRangeToolbar({
  label,
  inputType,
  defaultPreset,
  range,
  recent,
  apply,
  children,
}: {
  label: string
  inputType: 'date' | 'datetime-local'
  defaultPreset: '7' | '30'
  range: StatisticsRange
  recent: (days: number) => StatisticsRange
  apply: (range: StatisticsRange) => void
  children?: ReactNode
}) {
  const [preset, setPreset] = useState<string>(defaultPreset)
  const [draft, setDraft] = useState(range)
  const [error, setError] = useState<unknown>(null)
  const fields = inputType === 'date' ? ['开始日期', '结束日期'] : ['开始时间', '结束时间']
  const format = (v: string) => v.replace('T', ' ')
  return (
    <>
      <PageActions>
        {children}
        <NativeSelect
          label="统计范围"
          value={preset}
          onChange={(value) => {
            setPreset(value)
            setError(null)
            if (value === 'custom') setDraft(range)
            else apply(recent(Number(value)))
          }}
          options={[
            ['7', '近 7 天'],
            ['15', '近 15 天'],
            ['30', '近 30 天'],
            ['custom', '自定义'],
          ]}
        />
      </PageActions>
      {preset === 'custom' && (
        <form
          className="toolbar data-panel mb-4"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              apply({ ...draft })
              setError(null)
            } catch (err) {
              setError(err)
            }
          }}
        >
          {(['start', 'end'] as const).map((key, index) => (
            <label
              key={key}
              className="grid w-56 max-w-full min-w-0 gap-2 text-sm max-sm:col-span-full max-sm:w-full"
            >
              {fields[index]}
              <Input
                type={inputType}
                aria-label={label + fields[index]}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <Button className="max-sm:col-span-full" variant="outline" type="submit">
            查询
          </Button>
          <p
            className="self-center text-xs text-muted-foreground max-sm:col-span-full"
            role="status"
          >
            当前区间：{format(range.start)} 至 {format(range.end)}
          </p>
        </form>
      )}
      {error !== null && <ErrorBox error={error} />}
    </>
  )
}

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
    [range, setRange] = useState(() => recentDays(30)),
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
    lastDay = rows.at(-1)?.date,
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
      <StatisticsRangeToolbar
        label="财务"
        inputType="date"
        defaultPreset="30"
        range={range}
        recent={recentDays}
        apply={(next) => {
          dayRange(next.start, next.end)
          setRange(next)
          setPage(1)
        }}
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            <StatCard
              label="收款金额"
              value={'¥' + money(s.paid_total, 'cent')}
              hint={text(s.paid_count) + ' 笔收款'}
            />
            <StatCard
              label="已发佣金"
              value={'¥' + money(s.commission_total, 'cent')}
              hint={text(s.commission_count) + ' 笔佣金'}
            />
          </div>
          <section className="data-panel">
            <div className="toolbar">
              <h2 className="font-semibold">每日明细</h2>
            </div>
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
          <section className="data-panel mt-4 p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">每日趋势 · {amount ? '金额' : '笔数'}</h2>
              <NativeSelect
                label="趋势指标"
                value={measure}
                onChange={(v) => setMeasure(v as OrderMetric)}
                options={metrics}
              />
            </div>
            {!lastDay ? (
              <p className="text-sm text-muted-foreground">该区间暂无每日统计记录</p>
            ) : (
              <>
                {values.length === 1 && values[0] !== 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {lastDay} · {metrics.find(([key]) => key === measure)?.[1]}：
                    {amount ? '¥' + money(values[0], 'cent') : values[0] + ' 笔'}
                  </p>
                ) : values.some((value) => value !== 0) ? (
                  <MetricTrend dates={rows.map((r) => r.date)} values={values} amount={amount} />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    已有记录的日期，{metrics.find(([key]) => key === measure)?.[1]}均为{' '}
                    {amount ? '¥0.00' : '0 笔'}。
                  </p>
                )}
                {lastDay !== range.end && (
                  <p className="mt-2 text-xs text-muted-foreground">每日统计记录截至 {lastDay}</p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </>
  )
}
function Ranking() {
  const { api } = useSession(),
    [type, setType] = useState<'user' | 'node'>('node'),
    [range, setRange] = useState(() => recentTrafficDays(7)),
    q = useQuery({
      queryKey: ['traffic-ranking', type, range],
      queryFn: ({ signal }) => trafficRanking(api, type, range.start, range.end, signal),
    }),
    rows = q.data ?? [],
    currentTotal = rows.reduce((sum, row) => sum + row.value, 0),
    previousTotal = rows.reduce((sum, row) => sum + row.previousValue, 0)
  return (
    <>
      <PageActions>
        <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
      </PageActions>
      <StatisticsRangeToolbar
        label="排行"
        inputType="datetime-local"
        defaultPreset="7"
        range={range}
        recent={recentTrafficDays}
        apply={(next) => {
          rankQuery(type, next.start, next.end)
          setRange(next)
        }}
      >
        <NativeSelect
          label="排行对象"
          value={type}
          onChange={(value) => setType(value as 'user' | 'node')}
          options={[
            ['node', '节点排行'],
            ['user', '用户排行'],
          ]}
        />
      </StatisticsRangeToolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          {rows.length > 0 && (
            <div className="my-4 grid gap-4 sm:grid-cols-2">
              <StatCard
                label="本期榜内流量"
                value={traffic(currentTotal)}
                hint={`共 ${rows.length} ${type === 'user' ? '位用户' : '个节点'}`}
              />
              <StatCard
                label="上期榜内流量"
                value={traffic(previousTotal)}
                hint="同一批对象，上一等长区间"
              />
            </div>
          )}
          <section className="data-panel mt-4">
            <div className="toolbar flex-wrap">
              <h2 className="font-semibold">{type === 'user' ? '用户排行' : '节点排行'}</h2>
              <p className="text-xs text-muted-foreground">前 10 名 · 按本期流量</p>
            </div>
            {!rows.length ? (
              <Empty />
            ) : (
              <Table columns={['metric', 'text', 'metric', 'metric', 'metric']}>
                <TableHeader>
                  <TableRow>
                    {[
                      '名次',
                      type === 'user' ? '用户邮箱' : '节点名称',
                      '区间流量',
                      '上期流量',
                      '变化',
                    ].map((label) => (
                      <TableHead key={label}>{label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, i) => (
                    <TableRow key={row.id}>
                      <TableCell>{i + 1}</TableCell>
                      <TableCell>{row.name}</TableCell>
                      <TableCell>{traffic(row.value)}</TableCell>
                      <TableCell>{traffic(row.previousValue)}</TableCell>
                      <TableCell>
                        {row.change == null ? '—' : `${row.change > 0 ? '+' : ''}${row.change}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        </>
      )}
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
