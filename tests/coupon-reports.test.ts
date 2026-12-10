import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  couponOrderQuery,
  couponReportRange,
  couponUsagePage,
  couponOrderStatistics,
  couponLabels,
  recentCouponDays,
  resolveCouponOrderSearch,
  type CouponReportFilters,
} from '../src/domain/coupon-reports'

const filters: CouponReportFilters = {
  start: '2026-12-01',
  end: '2026-12-03',
  couponId: '',
  userId: '',
  status: 'all',
}
const timestamp = (day = '2026-12-02') => new Date(day + 'T12:00:00').getTime() / 1000
const row = (id: number, extra: RecordData = {}) => ({
  id,
  coupon_id: 7,
  user_id: 9,
  trade_no: `ORDER-${id}`,
  status: 3,
  created_at: timestamp(),
  total_amount: 12345,
  balance_amount: 55,
  discount_amount: 789,
  ...extra,
})
const api = (f: typeof fetch) =>
  new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
    'Bearer fixture-only',
    f,
  )
const response = (rows: unknown[], total = rows.length, current = 1, size = 100) =>
  new Response(
    JSON.stringify({
      data: rows,
      total,
      current_page: current,
      per_page: size,
      last_page: Math.max(1, Math.ceil(total / size)),
    }),
  )

