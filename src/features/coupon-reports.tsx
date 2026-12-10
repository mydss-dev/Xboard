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
  resolveCouponOrderSearch,
  type CouponReportFilters,
} from '@/domain/coupon-reports'
import { orderStatuses } from '@/domain/order'
import { date, money } from '@/domain/format'
import {
  ClearableInput,
  ErrorBox,
  Loading,
  Empty,
  NativeSelect,
  Pager,
  Refresh,
} from '@/components/common'
import { StatisticsRangeToolbar } from '@/components/statistics-parts'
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
    [error, setError] = useState<unknown>(null),
    [keyword, setKeyword] = useState(''),
    [searching, setSearching] = useState(false),
    [lookupFailed, setLookupFailed] = useState(false)
  const [page, setPage] = useState(1),
    [size, setSize] = useState(20)
  const defaultDates = recentCouponDays(30)
  const datePreset =
    ([7, 15, 30] as const).find((days) => {
      const range = recentCouponDays(days)
      return range.start === applied.start && range.end === applied.end
    }) ?? 'custom'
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
      setLookupFailed(false)
      setDraft(clean)
      setApplied(clean)
      onApplied(clean)
      setPage(1)
    } catch (e) {
      setError(e)
    }
  }
  async function submit() {
    if (searching) return
    if (mode !== 'usages' || !keyword.trim()) {
      apply(draft)
      return
    }
    setSearching(true)
    setError(null)
    setLookupFailed(false)
    try {
      couponOrderQuery(draft, 1, size)
      const filter = await resolveCouponOrderSearch(api, keyword)
      apply({ ...draft, ...filter })
      setKeyword('')
    } catch (e) {
      setError(e)
      setLookupFailed(true)
    } finally {
      setSearching(false)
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
      <StatisticsRangeToolbar
        key={applied.start + ':' + applied.end}
        label="下单日期"
        inputType="date"
        defaultPreset={datePreset}
        range={applied}
        recent={recentCouponDays}
        apply={(range) => {
          if (!searching) apply({ ...draft, ...range })
        }}
      >
        <Refresh
          errors={[query.error]}
          busy={query.isFetching}
          onClick={() => void query.refetch()}
        />
      </StatisticsRangeToolbar>
      <form
        className="toolbar rounded-lg border"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {mode === 'usages' ? (
          <ClearableInput
            wrapperClassName="w-full sm:w-72"
            aria-label="按优惠码、用户邮箱或 ID 查询"
            placeholder="优惠码、用户邮箱或 ID"
            title="纯数字优惠码用「码:」开头；优惠券 ID 用「券#」开头"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onClear={
              keyword
                ? () => {
                    setKeyword('')
                    setError(null)
                    setLookupFailed(false)
                  }
                : undefined
            }
            autoComplete="off"
            spellCheck={false}
            maxLength={257}
            disabled={searching}
          />
        ) : (
          <>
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
          </>
        )}
        {mode === 'usages' && (
          <NativeSelect
            label="用券订单状态"
            disabled={searching}
            value={draft.status}
            onChange={(status) => apply({ ...applied, status })}
            options={[
              ['all', '全部状态'],
              ...orderStatuses.map((name, i): [string, string] => [String(i), name]),
            ]}
          />
        )}
        <Button variant="outline" type="submit" disabled={searching}>
          {searching ? '查询中…' : '查询'}
        </Button>
        {(applied.couponId ||
          applied.userId ||
          applied.status !== 'all' ||
          applied.start !== defaultDates.start ||
          applied.end !== defaultDates.end) && (
          <Button
            type="button"
            variant="ghost"
            disabled={searching}
            onClick={() => {
              setKeyword('')
              apply({ ...recentCouponDays(30), couponId: '', userId: '', status: 'all' })
            }}
          >
            清除筛选
          </Button>
        )}
      </form>
      <div className="my-3 flex items-center gap-2 text-xs text-muted-foreground">
        {applied.couponId ? (
          mode === 'usages' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={searching}
              aria-label="取消优惠券筛选"
              onClick={() => apply({ ...draft, couponId: '' })}
            >
              优惠券 #{applied.couponId} ×
            </Button>
          ) : (
            <span>优惠券 #{applied.couponId}</span>
          )
        ) : null}
        {applied.userId ? (
          mode === 'usages' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={searching}
              aria-label="取消用户筛选"
              onClick={() => apply({ ...draft, userId: '' })}
            >
              用户 #{applied.userId} ×
            </Button>
          ) : (
            <span>用户 #{applied.userId}</span>
          )
        ) : null}
        <ContextHelp label={mode === 'stats' ? '统计说明' : '金额说明'}>
          按本地时区的下单日期查询，含结束日期。
          已支付包括开通中、已完成和已折抵，按当前订单状态计算。待支付、已取消不计入成交。订单实付包含在线支付与余额支付，不含支付手续费及套餐折抵额。用券订单减免包含账户折扣，无法单独拆出优惠券减免；本页金额均为站点主货币。待支付和已取消订单的金额为下单金额，不代表已付款。
        </ContextHelp>
      </div>

      {error !== null && <ErrorBox error={error} />}
      {lookupFailed ? null : searching || query.isPending || query.isFetching ? (
        <div role="status" className="p-12 text-center text-muted-foreground">
          {mode === 'stats' ? '正在汇总区间用券订单…' : '正在读取用券订单…'}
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
                              label={`查看优惠券 ${r.couponId} 用券订单`}
                              actions={[
                                {
                                  label: '用券订单',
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
