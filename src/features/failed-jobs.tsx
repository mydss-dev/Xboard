import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { failedJobs, failedPage } from '@/domain/failed-jobs'
import { date } from '@/domain/format'
import { Refresh, Pager, Loading, ErrorBox } from '@/components/common'
import { EditorDialog } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
const labels: Record<string, string> = {
  failed: '失败',
  pending: '待执行',
  reserved: '执行中',
  completed: '已完成',
  released: '已释放',
  unknown: '未知',
}
export function FailedJobs() {
  const { api } = useSession(),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [detailId, setDetailId] = useState<string | null>(null),
    q = useQuery({
      queryKey: ['system', 'failed-jobs'],
      queryFn: ({ signal }) => failedJobs(api, signal),
    }),
    shown = q.data ? failedPage(q.data.rows, page, size) : null,
    detail = !q.isFetching && !q.error ? q.data?.rows.find((r) => r.id === detailId) : null
  useEffect(() => {
    if (shown && shown.page !== page) setPage(shown.page)
  }, [shown?.page, page])
  useEffect(() => {
    setDetailId(null)
  }, [q.dataUpdatedAt, q.errorUpdatedAt])
  return (
    <section className="mt-6 data-panel" aria-label="失败任务">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">失败任务</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            只读查看最近返回窗口；分页仅覆盖本次读取的记录。
          </p>
        </div>
        <Refresh
          busy={q.isFetching}
          onClick={() => {
            setDetailId(null)
            void q.refetch()
          }}
        />
      </div>
      <p className="px-5 pb-4 text-sm text-muted-foreground">
        当前最多查看返回的50条，后端统计总数可能更大，且与上方“最近失败任务”的统计窗口不同。错误正文、调用参数与任务内容已隐藏。
      </p>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox
          error={q.error}
          retry={() => {
            setDetailId(null)
            void q.refetch()
          }}
        />
      ) : q.data && shown ? (
        <>
          <div className="mx-5 mb-4 rounded-md border p-3 text-sm" role="status">
            后端统计 {q.data.total} 条 · 本次返回 {q.data.returned} 条
            {q.data.coverage === 'partial' && (
              <p className="mt-2">
                返回记录不完整；本页无法查看其余记录，不能据此判断不存在。可稍后刷新，或到服务端查询完整历史。
              </p>
            )}
            {q.data.coverage === 'inconsistent' && (
              <p className="mt-2">
                返回数量与后端统计不一致，可能受保留期限或并发变化影响；以下仅展示本次返回记录。
              </p>
            )}
          </div>
          {shown.rows.length ? (
            <Table className="min-w-[960px]">
              <TableHeader>
                <TableRow>
                  {['任务ID', '任务', '队列 / 连接', '失败时间', '异常摘要', '详情'].map((s) => (
                    <TableHead key={s}>{s}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-44 break-all whitespace-normal font-mono text-xs">
                      {r.id}
                    </TableCell>
                    <TableCell className="max-w-56 break-all whitespace-normal font-mono text-xs">
                      {r.name}
                    </TableCell>
                    <TableCell>
                      <p>{r.queue}</p>
                      <p className="text-xs text-muted-foreground">{r.connection}</p>
                    </TableCell>
                    <TableCell>{date(r.failedAt)}</TableCell>
                    <TableCell>
                      <p>{r.category}</p>
                      {r.sqlState && (
                        <p className="text-xs text-muted-foreground">SQLSTATE {r.sqlState}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={q.isFetching}
                        aria-label={'查看失败任务 ' + r.id}
                        onClick={() => setDetailId(r.id)}
                      >
                        查看
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="p-8 text-center">
              <p>
                {q.data.coverage === 'complete' ? '本次查询没有失败任务' : '当前窗口没有可显示记录'}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">不代表历史上从未发生失败。</p>
            </div>
          )}
          <Pager
            page={shown.page}
            size={size}
            total={q.data.returned}
            onPage={(n) => {
              setDetailId(null)
              setPage(n)
            }}
            onSize={(n) => {
              setDetailId(null)
              setSize(n)
              setPage(1)
            }}
          />
          <p className="px-5 pb-4 text-xs text-muted-foreground">
            以上分页按本次返回记录计算。查询于{' '}
            {new Date(q.dataUpdatedAt).toLocaleString('zh-CN', { hour12: false })}
            ；时间按浏览器时区显示。
          </p>
        </>
      ) : null}
      {detail && (
        <EditorDialog
          title="失败任务详情"
          description="本次查询中的脱敏快照，请刷新列表获取最新状态。"
          dirty={false}
          busy={false}
          onClose={() => setDetailId(null)}
        >
          <dl className="detail-grid break-words">
            <div>
              <dt>任务ID</dt>
              <dd className="break-all font-mono text-xs">{detail.id}</dd>
            </div>
            <div>
              <dt>任务</dt>
              <dd className="break-all font-mono text-xs">{detail.name}</dd>
            </div>
            <div>
              <dt>队列 / 连接</dt>
              <dd>
                {detail.queue} / {detail.connection}
              </dd>
            </div>
            <div>
              <dt>失败时间</dt>
              <dd>{date(detail.failedAt)}</dd>
            </div>
            <div>
              <dt>记录当前状态</dt>
              <dd>{labels[detail.status]}</dd>
            </div>
            <div>
              <dt>异常类别</dt>
              <dd>{detail.category}</dd>
            </div>
            <div>
              <dt>异常类型</dt>
              <dd className="break-all font-mono text-xs">{detail.exceptionClass}</dd>
            </div>
            <div>
              <dt>SQLSTATE</dt>
              <dd>{detail.sqlState ?? '未识别到'}</dd>
            </div>
          </dl>
          <p className="mt-5 text-sm text-muted-foreground">
            {detail.hasException
              ? '原始错误正文、SQL内容、路径、请求地址、调用参数及任务内容已隐藏。'
              : '未提供可用异常文本。'}{' '}
            这里只提取异常类型和可识别的诊断代码，具体原因需结合服务端日志判断。
          </p>
        </EditorDialog>
      )}
    </section>
  )
}
