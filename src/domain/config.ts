import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { verifiedMutation } from '@/domain/mutation'
import { canonical, ReadbackError } from '@/domain/records'
export function flattenConfig(data: RecordData): RecordData {
  return Object.fromEntries(
    Object.values(data)
      .filter(isRecord)
      .flatMap((group) => Object.entries(group)),
  )
}
export async function saveConfig(api: XboardApi, source: RecordData, changes: RecordData) {
  const payload = configPayload(source, changes),
    fresh = await api.admin('config/fetch')
  if (!isRecord(fresh)) throw Error('配置响应格式错误')
  assertConfigFresh(source, fresh, Object.keys(payload))
  return verifiedMutation({
    write: () => api.admin('config/save', payload),
    read: async () => {
      const saved = await api.admin('config/fetch')
      if (!isRecord(saved)) throw new ReadbackError(['配置格式'])
      return saved
    },
    verify: (saved) => verifyConfig(payload, saved),
  })
}
export function configPayload(original: RecordData, changes: RecordData): RecordData {
  const flat = flattenConfig(original),
    payload: RecordData = {}
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(flat, key)) throw Error(`未知配置项：${key}`)
    try {
      payload[key] =
        Array.isArray(flat[key]) || isRecord(flat[key]) ? JSON.parse(String(value)) : value
    } catch {
      throw Error(`${key}：JSON 格式错误`)
    }
  }
  return payload
}
export function assertConfigFresh(original: RecordData, latest: RecordData, keys: string[]) {
  const a = flattenConfig(original),
    b = flattenConfig(latest)
  if (keys.some((k) => canonical(a[k]) !== canonical(b[k])))
    throw Error('配置已被其他操作更新，请重新加载')
}
export function verifyConfig(expected: RecordData, saved: RecordData) {
  const after = flattenConfig(saved)
  const mismatch = Object.keys(expected).filter((k) => {
    const a = expected[k],
      b = after[k]
    return a == null || b == null || typeof a === 'object' || typeof b === 'object'
      ? canonical(a) !== canonical(b)
      : String(a) !== String(b)
  })
  if (mismatch.length) throw new ReadbackError(mismatch)
}
