import { isRecord, type RecordData } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/node'
export function flattenConfig(data: RecordData): RecordData {
  return Object.assign({}, ...Object.values(data).filter(isRecord))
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
