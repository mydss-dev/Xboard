import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { auditList, auditQuery, type AuditFilters, type AuditRow } from '@/domain/audit'
import { date, text } from '@/domain/format'
import { PageTitle, Refresh, Pager, ErrorBox, Loading, Empty } from '@/components/common'
import { EditorDialog } from '@/components/editor-dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
const initial: AuditFilters = { current: 1, pageSize: 20, action: '', adminId: '', keyword: '' }
export function Audit() {
  const { api } = useSession(),
    [filters, setFilters] = useState(initial),
    [draft, setDraft] = useState(initial),
    [error, setError] = useState<unknown>(null),
    [detail, setDetail] = useState<AuditRow | null>(null)
  const q = useQuery({
    queryKey: ['audit', filters],
    queryFn: ({ signal }) => auditList(api, filters, signal),
  })
  useEffect(() => {
    if (q.data && filters.current > q.data.lastPage)
      setFilters((f) => ({ ...f, current: q.data.lastPage }))
  }, [q.data, filters.current])
  return (
    <>
      <PageTitle
        title="审计日志"
        description="按操作、管理员和请求关键词查询后台记录。日志不代表操作已成功。"
        actions={
          <Refresh
            busy={q.isFetching}
            onClick={() => {
              setDetail(null)
              void q.refetch()
            }}
          />
        }
      />
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              auditQuery(draft)
              setError(null)
              setDetail(null)
              setFilters({ ...draft, current: 1, pageSize: filters.pageSize })
            } catch (e) {
              setError(e)
            }
          }}
        >
          <Input
            className="max-w-52"
            aria-label="操作名称"
            placeholder="操作，如 user.update"
            maxLength={92}
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          />
          <Input
            className="max-w-40"
            aria-label="管理员 ID"
            placeholder="管理员 ID"
            inputMode="numeric"
            value={draft.adminId}
            onChange={(e) => setDraft({ ...draft, adminId: e.target.value })}
          />
          <Input
            className="max-w-72"
            aria-label="请求关键词"
            placeholder="URI 或请求数据关键词"
            maxLength={200}
            value={draft.keyword}
            onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
          />
          <Button type="submit" disabled={q.isFetching}>
            查询
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setDraft(initial)
              setFilters(initial)
              setError(null)
              setDetail(null)
            }}
          >
            重置
          </Button>
        </form>
        <p className="px-5 pb-4 text-sm text-muted-foreground">
          操作名称精确匹配；关键词由后端在 URI 和请求数据中搜索。邮箱、IP 和请求详情已脱敏。
        </p>
        {error != null && <ErrorBox error={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data?.data.length ? (
          <Empty filtered={!!filters.action || !!filters.adminId || !!filters.keyword} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['ID', '操作', '管理员', '方法', 'IP（脱敏）', '时间', '详情'].map((s) => (
                  <TableHead key={s}>{s}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.id}</TableCell>
                  <TableCell className="font-mono text-xs">{row.action}</TableCell>
                  <TableCell>
                    <p>#{text(row.adminId)}</p>
                    <p className="text-xs text-muted-foreground">{row.admin}</p>
                  </TableCell>
                  <TableCell>{row.method}</TableCell>
                  <TableCell>{row.ip}</TableCell>
                  <TableCell>{date(row.createdAt)}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`查看日志 ${row.id}`}
                      onClick={() => setDetail(row)}
                    >
                      查看
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.error && q.data && (
          <Pager
            page={filters.current}
            size={filters.pageSize}
            total={q.data.total}
            onPage={(n) => {
              setDetail(null)
              setFilters({ ...filters, current: n })
            }}
            onSize={(n) => {
              setDetail(null)
              setFilters({ ...filters, current: 1, pageSize: n })
            }}
          />
        )}
      </section>
      {detail && (
        <EditorDialog
          title={`审计日志 #${detail.id}`}
          description="仅展示脱敏快照。后端记录 POST 请求，但不记录业务结果；查询本身不会新增审计。"
          dirty={false}
          busy={false}
          onClose={() => setDetail(null)}
        >
          <dl className="detail-grid">
            <div>
              <dt>操作</dt>
              <dd>{detail.action}</dd>
            </div>
            <div>
              <dt>方法</dt>
              <dd>{detail.method}</dd>
            </div>
            <div>
              <dt>管理员</dt>
              <dd>
                #{text(detail.adminId)} · {detail.admin}
              </dd>
            </div>
            <div>
              <dt>IP（脱敏）</dt>
              <dd>{detail.ip}</dd>
            </div>
            <div>
              <dt>时间</dt>
              <dd>{date(detail.createdAt)}</dd>
            </div>
            <div>
              <dt>操作路径（据操作名规范化）</dt>
              <dd className="break-all">{detail.path}</dd>
            </div>
          </dl>
          <h3 className="mt-6 mb-2 font-medium">请求数据结构</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            所有文本、敏感项及未知字段值均隐藏，只保留结构和已知数字/布尔控制项；超长数据与深层内容会省略。原始
            URI、查询参数不展示。
          </p>
          <pre
            className="max-w-full overflow-auto rounded-md border bg-muted/30 p-4 text-xs whitespace-pre-wrap break-all"
            data-audit-detail
          >
            {JSON.stringify(detail.request, null, 2)}
          </pre>
        </EditorDialog>
      )}
    </>
  )
}
