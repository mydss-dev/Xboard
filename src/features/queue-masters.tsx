import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { queueMasters } from '@/domain/queue-masters'
import { Refresh, Loading, ErrorBox, Empty, Pager } from '@/components/common'
import { EditorDialog } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function Status({ value }: { value: string }) {
  return (
    <Badge variant="outline">
      {(
        { running: '运行中', paused: '已暂停', inactive: '未启动', unknown: '未知' } as Record<
          string,
          string
        >
      )[value] ?? '未知'}
    </Badge>
  )
}
export function QueueMasters() {
  const { api } = useSession(),
    [page, setPage] = useState(1),
    [size, setSize] = useState(10),
    [selected, setSelected] = useState<string | null>(null)
  const q = useQuery({
    queryKey: ['system', 'masters'],
    queryFn: ({ signal }) => queueMasters(api, signal),
    staleTime: 0,
  })
  const rows = q.data ?? [],
    last = Math.max(1, Math.ceil(rows.length / size)),
    detail = !q.error ? rows.find((r) => r.name === selected) : null
  useEffect(() => {
    if (!q.error && page > last) setPage(last)
  }, [last, page, q.error])
  return (
    <section className="data-panel mt-6" aria-label="队列主进程">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">队列主进程</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Horizon 最近心跳中的主进程与监督进程。未返回记录不等于历史上没有运行过。
          </p>
        </div>
        <Refresh busy={q.isFetching} onClick={() => void q.refetch()} />
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : !rows.length ? (
        <Empty />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                {['主进程', '环境', 'PID', '状态', '监督进程', '工作进程', '详情'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((page - 1) * size, page * size).map((row) => (
                <TableRow key={row.name}>
                  <TableCell className="font-mono text-xs">{row.name}</TableCell>
                  <TableCell>{row.environment}</TableCell>
                  <TableCell>{row.pid ?? '—'}</TableCell>
                  <TableCell>
                    <Status value={row.status} />
                  </TableCell>
                  <TableCell>{row.supervisors.length}</TableCell>
                  <TableCell>{row.processCount}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={'查看主进程 ' + row.name}
                      onClick={() => setSelected(row.name)}
                    >
                      详情
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
        </>
      )}
      {!q.error && q.dataUpdatedAt > 0 && (
        <p className="p-5 text-xs text-muted-foreground">
          查询于 {new Date(q.dataUpdatedAt).toLocaleString('zh-CN', { hour12: false })}
          。仅在返回的主进程中分页；暂停不代表进程已退出，未启动可能来自预设配置。
        </p>
      )}
      {detail && (
        <EditorDialog
          title="主进程详情"
          description={detail.name}
          dirty={false}
          busy={false}
          onClose={() => setSelected(null)}
        >
          <p className="mb-4 text-sm">
            环境：{detail.environment} · PID：{detail.pid ?? '—'} · <Status value={detail.status} />
          </p>
          {!detail.supervisors.length ? (
            <Empty />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {['监督进程', '状态', 'PID', '配置队列', '工作进程分布'].map((s) => (
                    <TableHead key={s}>{s}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.supervisors.map((s, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs">{s.name}</TableCell>
                    <TableCell>
                      <Status value={s.status} />
                    </TableCell>
                    <TableCell>{s.pid ?? '—'}</TableCell>
                    <TableCell>{s.queues}</TableCell>
                    <TableCell>
                      {s.processes.length
                        ? s.processes.map((p) => p.name + '：' + p.count).join('；')
                        : '0'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </EditorDialog>
      )}
    </section>
  )
}
