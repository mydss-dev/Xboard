import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useSession } from '@/app/session'
import { isRecord } from '@/api/client'
import { PageTitle, ErrorBox, Loading, Refresh, NativeSelect, Empty } from '@/components/common'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MetricTrend } from '@/components/metric-trend'
import {
  defaultDays,
  recentDays,
  dayRange,
  orderStatistics,
  statisticsOverview,
  type OrderMetric,
} from '@/domain/statistics'
import { money, traffic, text } from '@/domain/format'
export function Dashboard() {
  const { api } = useSession(),
    [range, setRange] = useState(defaultDays),
    [draft, setDraft] = useState(range),
    [preset, setPreset] = useState('30'),
    [error, setError] = useState<unknown>(null),
    [measure, setMeasure] = useState<OrderMetric>('paid_total')
  const q = useQuery({
      queryKey: ['overview'],
      queryFn: ({ signal }) => statisticsOverview(api, signal),
    }),
    chart = useQuery({
      queryKey: ['income', range],
      queryFn: ({ signal }) => orderStatistics(api, range, signal),
    })
  const d = q.data ?? {},
    days = chart.data?.rows ?? [],
    summary = chart.data?.summary ?? {},
    t = isRecord(d.monthTraffic) ? d.monthTraffic : {},
    today = isRecord(d.todayTraffic) ? d.todayTraffic : {}
  return (
    <>
      <PageTitle
        title="仪表盘"
        description=""
        actions={
          <Refresh
            errors={[q.error, chart.error]}
            busy={q.isFetching || chart.isFetching}
            onClick={() => {
              void q.refetch()
              void chart.refetch()
            }}
          />
        }
      />
      {q.isPending ? (
        <Loading shape="metrics" count={8} />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <div className="metric-grid">
          {[
            [
              '今日收入',
              '¥' + money(d.todayIncome, 'cent'),
              d.dayIncomeGrowth == null ? undefined : '较昨日 ' + text(d.dayIncomeGrowth) + '%',
            ],
            [
              '本月收入',
              '¥' + money(d.currentMonthIncome, 'cent'),
              d.monthIncomeGrowth == null ? undefined : '较上月 ' + text(d.monthIncomeGrowth) + '%',
            ],
            ['待处理工单', text(d.ticketPendingTotal)],
            ['待处理佣金订单', text(d.commissionPendingTotal) + ' 笔'],
            [
              '本月新增用户',
              text(d.currentMonthNewUsers),
              d.userGrowth == null ? undefined : '较上月 ' + text(d.userGrowth) + '%',
            ],
            ['总用户', text(d.totalUsers), '未到期 ' + text(d.activeUsers)],
            ['本月上传', traffic(t.upload), '今日 ' + traffic(today.upload)],
            ['本月下载', traffic(t.download), '今日 ' + traffic(today.download)],
          ].map(([label, value, hint]) => (
            <Card key={label} className="py-0">
              <CardContent className="metric">
                <span>{label}</span>
                <strong className="block break-all">{value}</strong>
                {hint && <p>{hint}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <div className="dashboard-grid">
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>收入概览</CardTitle>
            <NativeSelect
              label="收入统计范围"
              value={preset}
              onChange={(value) => {
                setPreset(value)
                if (value !== 'custom') {
                  const next = recentDays(Number(value))
                  setDraft(next)
                  setRange(next)
                  setError(null)
                }
              }}
              options={[
                ['7', '最近7天'],
                ['30', '最近30天'],
                ['90', '最近90天'],
                ['180', '最近180天'],
                ['365', '最近一年'],
                ['custom', '自定义范围'],
              ]}
            />
          </CardHeader>
          <CardContent>
            {preset === 'custom' && (
              <form
                className="grid grid-cols-2 items-end gap-3 mb-5"
                onSubmit={(e) => {
                  e.preventDefault()
                  try {
                    dayRange(draft.start, draft.end)
                    setError(null)
                    setRange({ ...draft })
                  } catch (e) {
                    setError(e)
                  }
                }}
              >
                <label className="grid min-w-0 gap-2 text-sm">
                  开始日期
                  <Input
                    type="date"
                    aria-label="收入开始日期"
                    value={draft.start}
                    onChange={(e) => {
                      setPreset('custom')
                      setDraft({ ...draft, start: e.target.value })
                    }}
                  />
                </label>
                <label className="grid min-w-0 gap-2 text-sm">
                  结束日期
                  <Input
                    type="date"
                    aria-label="收入结束日期"
                    value={draft.end}
                    onChange={(e) => {
                      setPreset('custom')
                      setDraft({ ...draft, end: e.target.value })
                    }}
                  />
                </label>
                <Button
                  type="submit"
                  variant="outline"
                  className="col-span-2 justify-self-end"
                  disabled={chart.isFetching}
                >
                  查询
                </Button>
              </form>
            )}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <NativeSelect
                label="收入趋势指标"
                value={measure}
                onChange={(value) => setMeasure(value as OrderMetric)}
                options={[
                  ['paid_total', '收款金额'],
                  ['commission_total', '已发佣金'],
                  ['paid_count', '收款笔数'],
                  ['commission_count', '佣金笔数'],
                ]}
              />
              <span className="text-xs text-muted-foreground">
                {range.start} 至 {range.end}
              </span>
            </div>
            {error != null && <ErrorBox error={error} />}
            {chart.isPending ? (
              <Loading shape="chart" />
            ) : chart.isError ? (
              <ErrorBox error={chart.error} retry={() => chart.refetch()} />
            ) : (
              <>
                <dl className="detail-grid mb-4">
                  <div>
                    <dt>区间收款</dt>
                    <dd>
                      {money(summary.paid_total, 'cent')} 元 · {text(summary.paid_count)} 笔
                    </dd>
                  </div>
                  <div>
                    <dt>区间已发佣金</dt>
                    <dd>
                      {money(summary.commission_total, 'cent')} 元 ·{' '}
                      {text(summary.commission_count)} 笔
                    </dd>
                  </div>
                </dl>
                {days.length ? (
                  <MetricTrend
                    dates={days.map((r) => r.date)}
                    values={days.map((r) => r[measure])}
                    amount={measure.endsWith('total')}
                  />
                ) : (
                  <Empty />
                )}
              </>
            )}
            <Link
              to="/statistics/revenue"
              className="mt-4 inline-block text-sm underline underline-offset-4"
            >
              查看收入统计
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>实时状态</CardTitle>
          </CardHeader>
          <CardContent>
            {q.isPending ? (
              <Loading shape="details" count={4} />
            ) : q.isError ? (
              <ErrorBox error={q.error} />
            ) : (
              <dl className="grid gap-5 text-sm">
                {[
                  ['在线用户', text(d.onlineUsers)],
                  ['在线设备', text(d.onlineDevices)],
                  ['在线节点', text(d.onlineNodes)],
                  ['今日流量', traffic(today.total)],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="mt-6 grid gap-3 border-t pt-5">
              <Link to="/statistics/traffic" className="text-sm underline underline-offset-4">
                查看流量统计
              </Link>
              <Link to="/nodes" className="text-sm underline underline-offset-4">
                查看节点状态
              </Link>
              <Link to="/system" className="text-sm underline underline-offset-4">
                查看队列运行状态
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
