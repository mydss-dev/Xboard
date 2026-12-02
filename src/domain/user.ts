import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
export const userKeys = [
  'email',
  'transfer_enable',
  'expired_at',
  'banned',
  'plan_id',
  'commission_rate',
  'discount',
  'is_admin',
  'is_staff',
  'u',
  'd',
  'balance',
  'commission_type',
  'commission_balance',
  'remarks',
  'speed_limit',
  'device_limit',
] as const
const moneyKeys = ['balance', 'commission_balance']
export function canonicalEmail(input: unknown): string {
  const value = String(input ?? '')
      .trim()
      .normalize('NFC')
      .toLowerCase(),
    at = value.lastIndexOf('@')
  if (at < 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw Error('邮箱格式错误')
  const result = value.slice(0, at + 1) + new URL('https://' + value.slice(at + 1)).hostname
  if (result.length > 64) throw Error('邮箱不能超过 64 个字符')
  return result
}
export function toCents(value: unknown): number {
  const text = String(value ?? '').trim()
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw Error('金额最多保留两位小数')
  const number = Math.round(Number(text) * 100)
  if (!Number.isSafeInteger(number)) throw Error('金额超出可处理范围')
  return number
}
export function userView(raw: RecordData): RecordData {
  const view: RecordData = { ...raw, transfer_gib: Number(raw.transfer_enable ?? 0) / 1073741824 }
  for (const key of moneyKeys) view[key] = raw[key] == null ? 0 : Number(raw[key]) / 100
  return view
}
export function userPayload(original: RecordData, changes: RecordData): RecordData {
  if (!Number.isSafeInteger(Number(original.id))) throw Error('用户 ID 无效')
  if (!Object.hasOwn(original, 'invite_user_id')) throw Error('接口未返回邀请关系，已停止保存')
  const payload: RecordData = { id: original.id, ...pick(changes, userKeys) }
  if (Object.hasOwn(changes, 'transfer_gib')) {
    const bytes = Number(changes.transfer_gib) * 1073741824
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error('流量额度需对应非负整数字节')
    payload.transfer_enable = bytes
  }
  for (const key of moneyKeys)
    if (Object.hasOwn(payload, key)) {
      toCents(payload[key])
      payload[key] = Number(payload[key])
    }
  if (Object.hasOwn(payload, 'email')) payload.email = canonicalEmail(payload.email)
  // UserController::update 会无条件设置邀请人。每次携带原邀请邮箱，关系变更走独立接口。
  if (original.invite_user_id != null) {
    if (!isRecord(original.invite_user) || typeof original.invite_user.email !== 'string')
      throw Error('无法确认现有邀请关系，已停止保存')
    payload.invite_user_email = original.invite_user.email
  } else payload.invite_user_email = null
  return payload
}
export async function userDetail(api: XboardApi, id: unknown): Promise<RecordData> {
  const data = await api.admin('user/getUserInfoById?id=' + encodeURIComponent(String(id)))
  if (!isRecord(data) || Number(data.id) !== Number(id)) throw Error('用户详情响应不匹配')
  return data
}
export async function findUser(api: XboardApi, email: string) {
  const result = await api.paged('user', {
    current: 1,
    pageSize: 10,
    filter: [{ id: 'email', value: 'eq:' + canonicalEmail(email) }],
  })
  return result.data.find((row) => row.email === canonicalEmail(email))
}
export async function saveUser(api: XboardApi, original: RecordData, changes: RecordData) {
  const payload = userPayload(original, changes),
    latest = await userDetail(api, original.id)
  const checked = [...Object.keys(pick(payload, userKeys)), 'invite_user_id']
  const before = pick(original, checked),
    fresh = pick(latest, checked)
  if (equivalent(before, fresh).length) throw Error('用户资料已被其他操作更新，请重新加载后编辑')
  const expected: RecordData = {
    ...pick(payload, userKeys),
    invite_user_id: original.invite_user_id,
  }
  for (const key of moneyKeys)
    if (Object.hasOwn(payload, key)) expected[key] = toCents(payload[key])
  return verifiedMutation({
    write: () => api.admin('user/update', payload),
    read: () => userDetail(api, original.id),
    verify: (saved) => {
      const diff = equivalent(expected, saved)
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function createUser(api: XboardApi, input: RecordData) {
  const email = canonicalEmail(input.email),
    at = email.lastIndexOf('@')
  if (typeof input.password !== 'string' || input.password.length < 8) throw Error('密码至少 8 位')
  if (await findUser(api, email)) throw Error('邮箱已存在')
  const payload: RecordData = {
    email_prefix: email.slice(0, at),
    email_suffix: email.slice(at + 1),
    password: input.password,
    ...pick(input, ['plan_id', 'expired_at']),
  }
  return verifiedMutation({
    write: () => api.admin('user/generate', payload),
    read: async () => {
      const row = await findUser(api, email)
      if (!row) throw new ReadbackError(['未找到新增用户'])
      return userDetail(api, row.id)
    },
    verify: (saved) => {
      if (saved.email !== email) throw new ReadbackError(['邮箱'])
      if (payload.plan_id != null && Number(saved.plan_id) !== Number(payload.plan_id))
        throw new ReadbackError(['套餐'])
      if (payload.expired_at != null && Number(saved.expired_at) !== Number(payload.expired_at))
        throw new ReadbackError(['到期时间'])
    },
  })
}
export async function removeUser(api: XboardApi, original: RecordData) {
  const fresh = await userDetail(api, original.id)
  if (fresh.email !== original.email) throw Error('用户身份已变化，请重新查询')
  return verifiedMutation({
    write: () => api.admin('user/destroy', { id: original.id }),
    read: () =>
      api.paged('user', {
        current: 1,
        pageSize: 1,
        filter: [{ id: 'id', value: 'eq:' + original.id }],
      }),
    verify: (saved) => {
      if (saved.total !== 0) throw new ReadbackError(['用户仍然存在'])
    },
  })
}
export async function resetUserSecret(api: XboardApi, id: unknown) {
  const before = await userDetail(api, id)
  if (typeof before.uuid !== 'string' || typeof before.token !== 'string')
    throw Error('接口未提供可核对的凭据标识')
  return verifiedMutation({
    write: () => api.admin('user/resetSecret', { id }),
    read: () => userDetail(api, id),
    verify: (saved) => {
      if (saved.uuid === before.uuid || saved.token === before.token)
        throw new ReadbackError(['凭据未更新'])
    },
  })
}
export async function setUserInviter(api: XboardApi, id: unknown, inviterId: unknown) {
  const expected = inviterId === '' || inviterId == null ? null : Number(inviterId)
  if (expected !== null && (!Number.isSafeInteger(expected) || expected === Number(id)))
    throw Error('邀请人 ID 无效，不能选择自己')
  return verifiedMutation({
    write: () => api.admin('user/setInviteUser', { id, invite_user_id: expected }),
    read: () => userDetail(api, id),
    verify: (saved) => {
      if ((saved.invite_user_id ?? null) !== expected) throw new ReadbackError(['邀请关系'])
    },
  })
}
