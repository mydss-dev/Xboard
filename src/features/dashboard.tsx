import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CircleDollarSign, Users, Network, Ticket, Activity, Monitor, Wallet } from 'lucide-react'
import { useSession } from '@/app/session'
import { isRecord, records } from '@/api/client'
import { PageTitle, ErrorBox, Loading, Refresh } from '@/components/common'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { money, traffic, text } from '@/domain/format'
export function Dashboard() {
  const { api } = useSession()
  const q = useQuery({
    queryKey: ['overview'],
    queryFn: ({ signal }) => api.admin('stat/getOverride', undefined, { signal }),
  })
  const chart = useQuery({
    queryKey: ['income'],
    queryFn: ({ signal }) => api.admin('stat/getOrder', undefined, { signal }),
  })
  const d = isRecord(q.data) ? q.data : {}
  const days = isRecord(chart.data) ? records(chart.data.list) : []
  const max = Math.max(1, ...days.map((r) => Number(r.paid_total)))
  return (
    <>
      <PageTitle
        title="概览"
        description="账户、收入和基础设施的当前状况。"
        actions={
          <Refresh
            busy={q.isFetching || chart.isFetching}
            onClick={() => {
              q.refetch()
              chart.refetch()
            }}
          />
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <div className="metric-grid">
            {[
              ['本月收入', money(d.month_income, 'cent'), CircleDollarSign, '来自已支付订单'],
              ['本月新增用户', text(d.month_register_total), Users, '按后端统计时区'],
              ['在线节点', text(d.online_nodes), Network, '最近 5 分钟心跳'],
              ['待处理工单', text(d.ticket_pending_total), Ticket, '等待管理员处理'],
            ].map(([label, value, Icon, subtitle]) => {
              const MetricIcon = Icon as typeof Users
              return (
                <Card key={String(label)}>
                  <CardContent className="metric">
                    <div className="flex items-center justify-between">
                      <span>{String(label)}</span>
                      <MetricIcon size={17} />
                    </div>
                    <strong>{String(value)}</strong>
                    <p>{String(subtitle)}</p>
                  </CardContent>
                </Card>
              )
            })}
          </div>
          <div className="dashboard-grid">
            <Card>
              <CardHeader>
                <CardTitle>收入趋势</CardTitle>
                <p className="text-sm text-muted-foreground">按日汇总 · 金额（元）</p>
              </CardHeader>
              <CardContent>
                {chart.isPending ? (
                  <Loading />
                ) : chart.error ? (
                  <ErrorBox error={chart.error} />
                ) : days.length === 0 ? (
                  <div className="p-12 text-center text-muted-foreground">暂无收入统计</div>
                ) : (
                  <>
                    <div className="bar-chart" aria-label="每日收入趋势">
                      {days.slice(-30).map((r, i) => (
                        <div
                          key={i}
                          className="bar-column"
                          title={`${r.date}：${money(r.paid_total, 'cent')}`}
                        >
                          <span>{money(r.paid_total, 'cent')}</span>
                          <div
                            style={{
                              height: `${Math.max(2, (Number(r.paid_total) / max) * 180)}px`,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{text(days.slice(-30)[0]?.date)}</span>
                      <span>{text(days.at(-1)?.date)}</span>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>实时状态</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {[
                  [Monitor, '在线用户', d.online_users],
                  [Activity, '在线设备', d.online_devices],
                  [Wallet, '待确认佣金', d.commission_pending_total],
                ].map(([Icon, label, value]) => {
                  const StateIcon = Icon as typeof Monitor
                  return (
                    <div key={String(label)} className="flex items-center gap-3">
                      <span className="rounded-md border p-2">
                        <StateIcon size={17} />
                      </span>
                      <span className="flex-1 text-sm">{String(label)}</span>
                      <strong>{text(value)}</strong>
                    </div>
                  )
                })}
                <div className="border-t pt-5">
                  <span className="text-sm text-muted-foreground">今日流量</span>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {traffic(isRecord(d.today_traffic) ? d.today_traffic.total : null)}
                  </p>
                </div>
                <Link className="block rounded-md border p-3 text-sm hover:bg-accent" to="/nodes">
                  查看节点与连接状态
                </Link>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </>
  )
}
