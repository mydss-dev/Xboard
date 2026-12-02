import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { canonicalEmail, toCents } from '@/domain/user'
export const orderStatuses = ['待支付', '开通中', '已取消', '已完成', '已折抵']
export const orderPeriods: [string, string][] = [
  ['month_price', '月付'],
  ['quarter_price', '季付'],
  ['half_year_price', '半年付'],
  ['year_price', '年付'],
  ['two_year_price', '两年付'],
  ['three_year_price', '三年付'],
  ['onetime_price', '一次性'],
  ['reset_price', '重置流量'],
]
export function defaultOrderAmount(plan: RecordData | undefined, period: unknown): number | null {
  const key = (
    {
      month_price: 'monthly',
      quarter_price: 'quarterly',
      half_year_price: 'half_yearly',
      year_price: 'yearly',
      two_year_price: 'two_yearly',
      three_year_price: 'three_yearly',
      onetime_price: 'onetime',
      reset_price: 'reset_traffic',
    } as Record<string, string>
  )[String(period)]
  const raw = plan && isRecord(plan.prices) && key ? plan.prices[key] : null
  return raw != null && raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0
    ? Number(raw)
    : null
}
export async function orderDetail(api: XboardApi, id: unknown): Promise<RecordData> {
  const data = await api.admin('order/detail', { id }, { mutating: false })
  if (!isRecord(data) || Number(data.id) !== Number(id)) throw Error('订单详情响应不匹配')
  return data
}
export async function changeOrderState(
  api: XboardApi,
  original: RecordData,
  action: 'paid' | 'cancel',
) {
  const latest = await orderDetail(api, original.id)
  if (latest.trade_no !== original.trade_no || Number(latest.status) !== 0)
    throw Error('订单状态已变化，只有待支付订单可执行此操作')
  return verifiedMutation({
    write: () => api.admin('order/' + action, { trade_no: original.trade_no }),
    read: () => orderDetail(api, original.id),
    verify: (saved) => {
      if (action === 'cancel' ? Number(saved.status) !== 2 : ![1, 3].includes(Number(saved.status)))
        throw new ReadbackError(['订单状态'])
    },
  })
}
export async function updateCommission(api: XboardApi, original: RecordData, status: number) {
  if (![0, 1, 3].includes(status)) throw Error('佣金状态无效')
  const latest = await orderDetail(api, original.id)
  if (Number(latest.commission_status) !== Number(original.commission_status))
    throw Error('佣金状态已变化，请重新加载')
  if (Number(latest.commission_status) === 2) throw Error('已结算佣金不允许再次修改')
  if (
    status === 1 &&
    (![3, 4].includes(Number(latest.status)) ||
      !latest.invite_user_id ||
      Number(latest.commission_balance) <= 0)
  )
    throw Error('只能确认已完成订单的有效佣金')
  return verifiedMutation({
    write: () =>
      api.admin('order/update', { trade_no: original.trade_no, commission_status: status }),
    read: () => orderDetail(api, original.id),
    verify: (saved) => {
      if (
        status === 1
          ? ![1, 2].includes(Number(saved.commission_status))
          : Number(saved.commission_status) !== status
      )
        throw new ReadbackError(['佣金状态'])
    },
  })
}
export async function assignOrder(api: XboardApi, input: RecordData) {
  const email = canonicalEmail(input.email),
    total_amount = toCents(input.amount)
  if (total_amount < 0) throw Error('订单金额不能为负数')
  if (
    !orderPeriods.some(([key]) => key === input.period) ||
    !Number.isSafeInteger(Number(input.plan_id)) ||
    Number(input.plan_id) <= 0
  )
    throw Error('请选择有效套餐和周期')
  let trade: string | undefined
  return verifiedMutation({
    write: async () => {
      const result = await api.admin('order/assign', {
        email,
        plan_id: Number(input.plan_id),
        total_amount,
        period: input.period,
      })
      if (typeof result === 'string') trade = result
      return result
    },
    read: async () => {
      if (!trade) throw new ReadbackError(['未返回订单号'])
      const rows = await api.paged('order', {
        current: 1,
        pageSize: 10,
        filter: [{ id: 'trade_no', value: 'eq:' + trade }],
      })
      const row = rows.data.find((r) => r.trade_no === trade)
      if (!row) throw new ReadbackError(['未找到新增订单'])
      return orderDetail(api, row.id)
    },
    verify: (saved) => {
      if (
        Number(saved.total_amount) !== total_amount ||
        Number(saved.plan_id) !== Number(input.plan_id) ||
        !isRecord(saved.user) ||
        saved.user.email !== email ||
        Number(saved.status) !== 0
      )
        throw new ReadbackError(['新增订单内容'])
    },
  })
}
