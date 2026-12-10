import { RowActions } from '@/components/row-actions'
import { CodeValue } from '@/components/code-value'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  couponOrderQuery,
  couponUsagePage,
  couponOrderStatistics,
  couponLabels,
  recentCouponDays,
  type CouponReportFilters,
} from '@/domain/coupon-reports'
import { orderStatuses } from '@/domain/order'
import { date, money } from '@/domain/format'
import { ErrorBox, Loading, Empty, NativeSelect, Pager, Refresh } from '@/components/common'
import { PageActions } from '@/components/page-layout'
import { Input } from '@/components/ui/input'
import { ContextHelp } from '@/components/common'
import { Button } from '@/components/ui/button'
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

export function CouponReports({
  mode,
  couponId,
  initial,
  onUsage,
  onApplied,
}: {
  mode: 'usages' | 'stats'
  couponId: string
  initial?: CouponReportFilters
  onUsage: (id: string, filters?: CouponReportFilters) => void
  onApplied: (filters: CouponReportFilters) => void
}) {
  const { api } = useSession()
  const [applied, setApplied] = useState<CouponReportFilters>(() => ({
    ...recentCouponDays(30),
    userId: '',
    status: 'all',
    ...initial,
    couponId,
  }))
  const [draft, setDraft] = useState(applied),
    [error, setError] = useState<unknown>(null)
  const [page, setPage] = useState(1),
    [size, setSize] = useState(20)
  const defaultDates = recentCouponDays(30)
  const [measure, setMeasure] = useState('orders')
  const records = useQuery({
    queryKey: ['coupon-reports', 'usages', applied, page, size],
    queryFn: ({ signal }) => couponUsagePage(api, applied, page, size, signal),
    enabled: mode === 'usages',
    retry: false,
    refetchOnWindowFocus: false,
  })
  const stats = useQuery({
    queryKey: ['coupon-reports', 'stats', applied],
    queryFn: ({ signal }) => couponOrderStatistics(api, applied, signal),
    enabled: mode === 'stats',
    retry: false,
    refetchOnWindowFocus: false,
  })
  const data = stats.data
  const ranking = data?.ranking.slice((page - 1) * size, page * size) ?? []
  const ids = [
    ...new Set(
      mode === 'usages'
        ? (records.data?.rows.map((r) => r.couponId) ?? [])
        : ranking.map((r) => r.couponId),
    ),
  ].sort((a, b) => a - b)
  const labels = useQuery({
    queryKey: ['coupon-labels', ids],
    queryFn: ({ signal }) => couponLabels(api, ids, signal),
    enabled: ids.length > 0,
    retry: false,
  })
  const query = mode === 'usages' ? records : stats
  const total = mode === 'usages' ? (records.data?.total ?? 0) : (data?.ranking.length ?? 0)
  useEffect(() => {
    if (query.data && page > Math.max(1, Math.ceil(total / size)))
      setPage(Math.max(1, Math.ceil(total / size)))
  }, [query.data, page, size, total])
  function apply(next: CouponReportFilters) {
    try {
      const clean = { ...next, couponId: next.couponId.trim(), userId: next.userId.trim() }
      couponOrderQuery(clean, 1, size)
      setError(null)
      setDraft(clean)
      setApplied(clean)
      onApplied(clean)
      setPage(1)
    } catch (e) {
      setError(e)
    }
  }
  function couponLabel(id: number) {
    const info = labels.data?.[id]
    return (
      <>
        <strong className="font-medium">{info?.name || `优惠券 #${id}`}</strong>
      </>
    )
  }
  const values = data?.daily.map((r) => (measure === 'orders' ? r.orders : r.discount)) ?? []
  const max = Math.max(1, ...values)
  return (
    <>
      <PageActions>
        <Refresh
          errors={[query.error]}
          busy={query.isFetching}
          onClick={() => void query.refetch()}
        />
      </PageActions>
      <form
        className="toolbar rounded-lg border"
        onSubmit={(e) => {
          e.preventDefault()
          apply(draft)
        }}
      >
        <Input
          type="date"
          aria-label="用券开始日期"
          className="w-full sm:w-44"
          value={draft.start}
          onChange={(e) => setDraft({ ...draft, start: e.target.value })}
        />
        <Input
          type="date"
          aria-label="用券结束日期"
          className="w-full sm:w-44"
          value={draft.end}
          onChange={(e) => setDraft({ ...draft, end: e.target.value })}
        />
        <Input
          inputMode="numeric"
          aria-label="优惠券 ID 筛选"
          placeholder="优惠券 ID（全部）"
          className="w-full sm:w-44"
          value={draft.couponId}
          onChange={(e) => setDraft({ ...draft, couponId: e.target.value })}
        />
        <Input
          inputMode="numeric"
          aria-label="用券用户 ID 筛选"
          placeholder="用户 ID（全部）"
          className="w-full sm:w-44"
          value={draft.userId}
          onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
        />
        {mode === 'usages' && (
          <NativeSelect
            label="用券订单状态"
            value={draft.status}
            onChange={(status) => setDraft({ ...draft, status })}
            options={[
              ['all', '全部状态'],
              ...orderStatuses.map((name, i): [string, string] => [String(i), name]),
            ]}
          />
        )}
        <Button variant="outline" type="submit">
          查询
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => apply({ ...draft, ...recentCouponDays(7) })}
        >
          近7天
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => apply({ ...draft, ...recentCouponDays(30) })}
        >
          近30天
        </Button>
        {(applied.couponId ||
          applied.userId ||
          applied.status !== 'all' ||
          applied.start !== defaultDates.start ||
          applied.end !== defaultDates.end) && (
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              apply({ ...recentCouponDays(30), couponId: '', userId: '', status: 'all' })
            }
          >
            清除筛选
          </Button>
        )}
      </form>
      <p className="my-3 text-xs text-muted-foreground">
        已应用：{applied.start} 至 {applied.end} · 按下单日期（
        {Intl.DateTimeFormat().resolvedOptions().timeZone}），含结束日期
        {applied.couponId ? ` · 优惠券 #${applied.couponId}` : ''}
        {applied.userId ? ` · 用户 #${applied.userId}` : ''}
        <ContextHelp label="统计说明">
          已支付包括开通中、已完成和已折抵，按当前订单状态计算。待支付、已取消不计入成交。订单实付包含在线支付与余额支付，不含支付手续费及套餐折抵额。用券订单减免包含账户折扣，无法单独拆出优惠券减免；本页金额均为站点主货币。使用用户以用户
          ID 标识。
        </ContextHelp>
      </p>

      {error !== null && <ErrorBox error={error} />}
      {query.isPending || query.isFetching ? (
        <div role="status" className="p-12 text-center text-muted-foreground">
          {mode === 'stats' ? '正在汇总区间用券订单…' : '正在读取使用记录…'}
        </div>
      ) : query.isLoadingError ? (
        <ErrorBox error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {labels.error && <ErrorBox error={labels.error} retry={() => void labels.refetch()} />}
          {mode === 'usages' ? (
            <section className="data-panel">
              {!records.data?.rows.length ? (
                <Empty filtered />
              ) : (
                <Table
                  columns={['text', 'text', 'text', 'text', 'status', 'number', 'number', 'text']}
                >
                  <TableHeader>
                    <TableRow>
                      {[
                        '用户 ID',
                        '订单号',
                        '优惠券名称',
                        '优惠码',
                        '订单状态',
                        '订单减免',
                        '订单金额（含余额）',
                        '下单时间',
                      ].map((t) => (
                        <TableHead key={t}>{t}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {records.data?.rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>{r.userId}</TableCell>
                        <TableCell className="max-w-64 whitespace-normal break-all font-mono text-xs">
                          {r.tradeNo}
                        </TableCell>
                        <TableCell className="max-w-48 whitespace-normal">
                          {couponLabel(r.couponId)}
                        </TableCell>
                        <TableCell>
                          <CodeValue
                            value={labels.data?.[r.couponId]?.code}
                            label={'优惠码 #' + r.couponId}
                          />
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{orderStatuses[r.status]}</Badge>
                        </TableCell>
                        <TableCell>{money(r.discount, 'cent')}</TableCell>
                        <TableCell>{money(r.amount, 'cent')}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {date(r.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <Pager
                page={page}
                size={size}
                total={total}
                onPage={setPage}
                onSize={(n) => {
                  setSize(n)
                  setPage(1)
                }}
              />
              <p className="px-4 pb-4 text-xs text-muted-foreground">
                待支付和已取消订单的金额为下单金额，不代表已付款。未返回名称的优惠券保留 ID。
              </p>
            </section>
          ) : data ? (
            <>
              <div className="metric-grid" aria-label="优惠券统计指标">
                {[
                  ['已支付用券订单', String(data.orders)],
                  ['使用人数', String(data.users)],
                  ['用券订单减免', money(data.discount, 'cent')],
                  ['订单实付（含余额）', money(data.amount, 'cent')],
                ].map(([label, value]) => (
                  <Card key={label}>
                    <CardContent className="metric">
                      <span>{label}</span>
                      <strong className="block break-all">{value}</strong>
                    </CardContent>
                  </Card>
                ))}
              </div>
              <p className="my-4 text-sm text-muted-foreground">
                区间关联订单 {data.total} 笔 · 待支付 {data.pending} 笔 · 已取消 {data.cancelled} 笔
                · 已折抵 {data.credited} 笔（含在已支付内）
              </p>
              <section className="mb-5 rounded-lg border p-5" aria-label="优惠券使用趋势">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-semibold">使用趋势</h2>
                  <NativeSelect
                    label="用券趋势指标"
                    value={measure}
                    onChange={setMeasure}
                    options={[
                      ['orders', '已支付订单数'],
                      ['discount', '用券订单减免'],
                    ]}
                  />
                </div>
                {!data.orders ? (
                  <Empty filtered />
                ) : (
                  <>
                    <svg
                      viewBox="0 0 800 180"
                      role="img"
                      aria-label={
                        measure === 'orders'
                          ? '每日已支付用券订单数，精确数值见每日明细'
                          : '每日用券订单减免，精确数值见每日明细'
                      }
                      className="h-44 w-full"
                    >
                      <line x1="8" y1="168" x2="792" y2="168" stroke="currentColor" opacity=".2" />
                      <polyline
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        points={values
                          .map(
                            (v, i) =>
                              `${values.length === 1 ? 400 : 8 + (i * 784) / (values.length - 1)},${168 - (v / max) * 150}`,
                          )
                          .join(' ')}
                      />
                      {values.map((v, i) => (
                        <circle
                          key={data.daily[i].date}
                          cx={values.length === 1 ? 400 : 8 + (i * 784) / (values.length - 1)}
                          cy={168 - (v / max) * 150}
                          r="2"
                          fill="currentColor"
                        >
                          <title>
                            {data.daily[i].date}：
                            {measure === 'orders' ? v + ' 笔' : money(v, 'cent')}
                          </title>
                        </circle>
                      ))}
                    </svg>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{applied.start}</span>
                      <span>{applied.end}</span>
                    </div>
                    <details className="mt-4 text-sm">
                      <summary className="cursor-pointer">每日明细</summary>
                      <div className="mt-3 max-h-80 overflow-auto">
                        <Table columns={['text', 'metric', 'number']}>
                          <TableHeader>
                            <TableRow>
                              <TableHead>日期</TableHead>
                              <TableHead>已支付订单数</TableHead>
                              <TableHead>订单减免</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.daily.map((r) => (
                              <TableRow key={r.date}>
                                <TableCell>{r.date}</TableCell>
                                <TableCell>{r.orders}</TableCell>
                                <TableCell>{money(r.discount, 'cent')}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </details>
                  </>
                )}
              </section>
              <section className="data-panel" aria-label="优惠券成交排行">
                <h2 className="px-4 pt-4 font-semibold">优惠券排行 · 按已支付订单数</h2>
                {!ranking.length ? (
                  <Empty filtered />
                ) : (
                  <Table
                    columns={['text', 'text', 'metric', 'metric', 'number', 'number', 'actions']}
                  >
                    <TableHeader>
                      <TableRow>
                        {[
                          '优惠券名称',
                          '优惠码',
                          '使用人数',
                          '已支付订单',
                          '订单减免',
                          '实付（含余额）',
                          '操作',
                        ].map((t) => (
                          <TableHead key={t}>{t}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ranking.map((r) => (
                        <TableRow key={r.couponId}>
                          <TableCell className="max-w-56 whitespace-normal">
                            {couponLabel(r.couponId)}
                          </TableCell>
                          <TableCell>
                            <CodeValue
                              value={labels.data?.[r.couponId]?.code}
                              label={'优惠码 #' + r.couponId}
                            />
                          </TableCell>
                          <TableCell>{r.users}</TableCell>
                          <TableCell>{r.orders}</TableCell>
                          <TableCell>{money(r.discount, 'cent')}</TableCell>
                          <TableCell>{money(r.amount, 'cent')}</TableCell>
                          <TableCell className="row-actions-cell">
                            <RowActions
                              label={`查看优惠券 ${r.couponId} 使用记录`}
                              actions={[
                                {
                                  label: '使用记录',
                                  run: () =>
                                    onUsage(String(r.couponId), { ...applied, status: 'all' }),
                                },
                              ]}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                <Pager
                  page={page}
                  size={size}
                  total={total}
                  onPage={setPage}
                  onSize={(n) => {
                    setSize(n)
                    setPage(1)
                  }}
                />
              </section>
            </>
          ) : (
            <Loading />
          )}
        </>
      )}
    </>
  )
}
