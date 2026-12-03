import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  userExportPayload,
  exportUserCsv,
  parseUserCsv,
  userCsvHeaders,
} from '../src/domain/user-operations'
import { couponBatchSeeds, createCouponBatch, couponBatchCsv } from '../src/domain/coupon-batch'
import { routeMatches, changeRouteMatch } from '../src/domain/route-match'
import { ReviewRequiredError } from '../src/domain/mutation'
const json = (data: unknown) => new Response(JSON.stringify({ data })),
  config = { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }
const page = (data: unknown[], total = data.length) =>
  new Response(JSON.stringify({ data, total, current_page: 1, per_page: 500, last_page: 1 }))
const row = (email: string) => [
  email,
  '0.00',
  '0.00',
  '1GB',
  '1GB',
  '长期有效',
  'Fixture',
  'https://subscription.fixture.invalid/token',
]
const csv = (rows: string[][]) =>
  new Response(
    '\uFEFF' +
      [userCsvHeaders, ...rows]
        .map((r) => r.map((v) => '"' + v.replaceAll('"', '""') + '"').join(','))
        .join('\r\n') +
      '\r\n',
    { headers: { 'Content-Type': 'text/csv' } },
  )
it('selected export is a sorted snapshot and never inherits filters', () => {
  const ids = [9, 1]
  expect(userExportPayload('selected', [{ id: 'email', value: 'like:other' }], ids)).toEqual({
    scope: 'selected',
    user_ids: [1, 9],
  })
  expect(ids).toEqual([9, 1])
})
it.each([
  [],
  [0],
  [1, 1],
  [Number.MAX_SAFE_INTEGER + 1],
  Array.from({ length: 501 }, (_, i) => i + 1),
])('invalid selection %# is rejected before fallback to all', (ids) =>
  expect(() => userExportPayload('selected', [], ids)).toThrow(),
)
it('selected CSV prechecks exact IDs and matches actual row identities', async () => {
  const f = vi
      .fn()
      .mockResolvedValueOnce(
        page([
          { id: 1, email: 'a@fixture.invalid' },
          { id: 9, email: 'z@fixture.invalid' },
        ]),
      )
      .mockResolvedValueOnce(csv([row('a@fixture.invalid'), row('z@fixture.invalid')])),
    result = await exportUserCsv(new XboardApi(config, '', f), 'selected', [], [9, 1])
  expect(result.count).toBe(2)
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'id', value: [1, 9] }])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ scope: 'selected', user_ids: [1, 9] })
  expect(parseUserCsv(await result.blob.text())).toHaveLength(3)
})
it.each([
  [{ id: 1, email: 'a@fixture.invalid' }],
  [{ id: 2, email: 'a@fixture.invalid' }],
  [{ id: 1 }],
])('deleted or wrong selected identity %# prevents CSV request', async (data) => {
  const f = vi.fn().mockResolvedValueOnce(page([data]))
  await expect(exportUserCsv(new XboardApi(config, '', f), 'selected', [], [1, 9])).rejects.toThrow(
    '选中用户',
  )
  expect(f).toHaveBeenCalledTimes(1)
})
it.each([
  ['other@fixture.invalid', 'z@fixture.invalid'],
  ['a@fixture.invalid', 'a@fixture.invalid'],
])('same count but wrong/duplicate email %# is rejected', async (first, second) => {
  const emails = [first, second]
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      page([
        { id: 1, email: 'a@fixture.invalid' },
        { id: 9, email: 'z@fixture.invalid' },
      ]),
    )
    .mockResolvedValueOnce(csv(emails.map(row)))
  await expect(exportUserCsv(new XboardApi(config, '', f), 'selected', [], [1, 9])).rejects.toThrow(
    '邮箱与选中用户不一致',
  )
})
const template = {
  name: 'Fixture, "batch"\nline',
  discount_input: 1.23,
  type: 1,
  started_at: 1796300000,
  ended_at: 1796900000,
  limit_use: 0,
  limit_use_with_user: null,
  limit_plan_ids: null,
  limit_period: [],
}
it('coupon seeds preserve rules and integer cents with unique exact known codes', () => {
  const seeds = couponBatchSeeds(template, 3, 'fixture-batch')
  expect(seeds.map((s) => s.code)).toEqual([
    'CPN_fixture-batch_001',
    'CPN_fixture-batch_002',
    'CPN_fixture-batch_003',
  ])
  expect(seeds.every((s) => s.value === 123 && s.limit_use === 0)).toBe(true)
  expect(seeds.every((s) => !Object.hasOwn(s, 'generate_count') && !Object.hasOwn(s, 'show'))).toBe(
    true,
  )
})
it.each([0, -1, 51, 1.5, NaN])('invalid coupon batch count %s makes no seeds', (count) =>
  expect(() => couponBatchSeeds(template, count)).toThrow(),
)
it('accepts the 50-coupon boundary with distinct codes and the same preserved rules', () => {
  const seeds = couponBatchSeeds(template, 50, 'fixture-limit')
  expect(new Set(seeds.map((s) => s.code)).size).toBe(50)
  expect(seeds.every((s) => s.value === 123 && s.limit_use === 0)).toBe(true)
})
it('coupon batch creates sequentially and every verified row is disabled', async () => {
  const records: RecordData[] = [],
    bodies: RecordData[] = []
  const f = vi.fn<typeof fetch>(async (url, opts) => {
    const p = new URL(String(url)).pathname,
      body = opts?.body ? JSON.parse(String(opts.body)) : {}
    if (p.endsWith('/coupon/fetch')) {
      const codes = body.filter?.find((v: RecordData) => v.id === 'code')?.value ?? []
      const found = records.filter((r) => codes.includes(r.code))
      return page(found)
    }
    if (p.endsWith('/coupon/generate')) {
      bodies.push(body)
      records.push({ ...body, id: records.length + 1, show: false })
      return json(true)
    }
    throw Error('Unexpected request')
  })
  const seeds = couponBatchSeeds(template, 2, 'fixture-batch'),
    verified: RecordData[] = []
  await createCouponBatch(new XboardApi(config, '', f), seeds, (r) => verified.push(r))
  expect(verified).toHaveLength(2)
  expect(
    bodies.every((p) => !Object.hasOwn(p, 'generate_count') && !Object.hasOwn(p, 'show')),
  ).toBe(true)
  expect(records.every((r) => r.show === false)).toBe(true)
})
it('coupon batch stops after a write error without retrying or creating the remainder', async () => {
  const f = vi.fn<typeof fetch>(async (url) => {
    if (String(url).endsWith('coupon/fetch')) return page([])
    return new Response(JSON.stringify({ message: 'private-error' }), { status: 500 })
  })
  await expect(
    createCouponBatch(
      new XboardApi(config, '', f),
      couponBatchSeeds(template, 3, 'fixture-batch'),
      () => {},
    ),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(f).toHaveBeenCalledTimes(2)
})
it('coupon partial failure retains only verified rows and never attempts a third code', async () => {
  const records: RecordData[] = [],
    verified: RecordData[] = [],
    writes: RecordData[] = []
  const f = vi.fn<typeof fetch>(async (url, options) => {
    const body = options?.body ? JSON.parse(String(options.body)) : {}
    if (String(url).endsWith('coupon/fetch'))
      return page(records.filter((r) => (body.filter?.[0]?.value ?? []).includes(r.code)))
    writes.push(body)
    if (writes.length === 2) return new Response('{"message":"private-fixture"}', { status: 500 })
    records.push({ ...body, id: 1, show: false })
    return json(true)
  })
  const seeds = couponBatchSeeds(template, 3, 'fixture-batch')
  await expect(
    createCouponBatch(new XboardApi(config, '', f), seeds, (r) => verified.push(r)),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(verified.map((r) => r.code)).toEqual(['CPN_fixture-batch_001'])
  expect(writes).toHaveLength(2)
  const recovery = await couponBatchCsv(seeds, verified, true).text(),
    completed = await couponBatchCsv(seeds, verified).text()
  expect(recovery).toContain('CPN_fixture-batch_003')
  expect(completed).not.toContain('CPN_fixture-batch_002')
})
it('batch rejects missing plan references before any coupon write', async () => {
  const f = vi.fn<typeof fetch>(async () => json([]))
  await expect(
    createCouponBatch(
      new XboardApi(config, '', f),
      couponBatchSeeds({ ...template, limit_plan_ids: [999] }, 1, 'fixture-batch'),
      () => {},
    ),
  ).rejects.toThrow('尚未创建')
  expect(f).toHaveBeenCalledTimes(1)
  expect(String(f.mock.calls[0][0])).toContain('plan/fetch')
})
it('coupon CSV preserves embedded commas, quotes and newlines', async () => {
  const seeds = couponBatchSeeds(template, 1, 'fixture-batch'),
    text = await couponBatchCsv(seeds, [{ ...seeds[0], id: 1, show: false }]).text()
  expect(text).toContain('"Fixture, ""batch""\nline"')
  expect(text).toContain('已禁用')
})
it('coupon CSV is escaped, formula-safe and distinguishes unconfirmed planned codes', async () => {
  const seeds = couponBatchSeeds({ ...template, name: '=formula' }, 2, 'fixture-batch'),
    blob = couponBatchCsv(seeds, [{ ...seeds[0], id: 1, show: false }], true),
    text = await blob.text()
  expect(text).toContain("'=formula")
  expect(text).toContain('未确认，请查询')
  expect(text).toContain('1.23')
  expect(text).toContain('CPN_fixture-batch_002')
  expect(text).toContain('以查询结果为准')
})
it('route row editor preserves unknown prefixes, duplicate entries and untouched originals', () => {
  const source = [' geosite:cn ', 'custom:leave\nraw', 'geoip:private', ' geosite:cn '],
    copy = routeMatches(source)
  expect(copy).toEqual(source)
  expect(changeRouteMatch(copy, 1, 'edit', 'example.com')).toEqual([
    source[0],
    'example.com',
    source[2],
    source[3],
  ])
  expect(source[1]).toBe('custom:leave\nraw')
  expect(changeRouteMatch(source, 2, 'up')).toEqual([source[0], source[2], source[1], source[3]])
})
it.each([null, {}, 'text', [1]])('route unknown format %# is not coerced to strings', (raw) =>
  expect(() => routeMatches(raw)).toThrow(),
)
it('route row remove and boundary moves do not reorder remaining entries', () => {
  expect(changeRouteMatch(['a', 'b', 'c'], 1, 'remove')).toEqual(['a', 'c'])
  expect(changeRouteMatch(['a'], 0, 'up')).toEqual(['a'])
  expect(() => changeRouteMatch(['a'], 2, 'edit', 'b')).toThrow()
})
