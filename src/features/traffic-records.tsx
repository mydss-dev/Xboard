import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { positiveId, userTraffic } from '@/domain/statistics'
import {
  resetLogs,
  resetStatistics,
  resetHistory,
  resetTypes,
  resetSources,
  resetQuery,
  type ResetFilters,
} from '@/domain/traffic-records'
import { traffic, date, text } from '@/domain/format'
import {
  PageTitle,
  Refresh,
  ErrorBox,
  Loading,
  Empty,
  Pager,
  NativeSelect,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
import { StatCard } from '@/features/statistics'
function UserRecords() {
  const { api } = useSession(),
    [id, setId] = useState(''),
    [filter, setFilter] = useState<{ id: string; page: number; size: number } | null>(null),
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
      <form
        className="toolbar rounded-lg border"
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
        <Input
          className="max-w-60"
          aria-label="流量用户 ID"
          inputMode="numeric"
          placeholder="输入用户 ID"
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
        <Button type="submit" disabled={q.isFetching}>
          查询用户流量
        </Button>
        {filter && <Refresh busy={q.isFetching} onClick={() => void q.refetch()} />}
      </form>
      <p className="my-4 text-sm text-muted-foreground">
        按后端记录时间倒序查询，上传/下载为记录值，倍率仅展示，不再次乘算。
        {filter && `当前用户 #${filter.id}`}
      </p>
      {error !== null && <ErrorBox error={error} />}
      <section className="data-panel">
        {!filter ? (
          <div className="p-10 text-center text-muted-foreground">先输入用户 ID 查询。</div>
        ) : q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data?.rows.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['ID', '记录时间', '记录粒度', '倍率', '上传', '下载', '合计'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r, i) => (
                <TableRow key={r.id ?? i}>
                  <TableCell>{text(r.id)}</TableCell>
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
        {filter && q.data && !q.error && (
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
    [days, setDays] = useState(30),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['reset-logs', filter],
      queryFn: ({ signal }) => resetLogs(api, filter, signal),
    }),
    stats = useQuery({
      queryKey: ['reset-counts', days],
      queryFn: ({ signal }) => resetStatistics(api, days, signal),
    })
  useEffect(() => {
    if (q.data && filter.page > q.data.lastPage)
      setFilter((f) => ({ ...f, page: q.data!.lastPage }))
  }, [q.data, filter.page])
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">重置事件统计</h2>
        <NativeSelect
          label="重置统计天数"
          value={String(days)}
          onChange={(v) => setDays(Number(v))}
          options={[
            ['7', '最近7天'],
            ['30', '最近30天'],
            ['90', '最近90天'],
            ['365', '最近365天'],
          ]}
        />
      </div>
      {stats.isPending ? (
        <Loading />
      ) : stats.error ? (
        <ErrorBox error={stats.error} retry={() => stats.refetch()} />
      ) : (
        <div className="metric-grid">
          <StatCard label="全部事件" value={text(stats.data.total)} />
          <StatCard label="自动" value={text(stats.data.auto)} />
          <StatCard label="手动" value={text(stats.data.manual)} />
          <StatCard label="定时任务" value={text(stats.data.cron)} />
        </div>
      )}
      <p className="my-4 text-sm text-muted-foreground">
        统计按后端“days天前零点至今”，独立于下方日志筛选。来源还可能包括API、访问及订单等，因此分项不一定等于全部。
      </p>
      <form
        className="toolbar rounded-lg border"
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
        <Input
          className="max-w-60"
          aria-label="日志用户 ID"
          inputMode="numeric"
          placeholder="用户 ID"
          value={draft.userId}
          onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
        />
        <Input
          className="max-w-60"
          aria-label="日志邮箱关键词"
          placeholder="邮箱关键词"
          value={draft.email}
          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
        />
        <NativeSelect
          label="重置类型"
          value={draft.type}
          onChange={(v) => setDraft({ ...draft, type: v })}
          options={[['', '全部类型'], ...resetTypes]}
        />
        <NativeSelect
          label="触发来源"
          value={draft.source}
          onChange={(v) => setDraft({ ...draft, source: v })}
          options={[['', '全部来源'], ...resetSources]}
        />
        <Input
          className="max-w-60"
          type="date"
          aria-label="日志开始日期"
          value={draft.start}
          onChange={(e) => setDraft({ ...draft, start: e.target.value })}
        />
        <Input
          className="max-w-60"
          type="date"
          aria-label="日志结束日期"
          value={draft.end}
          onChange={(e) => setDraft({ ...draft, end: e.target.value })}
        />
        <Button type="submit" disabled={q.isFetching}>
          查询重置日志
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDraft(initial)
            setFilter(initial)
            setError(null)
          }}
        >
          重置筛选
        </Button>
        <Refresh
          busy={q.isFetching || stats.isFetching}
          onClick={() => {
            void q.refetch()
            void stats.refetch()
          }}
        />
      </form>
      <p className="my-4 text-sm text-muted-foreground">
        邮箱为规范化后的子串匹配；日期按后端时区，含结束日。备注和扩展元数据不展示、不进入查询缓存，邮箱已遮蔽。
      </p>
      {error !== null && <ErrorBox error={error} />}
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.rows.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['ID', '用户', '重置时间', '类型', '来源', '重置前', '重置后'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r, i) => (
                <TableRow key={r.id ?? i}>
                  <TableCell>{text(r.id)}</TableCell>
                  <TableCell>
                    <p>#{text(r.userId)}</p>
                    <p className="text-xs text-muted-foreground">{r.user}</p>
                  </TableCell>
                  <TableCell>{date(r.time)}</TableCell>
                  <TableCell>{resetTypes.find(([k]) => k === r.type)?.[1] ?? r.type}</TableCell>
                  <TableCell>
                    {resetSources.find(([k]) => k === r.source)?.[1] ?? r.source}
                  </TableCell>
                  <TableCell>{traffic(r.old.total)}</TableCell>
                  <TableCell>{traffic(r.next.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.error && (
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
    [filter, setFilter] = useState<{ id: string; limit: number } | null>(null),
    [error, setError] = useState<unknown>(null),
    q = useQuery({
      queryKey: ['user-reset-history', filter],
      enabled: !!filter,
      queryFn: ({ signal }) => resetHistory(api, filter!.id, filter!.limit, signal),
    })
  return (
    <>
      <form
        className="toolbar rounded-lg border"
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
        <Input
          className="max-w-60"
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
        <Button type="submit" disabled={q.isFetching}>
          查询用户历史
        </Button>
      </form>
      <p className="my-4 text-sm text-muted-foreground">
        仅展示最近指定条数，不代表全部历史；用户累计次数和下次时间为独立用户状态。
        {filter && `当前用户 #${filter.id}`}
      </p>
      {error !== null && <ErrorBox error={error} />}{' '}
      {!filter ? (
        <div className="p-10 text-center text-muted-foreground">输入用户 ID 查询重置历史。</div>
      ) : q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        q.data && (
          <>
            <div className="metric-grid">
              <StatCard
                label="用户（遮蔽邮箱）"
                value={'#' + text(q.data.user.id) + ' · ' + q.data.user.email}
              />
              <StatCard label="累计重置次数" value={text(q.data.user.count)} />
              <StatCard label="最近重置" value={date(q.data.user.last)} />
              <StatCard label="下次重置" value={date(q.data.user.next)} />
            </div>
            <section className="data-panel mt-5">
              {!q.data.rows.length ? (
                <Empty />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {['ID', '时间', '类型', '来源', '重置前流量'].map((v) => (
                        <TableHead key={v}>{v}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {q.data.rows.map((r, i) => (
                      <TableRow key={r.id ?? i}>
                        <TableCell>{text(r.id)}</TableCell>
                        <TableCell>{date(r.time)}</TableCell>
                        <TableCell>
                          {resetTypes.find(([k]) => k === r.type)?.[1] ?? r.type}
                        </TableCell>
                        <TableCell>
                          {resetSources.find(([k]) => k === r.source)?.[1] ?? r.source}
                        </TableCell>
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
    </>
  )
}
export function TrafficRecords() {
  return (
    <>
      <PageTitle
        title="流量记录"
        description="只读查看用户流量、重置事件与用户重置历史，不执行重置。"
      />
      <Tabs defaultValue="usage">
        <TabsList className="mb-5">
          <TabsTrigger value="usage">用户流量</TabsTrigger>
          <TabsTrigger value="resets">重置日志</TabsTrigger>
          <TabsTrigger value="history">用户重置历史</TabsTrigger>
        </TabsList>
        <TabsContent value="usage">
          <UserRecords />
        </TabsContent>
        <TabsContent value="resets">
          <ResetRecords />
        </TabsContent>
        <TabsContent value="history">
          <UserHistory />
        </TabsContent>
      </Tabs>
    </>
  )
}