it('uses an exclusive next local midnight, exact IDs, real status arrays and deterministic ordering', () => {
  const q = couponOrderQuery({ ...filters, couponId: '7', userId: '9', status: '0' }, 2, 20)
  expect(q).toEqual({
    current: 2,
    pageSize: 20,
    filter: [
      { id: 'coupon_id', value: 'eq:7' },
      { id: 'created_at', value: 'gte:' + new Date('2026-12-01T00:00:00').getTime() / 1000 },
      { id: 'created_at', value: 'lt:' + new Date('2026-12-04T00:00:00').getTime() / 1000 },
      { id: 'user_id', value: 'eq:9' },
      { id: 'status', value: [0] },
    ],
    sort: [{ id: 'id', desc: true }],
  })
  expect(couponOrderQuery(filters, 1, 20).filter[0]).toEqual({ id: 'coupon_id', value: 'gt:0' })
  expect(recentCouponDays(7, new Date('2026-12-03T12:00:00'))).toEqual({
    start: '2026-11-27',
    end: '2026-12-03',
  })
})
it('rejects invalid dates, reversed or overlong ranges, invalid IDs and status before requesting', () => {
  for (const change of [
    { start: '2026-02-30' },
    { start: '2026-12-04' },
    { start: '2024-01-01' },
    { couponId: '0' },
    { couponId: '7 or 1=1' },
    { userId: '9007199254740993' },
    { status: '5' },
  ])
    expect(() => couponOrderQuery({ ...filters, ...change }, 1, 20)).toThrow()
})
it('keeps the inclusive end day and validates returned filter scope and identity', async () => {
  const { until } = couponReportRange(filters)
  const r = await couponUsagePage(
    api(vi.fn().mockResolvedValue(response([row(1, { created_at: until - 1 })], 1, 1, 20))),
    filters,
    1,
    20,
  )
  expect(r.rows[0].createdAt).toBe(until - 1)
  for (const change of [
    { created_at: until },
    { created_at: until - 86400000 * 10 },
    { coupon_id: null },
    { status: 8 },
    { total_amount: undefined },
    { discount_amount: 'NaN' },
    { balance_amount: -1 },
    { id: 0 },
    { trade_no: '' },
  ])
    await expect(
      couponUsagePage(
        api(vi.fn().mockResolvedValue(response([row(1, change)], 1, 1, 20))),
        filters,
        1,
        20,
      ),
    ).rejects.toThrow()
  for (const [change, request] of [
    [{ coupon_id: 8 }, { couponId: '7' }],
    [{ user_id: 10 }, { userId: '9' }],
    [{ status: 2 }, { status: '3' }],
  ] as [RecordData, Partial<CouponReportFilters>][])
    await expect(
      couponUsagePage(
        api(vi.fn().mockResolvedValue(response([row(1, change)], 1, 1, 20))),
        { ...filters, ...request },
        1,
        20,
      ),
    ).rejects.toThrow('不匹配')
})
it('counts paid statuses 1/3/4, deduplicates users globally and per coupon, and excludes pending/cancelled money', async () => {
  const rows = [
    row(6, { status: 0, total_amount: 999999 }),
    row(5, { status: 2, total_amount: 999999 }),
    row(4, { status: 1, total_amount: 100, balance_amount: 50, discount_amount: 20 }),
    row(3, { status: 3, total_amount: 0, balance_amount: 80, discount_amount: 10 }),
    row(2, {
      status: 4,
      user_id: 10,
      coupon_id: 8,
      total_amount: 500,
      balance_amount: null,
      discount_amount: null,
    }),
    row(1, { status: 3, coupon_id: 8, total_amount: 20, balance_amount: 0, discount_amount: 5 }),
  ]
  const result = await couponOrderStatistics(
    api(vi.fn().mockResolvedValue(response(rows))),
    filters,
  )
  expect(result).toMatchObject({
    total: 6,
    orders: 4,
    users: 2,
    discount: 35,
    amount: 750,
    pending: 1,
    cancelled: 1,
    credited: 1,
  })
  expect(result.ranking).toEqual([
    { couponId: 7, orders: 2, users: 1, discount: 30, amount: 230 },
    { couponId: 8, orders: 2, users: 2, discount: 5, amount: 520 },
  ])
  expect(result.daily).toEqual([
    { date: '2026-12-01', orders: 0, discount: 0 },
    { date: '2026-12-02', orders: 4, discount: 35 },
    { date: '2026-12-03', orders: 0, discount: 0 },
  ])
})
it('reads the entire interval with an ID ceiling, forwards cancellation, and omits unrelated raw fields', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      response(
        Array.from({ length: 100 }, (_, i) => row(101 - i, { token: 'must-not-cache' })),
        101,
      ),
    )
    .mockResolvedValueOnce(response([row(1)], 101, 2))
  const controller = new AbortController()
  const result = await couponOrderStatistics(api(f), filters, controller.signal)
  expect(result.orders).toBe(101)
  expect(result.amount).toBe(101 * 12400)
  const second = JSON.parse(f.mock.calls[1][1].body)
  expect(second.current).toBe(2)
  expect(second.filter).toContainEqual({ id: 'id', value: 'lte:101' })
  expect(f.mock.calls.every((call) => call[1].signal instanceof AbortSignal)).toBe(true)
  const page = await couponUsagePage(
    api(vi.fn().mockResolvedValue(response([row(1, { token: 'must-not-cache' })], 1, 1, 20))),
    filters,
    1,
    20,
  )
  expect(JSON.stringify(page)).not.toContain('must-not-cache')
})
it('refuses partial totals after failed, duplicate, reordered or changed pagination', async () => {
  const first = () =>
    response(
      Array.from({ length: 100 }, (_, i) => row(101 - i)),
      101,
    )
  for (const second of [
    () => response([row(2)], 101, 2),
    () => response([], 100, 2),
    () => response([], 101, 2),
    () => new Response('offline', { status: 503 }),
  ]) {
    const f = vi.fn().mockResolvedValueOnce(first()).mockImplementationOnce(second)
    await expect(couponOrderStatistics(api(f), filters)).rejects.toThrow()
  }
  await expect(
    couponUsagePage(
      api(vi.fn().mockResolvedValue(response([row(1), row(1)], 2, 1, 20))),
      filters,
      1,
      20,
    ),
  ).rejects.toThrow('重复')
})
it('refuses over-limit statistics instead of showing a first-page total', async () => {
  const f = vi.fn().mockResolvedValue(
    response(
      Array.from({ length: 100 }, (_, i) => row(10001 - i)),
      10001,
    ),
  )
  await expect(couponOrderStatistics(api(f), filters)).rejects.toThrow('10,000')
  expect(f).toHaveBeenCalledOnce()
})
it('aborts before the next page and never issues a follow-up after cancellation', async () => {
  const controller = new AbortController(),
    f = vi.fn().mockImplementation(() => {
      controller.abort()
      return Promise.resolve(
        response(
          Array.from({ length: 100 }, (_, i) => row(101 - i)),
          101,
        ),
      )
    })
  await expect(couponOrderStatistics(api(f), filters, controller.signal)).rejects.toThrow()
  expect(f).toHaveBeenCalledOnce()
})
it('rejects unsafe financial totals and keeps zero-amount orders in paid usage counts', async () => {
  const zero = await couponOrderStatistics(
    api(
      vi
        .fn()
        .mockResolvedValue(
          response([row(1, { total_amount: 0, balance_amount: 0, discount_amount: 0 })]),
        ),
    ),
    filters,
  )
  expect(zero).toMatchObject({ orders: 1, amount: 0, discount: 0 })
  await expect(
    couponOrderStatistics(
      api(
        vi
          .fn()
          .mockResolvedValue(
            response([
              row(2, { total_amount: Number.MAX_SAFE_INTEGER, balance_amount: 0 }),
              row(1),
            ]),
          ),
      ),
      filters,
    ),
  ).rejects.toThrow('范围')
})
it('returns honest zero totals for an empty interval and ignores status filters in overall statistics', async () => {
  const f = vi.fn().mockResolvedValue(response([]))
  expect(await couponOrderStatistics(api(f), { ...filters, status: '2' })).toMatchObject({
    orders: 0,
    users: 0,
    discount: 0,
    amount: 0,
    ranking: [],
  })
  expect(
    JSON.parse(f.mock.calls[0][1].body).filter.some((r: { id: string }) => r.id === 'status'),
  ).toBe(false)
})
it('looks up only visible coupon IDs, keeps missing identities as IDs, and strips unrelated fields', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(response([{ id: 7, name: 'Welcome', code: 'WELCOME', secret: 'not-in-ui' }]))
  expect(await couponLabels(api(f), [7, 8])).toEqual({ 7: { name: 'Welcome', code: 'WELCOME' } })
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'id', value: [7, 8] }])
  await expect(
    couponLabels(
      api(vi.fn().mockResolvedValue(response([{ id: 9, name: 'Other', code: 'OTHER' }]))),
      [7],
    ),
  ).rejects.toThrow('不匹配')
})

