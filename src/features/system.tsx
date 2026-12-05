import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { systemStatus, queueStats, queueWorkload, periodLabel } from '@/domain/system'
import { FailedJobs } from '@/features/failed-jobs'
import { QueueMasters } from '@/features/queue-masters'
import { date, text } from '@/domain/format'
import { Refresh, Loading, ErrorBox, Empty } from '@/components/common'
import { PageLayout, PageActions } from '@/components/page-layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function State({
  value,
  running = '正常',
  stopped,
}: {
  value: boolean | null | undefined
  running?: string
  stopped: string
}) {
  return (
    <Badge variant="outline">{value === true ? running : value === false ? stopped : '未知'}</Badge>
  )
}
function Overview() {
  const { api } = useSession(),
    status = useQuery({
      queryKey: ['system', 'status'],
      queryFn: ({ signal }) => systemStatus(api, signal),
    }),
    stats = useQuery({
      queryKey: ['system', 'stats'],
      queryFn: ({ signal }) => queueStats(api, signal),
    }),
    workload = useQuery({
      queryKey: ['system', 'workload'],
      queryFn: ({ signal }) => queueWorkload(api, signal),
    })
  return (
    <>
      <PageActions>
        {(status.error || stats.error || workload.error) && (
          <Refresh
            manual
            busy={status.isFetching || stats.isFetching || workload.isFetching}
            onClick={() => {
              void status.refetch()
              void stats.refetch()
              void workload.refetch()
            }}
          />
        )}
      </PageActions>
      <section className="mb-6 rounded-lg border p-5" aria-label="服务状态">
        <h2 className="mb-4 font-semibold">服务状态</h2>
        {status.isPending ? (
          <Loading shape="details" />
        ) : status.error ? (
          <ErrorBox error={status.error} />
        ) : (
          <dl className="grid gap-6 text-sm sm:grid-cols-3 [&_dt]:text-muted-foreground [&_dd]:mt-2">
            <div>
              <dt>定时任务</dt>
              <dd>
                <State value={status.data.schedule} stopped="未检测到运行" />
              </dd>
            </div>
            <div>
              <dt>队列服务</dt>
              <dd>
                <State value={status.data.horizon} running="运行中" stopped="未运行或已暂停" />
              </dd>
            </div>
            <div>
              <dt>定时任务最近运行</dt>
              <dd>{date(status.data.lastRuntime)}</dd>
            </div>
          </dl>
        )}
      </section>
      <section className="mb-6" aria-label="队列统计">
        <h2 className="mb-4 font-semibold">队列统计</h2>
        {stats.isPending ? (
          <Loading shape="metrics" count={4} />
        ) : stats.error ? (
          <ErrorBox error={stats.error} />
        ) : (
          <>
            <div className="metric-grid">
              {[
                ['每分钟处理', text(stats.data.jobsPerMinute), ''],
                [
                  '最近失败任务',
                  text(stats.data.failedJobs),
                  stats.data.failedPeriod == null
                    ? ''
                    : '最近' + periodLabel(stats.data.failedPeriod),
                ],
                [
                  '最近任务',
                  text(stats.data.recentJobs),
                  stats.data.recentPeriod == null
                    ? ''
                    : '最近' + periodLabel(stats.data.recentPeriod),
                ],
                [
                  '工作进程',
                  text(stats.data.processes),
                  '暂停的主进程：' + text(stats.data.pausedMasters),
                ],
              ].map(([label, value, hint]) => (
                <Card className="py-0" key={label}>
                  <CardContent className="metric">
                    <span>{label}</span>
                    <strong>{value}</strong>
                    {hint && <p>{hint}</p>}
                  </CardContent>
                </Card>
              ))}
            </div>
            <dl className="grid gap-6 rounded-lg border p-4 text-sm sm:grid-cols-3 [&_dt]:text-muted-foreground [&_dd]:mt-2">
              <div>
                <dt>队列等待</dt>
                <dd>
                  {stats.data.waits.length
                    ? stats.data.waits.map((row) => (
                        <div key={row.name} className="break-all">
                          {row.name} · {text(row.seconds)} 秒
                        </div>
                      ))
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>运行时间最高的队列</dt>
                <dd className="break-all">{stats.data.maxRuntime}</dd>
              </div>
              <div>
                <dt>处理量最高的队列</dt>
                <dd className="break-all">{stats.data.maxThroughput}</dd>
              </div>
            </dl>
          </>
        )}
      </section>
      <section className="data-panel" aria-label="队列负载">
        <div className="p-5">
          <h2 className="font-semibold">队列负载</h2>
        </div>
        {workload.isPending ? (
          <Loading />
        ) : workload.error ? (
          <ErrorBox error={workload.error} />
        ) : !workload.data.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'metric', 'metric', 'metric']}>
            <TableHeader>
              <TableRow>
                {['队列', '待处理任务', '预计等待（秒）', '工作进程'].map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {workload.data.map((row, i) => (
                <TableRow key={row.name + i}>
                  <TableCell className="font-mono text-xs">{row.name}</TableCell>
                  <TableCell>{text(row.length)}</TableCell>
                  <TableCell>{text(row.wait)}</TableCell>
                  <TableCell>{text(row.processes)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  )
}
export function System() {
  const [tab, setTab] = useState('overview')
  return (
    <PageLayout title="运行状态" description="">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="overview">服务概况</TabsTrigger>
          <TabsTrigger value="masters">队列进程</TabsTrigger>
          <TabsTrigger value="failed">失败任务</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <Overview />
        </TabsContent>
        <TabsContent value="masters">
          <QueueMasters />
        </TabsContent>
        <TabsContent value="failed">
          <FailedJobs />
        </TabsContent>
      </Tabs>
    </PageLayout>
  )
}
