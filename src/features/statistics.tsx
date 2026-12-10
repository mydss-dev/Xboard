import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import * as Popover from '@radix-ui/react-popover'
import { ChevronDown } from 'lucide-react'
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
const rangePresets = [
  [7, '近 7 天'],
  [15, '近 15 天'],
  [30, '近 30 天'],
] as const
type RangePreset = (typeof rangePresets)[number][0] | 'custom'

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
  defaultPreset: 7 | 30
  range: StatisticsRange
  recent: (days: number) => StatisticsRange
  apply: (range: StatisticsRange) => void
  children?: ReactNode
}) {
  const [preset, setPreset] = useState<RangePreset>(defaultPreset)
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState(false)
  const [draft, setDraft] = useState<StatisticsRange>({ start: '', end: '' })
  const [error, setError] = useState('')
  const fields = inputType === 'date' ? ['开始日期', '结束日期'] : ['开始时间', '结束时间']
  const currentLabel =
    preset === 'custom' ? '自定义' : rangePresets.find(([days]) => days === preset)?.[1]
  const currentRange = `${range.start.replace('T', ' ')} 至 ${range.end.replace('T', ' ')}`

  function updateDraft(key: keyof StatisticsRange, value: string) {
    const next = { ...draft, [key]: value }
    setDraft(next)
    setError('')
    if (!next.start || !next.end) return
    try {
      apply(next)
      setPreset('custom')
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '日期区间无效')
    }
  }

  return (
    <PageActions>
      {children}
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setCustom(false)
            setDraft({ start: '', end: '' })
            setError('')
          }
          setOpen(next)
        }}
      >
        <Popover.Trigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`统计范围：${currentLabel}`}
            title={currentRange}
          >
            {currentLabel}
            <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={6}
            collisionPadding={12}
            aria-label="统计范围"
            className="z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-lg border bg-popover p-3 text-popover-foreground shadow-md"
          >
            {custom ? (
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">自定义区间</h2>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setCustom(false)}>
                    返回
                  </Button>
                </div>
                {(['start', 'end'] as const).map((key, index) => (
                  <label key={key} className="grid min-w-0 gap-1.5 text-sm">
                    {fields[index]}
                    <Input
                      type={inputType}
                      aria-label={label + fields[index]}
                      autoFocus={index === 0}
                      className="min-h-11 w-full md:min-h-0"
                      value={draft[key]}
                      onChange={(e) => updateDraft(key, e.target.value)}
                    />
                  </label>
                ))}
                {error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">选完起止时间后自动刷新</p>
                )}
              </div>
            ) : (
              <>
                <p className="px-2 py-1 text-xs text-muted-foreground">{currentRange}</p>
                {rangePresets.map(([days, name]) => (
                  <Button
                    key={days}
                    type="button"
                    variant={preset === days ? 'secondary' : 'ghost'}
                    aria-pressed={preset === days}
                    className="w-full justify-start max-sm:min-h-11"
                    onClick={() => {
                      apply(recent(days))
                      setPreset(days)
                      setOpen(false)
                    }}
                  >
                    {name}
                  </Button>
                ))}
                <Button
                  type="button"
                  variant={preset === 'custom' ? 'secondary' : 'ghost'}
                  aria-pressed={preset === 'custom'}
                  className="w-full justify-start max-sm:min-h-11"
                  onClick={() => {
                    setDraft({ start: '', end: '' })
                    setError('')
                    setCustom(true)
                  }}
                >
                  自定义
                </Button>
              </>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </PageActions>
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
function revenueCardHint(count: unknown, average: unknown, label: string) {
  const formatted = money(average, 'cent')
  return `${text(count)} 笔${label} · 平均每笔 ${count && formatted !== '—' ? '¥' + formatted : '—'}`
}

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
        defaultPreset={30}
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
              hint={revenueCardHint(s.paid_count, s.avg_paid_amount, '收款')}
            />
            <StatCard
              label="已发佣金"
              value={'¥' + money(s.commission_total, 'cent')}
              hint={revenueCardHint(s.commission_count, s.avg_commission_amount, '佣金')}
            />
          </div>
          <section className="data-panel mb-4 p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">每日趋势 · {amount ? '金额' : '笔数'}</h2>
              <NativeSelect
                label="趋势指标"
                value={measure}
                onChange={(v) => setMeasure(v as OrderMetric)}
                options={metrics}
              />
            </div>
            <MetricTrend
              dates={rows.map((row) => row.date)}
              values={values}
              amount={amount}
              range={range}
            />
            {!lastDay ? (
              <p className="mt-2 text-xs text-muted-foreground">该区间暂无每日统计记录</p>
            ) : rows.length < (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1 ? (
              <p className="mt-2 text-xs text-muted-foreground">未返回记录的日期留空，不计为 0。</p>
            ) : null}
          </section>
          <section className="data-panel">
            <div className="toolbar">
              <h2 className="font-semibold">每日明细</h2>
            </div>
            {!rows.length ? (
              <Empty />
            ) : (
              <Table columns={['text', 'number']} className="min-w-0">
                <TableHeader>
                  <TableRow>
                    <TableHead>日期</TableHead>
                    <TableHead>收款金额（元）</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice((page - 1) * size, page * size).map((r) => (
                    <TableRow key={r.date}>
                      <TableCell>{r.date}</TableCell>
                      <TableCell>{money(r.paid_total, 'cent')}</TableCell>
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
        defaultPreset={7}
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