it('resolves exact coupon codes and email addresses into the existing numeric order filters', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([{ id: 7, code: 'SAVE20' }]))
    .mockResolvedValueOnce(response([{ id: 9, email: 'user@fixture.invalid' }]))
    .mockResolvedValueOnce(response([{ id: 5, code: '12345' }]))
  const a = api(f)
  expect(await resolveCouponOrderSearch(a, ' SAVE20 ')).toEqual({ couponId: '7' })
  expect(await resolveCouponOrderSearch(a, ' USER@fixture.invalid ')).toEqual({ userId: '9' })
  expect(await resolveCouponOrderSearch(a, '码:12345')).toEqual({ couponId: '5' })
  expect(await resolveCouponOrderSearch(a, '9')).toEqual({ userId: '9' })
  expect(await resolveCouponOrderSearch(a, '券#7')).toEqual({ couponId: '7' })
  expect(f).toHaveBeenCalledTimes(3)
  expect(f.mock.calls.every(([url]) => !new URL(url).search)).toBe(true)
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'code', value: ['SAVE20'] }])
  expect(JSON.parse(f.mock.calls[1][1].body).filter).toEqual([
    { id: 'email', value: 'eq:user@fixture.invalid' },
  ])
})

it('does not widen a missing or mismatched coupon lookup to all orders', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([]))
    .mockResolvedValueOnce(response([{ id: 13, code: 'UNRELATED' }]))
    .mockResolvedValueOnce(response([]))
  const a = api(f)
  await expect(resolveCouponOrderSearch(a, 'MISSING')).rejects.toThrow('没找到这个优惠码')
  await expect(resolveCouponOrderSearch(a, 'MISMATCH')).rejects.toThrow('查询结果不匹配')
  await expect(resolveCouponOrderSearch(a, 'missing@fixture.invalid')).rejects.toThrow(
    '没找到这个邮箱',
  )
  expect(f).toHaveBeenCalledTimes(3)
})
