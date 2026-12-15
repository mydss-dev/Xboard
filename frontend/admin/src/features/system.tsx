import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { queueStats, periodLabel } from '@/domain/system'
import { FailedJobs } from '@/features/failed-jobs'
import { text } from '@/domain/format'
import { Refresh, Loading, ErrorBox, PageTitle } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EditorDialog } from '@/components/editor-dialog'

export function QueueMonitor() {
  const { api } = useSession()
  const [showFailed, setShowFailed] = useState(false)
  const stats = useQuery({
    queryKey: ['system', 'stats'],
    queryFn: ({ signal }) => queueStats(api, signal),
    refetchInterval: 30_000,
  })
  const data = stats.data
  return (
    <Card aria-labelledby="queue-monitor-heading">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle id="queue-monitor-heading">队列监控</CardTitle>
        <Refresh manual busy={stats.isFetching} onClick={() => void stats.refetch()} />
      </CardHeader>
      <CardContent>
        {stats.isPending ? (
          <Loading shape="metrics" count={4} />
        ) : stats.error || !data ? (
          <ErrorBox error={stats.error ?? Error('未取得队列统计')} />
        ) : (
          <>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 [&_dt]:text-muted-foreground [&_dd]:mt-1">
              <div>
                <dt>运行状态</dt>
                <dd>
                  <Badge variant={data.status === false ? 'destructive' : 'outline'}>
                    {data.status === true ? '正常' : data.status === false ? '异常' : '未知'}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt>队列等待</dt>
                <dd>
                  {data.waits.length
                    ? data.waits.map(({ name, seconds }, i) => (
                        <div key={name + i} className="break-all">
                          {name} · {seconds == null ? '—' : text(seconds) + ' 秒'}
                        </div>
                      ))
                    : '—'}
                </dd>
              </div>
              {[
                [
                  data.recentPeriod == null
                    ? '最近任务'
                    : '近' + periodLabel(data.recentPeriod) + '任务',
                  text(data.recentJobs),
                ],
                ['每分钟处理', text(data.jobsPerMinute)],
                [
                  '工作进程',
                  text(data.processes) +
                    (data.pausedMasters == null ? '' : ' · 已暂停主进程 ' + data.pausedMasters),
                ],
                [
                  data.failedPeriod == null
                    ? '最近失败任务'
                    : '近' + periodLabel(data.failedPeriod) + '失败任务',
                  text(data.failedJobs),
                ],
                ['用时最长的队列', data.maxRuntime],
                ['处理量最高的队列', data.maxThroughput],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="break-all">{value}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <Button
          className="mt-4"
          type="button"
          variant="outline"
          onClick={() => setShowFailed(true)}
        >
          查看失败任务
        </Button>
      </CardContent>
      {showFailed && (
        <EditorDialog
          stableLayout
          size="wide"
          title="失败任务"
          description=""
          dirty={false}
          busy={false}
          onClose={() => setShowFailed(false)}
        >
          <FailedJobs />
        </EditorDialog>
      )}
    </Card>
  )
}

export function System() {
  return (
    <>
      <PageTitle title="运行状态" description="" />
      <QueueMonitor />
    </>
  )
}
