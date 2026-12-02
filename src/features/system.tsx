import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { systemStatus, queueStats, queueWorkload } from '@/domain/system'
import { FailedJobs } from '@/features/failed-jobs'
import { QueueMasters } from '@/features/queue-masters'
import { date, text } from '@/domain/format'
import { PageTitle, Refresh, Loading, ErrorBox, Empty } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function State({ value }: { value: boolean | null | undefined }) {
  return (
    <Badge variant="outline">
      {value === true ? '正常' : value === false ? '异常 / 暂停' : '未知'}
    </Badge>
  )
}
function Metric({ label, value, hint }: { label: string; value: unknown; hint: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">{text(value)}</p>
        <p className="mt-2 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  )
}
export function System() {
  const { api } = useSession(),
    cache = useQueryClient(),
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
      <PageTitle
        title="运行状态"
        description="调度器、Horizon 和队列的最近查询结果。各接口独立读取，时间可能略有差异。"
        actions={
          <Refresh
            busy={status.isFetching || stats.isFetching || workload.isFetching}
            onClick={() => {
              void status.refetch()
              void stats.refetch()
              void workload.refetch()
              void cache.invalidateQueries({ queryKey: ['system', 'failed-jobs'] })
              void cache.invalidateQueries({ queryKey: ['system', 'masters'] })
            }}
          />
        }
      />
      <section className="mb-6 rounded-lg border p-5" aria-label="服务状态">
        <h2 className="mb-4 font-semibold">服务状态</h2>
        {status.isPending ? (
          <Loading />
        ) : status.error ? (
          <ErrorBox error={status.error} retry={() => status.refetch()} />
        ) : (
          <>
            <dl className="detail-grid">
              <div>
                <dt>调度器</dt>
                <dd>
                  <State value={status.data.schedule} />
                </dd>
              </div>
              <div>
                <dt>Horizon</dt>
                <dd>
                  <State value={status.data.horizon} />
                </dd>
              </div>
              <div>
                <dt>调度器最近运行</dt>
                <dd>{date(status.data.lastRuntime)}</dd>
              </div>
              <div>
                <dt>查询时间</dt>
                <dd>{new Date(status.dataUpdatedAt).toLocaleString('zh-CN', { hour12: false })}</dd>
              </div>
            </dl>
            <p className="mt-4 text-sm text-muted-foreground">
              调度器状态由后端按最近 120 秒缓存心跳判断；Horizon 根据主进程是否存在及暂停状态判断。
            </p>
          </>
        )}
      </section>
      <section className="mb-6" aria-label="队列统计">
        <h2 className="mb-4 font-semibold">队列统计</h2>
        {stats.isPending ? (
          <Loading />
        ) : stats.error ? (
          <ErrorBox error={stats.error} retry={() => stats.refetch()} />
        ) : (
          <>
            <div className="metric-grid">
              <Metric label="每分钟处理" value={stats.data.jobsPerMinute} hint="Horizon 统计值" />
              <Metric
                label="最近失败任务"
                value={stats.data.failedJobs}
                hint={`统计窗口 ${text(stats.data.failedPeriod)} 分钟`}
              />
              <Metric
                label="最近任务"
                value={stats.data.recentJobs}
                hint={`统计窗口 ${text(stats.data.recentPeriod)} 分钟`}
              />
              <Metric
                label="工作进程"
                value={stats.data.processes}
                hint={`暂停主进程 ${text(stats.data.pausedMasters)} 个`}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border p-4 text-sm">
              <span>
                统计时 Horizon：
                <State value={stats.data.status} />
              </span>
              <span>运行时间最高队列：{stats.data.maxRuntime}</span>
              <span>吞吐量最高队列：{stats.data.maxThroughput}</span>
              <span className="text-muted-foreground">
                查询于{' '}
                {new Date(stats.dataUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
              </span>
            </div>
          </>
        )}
      </section>
      <section className="data-panel" aria-label="队列负载">
        <div className="p-5">
          <h2 className="font-semibold">队列负载</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            等待时长为后端估计秒数，空队列不代表历史上没有失败。
            {workload.dataUpdatedAt > 0 &&
              `查询于 ${new Date(workload.dataUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })}`}
          </p>
        </div>
        {workload.isPending ? (
          <Loading />
        ) : workload.error ? (
          <ErrorBox error={workload.error} retry={() => workload.refetch()} />
        ) : !workload.data.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['队列', '待处理任务', '预计等待（秒）', '进程数'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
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
      <QueueMasters />
      <FailedJobs />
      <p className="mt-4 text-sm text-muted-foreground">
        只读监控，手动刷新。任务重试、清理及服务重启需另行处理。
      </p>
    </>
  )
}
