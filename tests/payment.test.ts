import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  paymentList,
  paymentFeeLabel,
  paymentDetail,
  paymentMethods,
  paymentForm,
  paymentPayload,
  savePayment,
  togglePayment,
  removePayment,
  sortPayments,
} from '../src/domain/payment'
import { requiresReview } from '../src/domain/mutation'
const api = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'test' }, '', f),
  json = (data: unknown) => new Response(JSON.stringify({ data }))
const row = {
  id: 8,
  uuid: 'fixture-id',
  name: 'fixture',
  payment: 'EPay',
  enable: false,
  sort: 3,
  icon: null,
  notify_domain: null,
  handling_fee_fixed: 123,
  handling_fee_percent: '1.25',
  config: {
    url: 'https://preview.invalid',
    key: 'fixture-only',
    extra: { zero: 0, off: false, unset: null },
  },
}
it('keeps payment list credentials out of the cache-facing summary, but loads exact full detail on demand', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([row]))
    .mockResolvedValueOnce(json([row]))
  expect((await paymentList(api(f)))[0]).not.toHaveProperty('config')
  expect((await paymentDetail(api(f), 8)).config).toEqual(row.config)
})
it('normalizes sparse gateway arrays and marks POST form loading as read-only', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json({ '0': 'EPay', '2': 'BTCPay' }))
    .mockResolvedValueOnce(json({ key: { type: 'string', value: 'fixture' } }))
  expect(await paymentMethods(api(f))).toEqual(['EPay', 'BTCPay'])
  await paymentForm(api(f), 'EPay', 8)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ payment: 'EPay', id: 8 })
  const interrupted = vi.fn().mockRejectedValue(new Error('network'))
  try {
    await paymentForm(api(interrupted), 'EPay')
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(false)
  }
})
it('converts only fixed fees from yuan to integer cents and preserves nested config types', () => {
  const p = paymentPayload(row, { name: 'changed', fixed_yuan: '0.29' }, row.config)
  expect(p.handling_fee_fixed).toBe(29)
  expect(p.config).toEqual(row.config)
  expect(p).not.toHaveProperty('enable')
  expect(p).not.toHaveProperty('sort')
  expect(() => paymentPayload(row, { fixed_yuan: '1.001' }, row.config)).toThrow('两位小数')
  expect(() => paymentPayload(row, { handling_fee_percent: 101 }, row.config)).toThrow('0 至 100')
})
it('allows the original gateway switch and notification path, while rejecting unsafe addresses', () => {
  expect(
    paymentPayload(
      row,
      { payment: 'BTCPay', notify_domain: 'https://preview.invalid/path' },
      { store: 'new' },
    ),
  ).toMatchObject({
    payment: 'BTCPay',
    notify_domain: 'https://preview.invalid/path',
    config: { store: 'new' },
  })
  for (const notify_domain of ['javascript:alert(1)', 'https://name:secret@preview.invalid'])
    expect(() => paymentPayload(row, { notify_domain }, row.config)).toThrow()
})
it('does not drop an untouched key or advanced config when saving a display-name change', async () => {
  const changed = { ...row, name: 'renamed' }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([row]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([changed]))
  expect((await savePayment(api(f), row, { name: 'renamed' }, row.config)).name).toBe('renamed')
  const body = JSON.parse(f.mock.calls[1][1].body)
  expect(body.config).toEqual(row.config)
  expect(body).not.toHaveProperty('enable')
})
it('blocks stale secrets before issuing a payment save', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(json([{ ...row, config: { ...row.config, key: 'changed-elsewhere' } }]))
  await expect(savePayment(api(f), row, { name: 'renamed' }, row.config)).rejects.toThrow(
    '配置已变化',
  )
  expect(f).toHaveBeenCalledOnce()
})
it('treats silent key loss after an acknowledged save as review-required', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([row]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...row, config: { url: 'https://preview.invalid' } }]))
  try {
    await savePayment(api(f), row, {}, row.config)
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
})
it('verifies a new exact candidate using backend defaults and refuses ambiguous duplicate creation', async () => {
  const input = { ...row, id: undefined }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...row, enable: true }]))
  expect((await savePayment(api(f), input, {}, row.config)).id).toBe(8)
  const ambiguous = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([row, { ...row, id: 9 }]))
  await expect(savePayment(api(ambiguous), input, {}, row.config)).rejects.toThrow('唯一确认')
})
it('uses the actual flip-state endpoint with an exact ID, not an unsupported enable payload', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([row]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...row, enable: true }]))
  await togglePayment(api(f), row)
  expect(f.mock.calls[1][0]).toContain('/payment/show')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 8 })
})
it('stops a stale or interrupted toggle instead of blindly flipping twice', async () => {
  const stale = vi.fn().mockResolvedValue(json([{ ...row, enable: true }]))
  await expect(togglePayment(api(stale), row)).rejects.toThrow('已变化')
  expect(stale).toHaveBeenCalledOnce()
  const interrupted = vi
    .fn()
    .mockResolvedValueOnce(json([row]))
    .mockRejectedValueOnce(new Error('network'))
  try {
    await togglePayment(api(interrupted), row)
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(interrupted).toHaveBeenCalledTimes(2)
})
it('deletes an enabled channel through the original drop API without invented order checks', async () => {
  const enabled = { ...row, enable: true },
    f = vi
      .fn()
      .mockResolvedValueOnce(json([enabled]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([]))
  expect(await removePayment(api(f), enabled)).toEqual([])
  expect(f.mock.calls[1][0]).toContain('/payment/drop')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: row.id })
  expect(f.mock.calls.every(([url]) => !String(url).includes('/order/'))).toBe(true)
})

it('sorts the full fresh payment set using the ids-object contract', async () => {
  const rows = [row, { ...row, id: 9, sort: 4 }],
    f = vi
      .fn()
      .mockResolvedValueOnce(json(rows))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([...rows].reverse()))
  await sortPayments(api(f), rows, [9, 8])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ ids: [9, 8] })
  await expect(sortPayments(api(vi.fn()), rows, [8])).rejects.toThrow('完整渠道集合')
})

it('shows payment fees without mistaking malformed values for free payment', () => {
  expect(paymentFeeLabel(null, undefined)).toBe('免手续费')
  expect(paymentFeeLabel('0', '0.00')).toBe('免手续费')
  expect(paymentFeeLabel(125, null)).toBe('1.25 元')
  expect(paymentFeeLabel(null, '2.50')).toBe('2.5%')
  expect(paymentFeeLabel(125, '2.50')).toBe('1.25 元 + 2.5%')
  expect(paymentFeeLabel('unknown', 0)).toBe('手续费数据异常')
  expect(paymentFeeLabel(0, -1)).toBe('手续费数据异常')
})
