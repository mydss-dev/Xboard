import { type RecordData, type XboardApi } from '@/api/client'
import { couponPayload, newCoupon, saveCoupon } from '@/domain/coupon'
import { ReviewRequiredError } from '@/domain/mutation'
export function couponBatchSeeds(
  template: RecordData,
  count: number,
  batchId = crypto.randomUUID().replaceAll('-', ''),
) {
  if (!Number.isInteger(count) || count < 1 || count > 50) throw Error('单批生成数量须为1–50')
  if (!/^[A-Za-z0-9_-]{8,36}$/.test(batchId)) throw Error('批次标识无效')
  const base = couponPayload(newCoupon(), template)
  return Array.from({ length: count }, (_, i) => ({
    ...base,
    code: 'CPN_' + batchId + '_' + String(i + 1).padStart(3, '0'),
  }))
}
export async function createCouponBatch(
  api: XboardApi,
  seeds: RecordData[],
  onVerified: (row: RecordData) => void,
) {
  if (!seeds.length || seeds.length > 50 || new Set(seeds.map((s) => s.code)).size !== seeds.length)
    throw Error('批次清单无效')
  // Validate the entire proposed batch before its first write.
  for (const seed of seeds) couponPayload(newCoupon(), seed)
  const refs = [
    ...new Set(
      seeds.flatMap((s) => (Array.isArray(s.limit_plan_ids) ? s.limit_plan_ids.map(Number) : [])),
    ),
  ]
  if (refs.length) {
    const plans = await api.list('plan/fetch')
    if (refs.some((id) => !plans.some((p) => p.id === id)))
      throw Error('所选套餐已不存在，尚未创建任何券')
  }
  for (const seed of seeds) {
    try {
      onVerified(await saveCoupon(api, seed, {}))
    } catch {
      throw new ReviewRequiredError(
        Error(
          '批量生成已停止，可能存在部分成功或未确认记录。请下载核对清单并按优惠码查询，勿重新生成整批',
        ),
      )
    }
  }
}
export function couponBatchCsv(seeds: RecordData[], verified: RecordData[], recovery = false) {
  const rows: (string | number)[][] = [
    [
      '状态',
      '名称',
      '优惠类型',
      '金额或减免比例',
      '开始时间戳',
      '结束时间戳',
      '剩余总次数',
      '每用户次数',
      '套餐ID',
      '周期',
      '优惠码',
      '启用状态',
    ],
  ]
  for (const seed of recovery ? seeds : verified) {
    const row = verified.find((r) => r.code === seed.code) ?? seed,
      known = verified.some((r) => r.code === seed.code)
    rows.push([
      known ? '已回读确认' : '未确认，请查询',
      String(row.name),
      Number(row.type) === 1 ? '金额（元）' : '减免比例（%）',
      Number(row.type) === 1 ? (Number(row.value) / 100).toFixed(2) : String(row.value),
      String(row.started_at),
      String(row.ended_at),
      row.limit_use == null ? '不限' : String(row.limit_use),
      row.limit_use_with_user == null ? '不限' : String(row.limit_use_with_user),
      JSON.stringify(row.limit_plan_ids),
      JSON.stringify(row.limit_period),
      String(row.code),
      known ? '已禁用' : '以查询结果为准',
    ])
  }
  const text =
    rows
      .map((row) =>
        row
          .map((cell) => {
            const value = String(cell)
            return (
              '"' +
              (/^[\s\uFEFF]*[=+\-@]/.test(value) ? "'" + value : value).replaceAll('"', '""') +
              '"'
            )
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  return new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' })
}
