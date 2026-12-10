import { useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { positiveId, userTraffic, localDay } from '@/domain/statistics'
import {
  resetLogs,
  exportResetLogs,
  resetHistory,
  resetTypes,
  resetSources,
  resetSourceLabel,
  resetQuery,
  type ResetFilters,
} from '@/domain/traffic-records'
import { traffic, date, text } from '@/domain/format'
import { Refresh, ErrorBox, Loading, Empty, Pager, NativeSelect } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ClearableInput } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PageLayout, PageActions } from '@/components/page-layout'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
import { toast } from 'sonner'
import { TrafficResetDialog } from '@/features/traffic-reset'
function UserRecords({ userId, clearUser }: { userId?: number; clearUser: () => void }) {
  const { api } = useSession(),
    [id, setId] = useState(userId ? String(userId) : ''),
    [filter, setFilter] = useState<{ id: string; page: number; size: number } | null>(
      userId ? { id: String(userId), page: 1, size: 20 } : null,
    ),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['user-traffic', filter],
      enabled: !!filter,
      queryFn: ({ signal }) => userTraffic(api, filter!.id, filter!.page, filter!.size, signal),
    })
  useEffect(() => {
    if (filter && q.data && filter.page > q.data.lastPage)
      setFilter({ ...filter, page: q.data.lastPage })
  }, [q.data, filter])
  return (
    <>
      <PageActions>
        <Refresh
          errors={[q.error]}
          busy={q.isFetching || !filter}
          onClick={() => {
            if (filter) void q.refetch()
          }}
        />
      </PageActions>
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              positiveId(id.trim())
              setError(null)
              setFilter({ id: id.trim(), page: 1, size: filter?.size ?? 10 })
            } catch (e) {
              setError(e)
            }
          }}
        >
          <ClearableInput
            onClear={
              id || filter
                ? () => {
                    setId('')
                    setFilter(null)
                    setError(null)
                    clearUser()
                  }
                : undefined
            }
            wrapperClassName="max-w-60"
            aria-label="流量用户 ID"
            inputMode="numeric"
            placeholder="输入用户 ID"
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
          <Button variant="outline" type="submit" disabled={q.isFetching}>
            查询
          </Button>
        </form>
        {error !== null && <ErrorBox error={error} />}
        {!filter ? (
          <div className="p-10 text-center text-muted-foreground">请输入用户 ID 查询</div>
        ) : q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data?.rows.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'text', 'metric', 'metric', 'metric', 'metric']}>
            <TableHeader>
              <TableRow>
                {['记录时间', '统计周期', '倍率', '上传', '下载', '合计'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r, i) => (
                <TableRow key={r.id ?? i}>
                  <TableCell>{date(r.recordAt)}</TableCell>
                  <TableCell>
                    {r.recordType === 'd' ? '日' : r.recordType === 'h' ? '小时' : r.recordType}
                  </TableCell>
                  <TableCell>{text(r.rate)}</TableCell>
                  <TableCell>{traffic(r.upload)}</TableCell>
                  <TableCell>{traffic(r.download)}</TableCell>
                  <TableCell>
                    {traffic(r.upload == null || r.download == null ? null : r.upload + r.download)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {filter && q.data && !q.isError && (
          <Pager
            page={filter.page}
            size={filter.size}
            total={q.data.total}
            onPage={(n) => setFilter({ ...filter, page: n })}
            onSize={(n) => setFilter({ ...filter, size: n, page: 1 })}
          />
        )}
      </section>
    </>
  )
}
const initial: ResetFilters = {
  page: 1,
  size: 20,
  userId: '',
  email: '',
  type: '',
  source: '',
  start: '',
  end: '',
}
function ResetRecords() {
  const { api } = useSession(),
    [filter, setFilter] = useState(initial),
    [draft, setDraft] = useState(initial),
    [exporting, setExporting] = useState(false),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['reset-logs', filter],
      queryFn: ({ signal }) => resetLogs(api, filter, signal),
    })
  async function download() {
    if (exporting) return
    setExporting(true)
    setError(null)
    try {
      const { blob, count } = await exportResetLogs(api, filter),
        url = URL.createObjectURL(blob),
        link = document.createElement('a')
      link.href = url
      link.download = 'traffic-reset-logs-' + localDay(new Date()) + '.csv'
      document.body.append(link)
      try {
        link.click()
        toast.success('已导出 ' + count + ' 条日志')
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (e) {
      setError(e)
    } finally {
      setExporting(false)
    }
  }
  useEffect(() => {
    if (q.data && filter.page > q.data.lastPage)
      setFilter((f) => ({ ...f, page: q.data!.lastPage }))
  }, [q.data, filter.page])
  return (
    <>
      <section className="data-panel">
        <form
          className="grid grid-cols-2 items-end gap-3 border-b p-4 xl:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              resetQuery(draft)
              setError(null)
              setFilter({ ...draft, page: 1, size: filter.size })
            } catch (e) {
              setError(e)
            }
          }}
        >
          <label className="grid gap-2 text-sm">
            <span>用户 ID</span>
            <Input
              aria-label="日志用户 ID"
              inputMode="numeric"
              placeholder="用户 ID"
              value={draft.userId}
              onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span>邮箱</span>
            <Input
              aria-label="日志邮箱关键词"
              placeholder="邮箱关键词"
              value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            />
          </label>
          <div className="grid gap-2 text-sm [&_select]:w-full">
            <span>重置类型</span>
            <NativeSelect
              label="重置类型"
              value={draft.type}
              onChange={(v) => setDraft({ ...draft, type: v })}
              options={[['', '全部类型'], ...resetTypes]}
            />
          </div>
          <div className="grid gap-2 text-sm [&_select]:w-full">
            <span>触发来源</span>
            <NativeSelect
              label="触发来源"
              value={draft.source}
              onChange={(v) => setDraft({ ...draft, source: v })}
              options={[['', '全部来源'], ...resetSources]}
            />
          </div>
          <label className="grid min-w-0 gap-2 text-sm">
            <span>开始日期</span>
            <Input
              type="date"
              aria-label="日志开始日期"
              value={draft.start}
              onChange={(e) => setDraft({ ...draft, start: e.target.value })}
            />
          </label>
          <label className="grid min-w-0 gap-2 text-sm">
            <span>结束日期</span>
            <Input
              type="date"
              aria-label="日志结束日期"
              value={draft.end}
              onChange={(e) => setDraft({ ...draft, end: e.target.value })}
            />
          </label>
          <div className="col-span-2 flex flex-wrap justify-end gap-2">
            <Button variant="outline" type="submit" disabled={q.isFetching}>
              查询
            </Button>
            {(filter.userId ||
              filter.email ||
              filter.type ||
              filter.source ||
              filter.start ||
              filter.end) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft({ ...initial, size: filter.size })
                  setFilter({ ...initial, size: filter.size })
                  setError(null)
                }}
              >
                清除筛选
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={exporting || q.isFetching || !q.data?.total}
              onClick={download}
            >
              {exporting ? '导出中…' : '导出日志'}
            </Button>
          </div>
        </form>
        <PageActions>
          <Refresh
            errors={[q.error]}
            busy={q.isFetching}
            onClick={() => {
              void q.refetch()
            }}
          />
        </PageActions>
        {error !== null && <ErrorBox error={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.rows.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'text', 'text', 'text', 'text', 'metric', 'metric']}>
            <TableHeader>
              <TableRow>
                {['日志ID', '用户', '重置时间', '类型', '来源', '重置前', '重置后'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r, i) => (
                <TableRow key={r.id ?? i}>
                  <TableCell className="text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell>
                    {r.user}
                    {r.userId != null && (
                      <span className="ml-2 text-xs text-muted-foreground">#{r.userId}</span>
                    )}
                  </TableCell>
                  <TableCell>{date(r.time)}</TableCell>
                  <TableCell>{resetTypes.find(([k]) => k === r.type)?.[1] ?? r.type}</TableCell>
                  <TableCell>{resetSourceLabel(r.source)}</TableCell>
                  <TableCell>{traffic(r.old.total)}</TableCell>
                  <TableCell>{traffic(r.next.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isError && (
          <Pager
            page={filter.page}
            size={filter.size}
            total={q.data.total}
            onPage={(n) => setFilter({ ...filter, page: n })}
            onSize={(n) => setFilter({ ...filter, size: n, page: 1 })}
          />
        )}
      </section>
    </>
  )
}
function UserHistory() {
  const { api } = useSession(),
    [id, setId] = useState(''),
    [limit, setLimit] = useState('10'),
    [resetId, setResetId] = useState<string | null>(null),
    [filter, setFilter] = useState<{ id: string; limit: number } | null>(null),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['user-reset-history', filter],
      enabled: !!filter,
      queryFn: ({ signal }) => resetHistory(api, filter!.id, filter!.limit, signal),
    })
  return (
    <>
      <PageActions>
        <Refresh
          errors={[q.error]}
          busy={q.isFetching || !filter}
          onClick={() => {
            if (filter) void q.refetch()
          }}
        />
      </PageActions>
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              positiveId(id.trim())
              setError(null)
              setFilter({ id: id.trim(), limit: Number(limit) })
            } catch (e) {
              setError(e)
            }
          }}
        >
          <ClearableInput
            onClear={
              id || filter
                ? () => {
                    setId('')
                    setFilter(null)
                    setError(null)
                  }
                : undefined
            }
            wrapperClassName="max-w-60"
            aria-label="历史用户 ID"
            placeholder="用户 ID"
            inputMode="numeric"
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
          <NativeSelect
            label="历史记录条数"
            value={limit}
            onChange={setLimit}
            options={[
              ['10', '最近10条'],
              ['20', '最近20条'],
              ['50', '最近50条'],
            ]}
          />
          <Button variant="outline" type="submit" disabled={q.isFetching}>
            查询
          </Button>
          {Number(filter?.limit ?? 10) !== 10 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setId('')
                setLimit('10')
                setFilter(null)
                setError(null)
              }}
            >
              清除筛选
            </Button>
          )}
        </form>
        {error !== null && <ErrorBox error={error} />}{' '}
        {!filter ? (
          <div className="p-10 text-center text-muted-foreground">请输入用户 ID 查询</div>
        ) : q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : (
          q.data && (
            <>
              <div className="flex justify-end border-t px-4 pt-3">
                <Button
                  variant="outline"
                  disabled={q.isFetching}
                  onClick={() => setResetId(filter.id)}
                >
                  重置流量
                </Button>
              </div>
              <dl className="detail-grid px-4 pb-4 pt-2">
                <div>
                  <dt>用户</dt>
                  <dd>
                    #{text(q.data.user.id)} · {q.data.user.email}
                  </dd>
                </div>
                <div>
                  <dt>累计重置次数</dt>
                  <dd>{text(q.data.user.count)}</dd>
                </div>
                <div>
                  <dt>最近重置</dt>
                  <dd>{date(q.data.user.last)}</dd>
                </div>
                <div>
                  <dt>下次重置</dt>
                  <dd>{date(q.data.user.next)}</dd>
                </div>
              </dl>
              <section className="border-t">
                {!q.data.rows.length ? (
                  <Empty />
                ) : (
                  <Table columns={['text', 'text', 'text', 'metric']}>
                    <TableHeader>
                      <TableRow>
                        {['时间', '类型', '来源', '重置前流量'].map((v) => (
                          <TableHead key={v}>{v}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {q.data.rows.map((r, i) => (
                        <TableRow key={r.id ?? i}>
                          <TableCell>{date(r.time)}</TableCell>
                          <TableCell>
                            {resetTypes.find(([k]) => k === r.type)?.[1] ?? r.type}
                          </TableCell>
                          <TableCell>{resetSourceLabel(r.source)}</TableCell>
                          <TableCell>{traffic(r.old.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </section>
            </>
          )
        )}
      </section>
      {resetId && <TrafficResetDialog id={resetId} onClose={() => setResetId(null)} />}
    </>
  )
}
export function TrafficRecords() {
  const { user_id } = useSearch({ strict: false }) as { user_id?: number }
  const navigate = useNavigate()
  return (
    <PageLayout title="流量记录" description="">
      <Tabs defaultValue="usage">
        <TabsList>
          <TabsTrigger value="usage">用户流量</TabsTrigger>
          <TabsTrigger value="resets">重置日志</TabsTrigger>
          <TabsTrigger value="history">用户重置历史</TabsTrigger>
        </TabsList>
        <TabsContent value="usage">
          <UserRecords
            key={user_id ?? 'all'}
            userId={user_id}
            clearUser={() => {
              if (user_id) void navigate({ to: '/traffic-records', search: { user_id: undefined } })
            }}
          />
        </TabsContent>
        <TabsContent value="resets">
          <ResetRecords />
        </TabsContent>
        <TabsContent value="history">
          <UserHistory />
        </TabsContent>
      </Tabs>
    </PageLayout>
  )
}
