import { type RecordData, XboardApi, isRecord } from '@/api/client'
// 对照 Xboard b85bea1 ServerSave::getBaseRules；不回传关系对象和运行统计。
export const nodeKeys = [
  'id',
  'type',
  'spectific_key',
  'code',
  'show',
  'name',
  'group_ids',
  'route_ids',
  'parent_id',
  'machine_id',
  'enabled',
  'host',
  'port',
  'server_port',
  'tags',
  'excludes',
  'ips',
  'rate',
  'rate_time_enable',
  'rate_time_ranges',
  'custom_outbounds',
  'custom_routes',
  'cert_config',
  'protocol_settings',
  'transfer_enable',
] as const
export function pick(source: RecordData, keys: readonly string[]): RecordData {
  return Object.fromEntries(keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]))
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isRecord(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'undefined'
}
export function differences(expected: RecordData, actual: RecordData): string[] {
  return Object.keys(expected).filter((k) => canonical(expected[k]) !== canonical(actual[k]))
}
export function nodePayload(original: RecordData, changes: RecordData): RecordData {
  const result = pick({ ...original, ...changes }, nodeKeys)
  for (const field of ['name', 'host', 'port', 'server_port', 'type'])
    if (
      result[field] === null ||
      result[field] === undefined ||
      String(result[field]).trim() === ''
    )
      throw new Error(`${field} 不能为空`)
  if (!Number.isFinite(Number(result.rate)) || Number(result.rate) < 0)
    throw new Error('倍率必须是非负数')
  if (!isRecord(result.protocol_settings)) throw new Error('协议配置必须是 JSON 对象')
  return result
}
const normalized = (data: RecordData) => {
  const copy = { ...data }
  for (const k of ['rate', 'transfer_enable', 'parent_id', 'machine_id'])
    if (copy[k] !== undefined && copy[k] !== null) copy[k] = Number(copy[k])
  for (const k of ['port', 'server_port'])
    if (copy[k] !== undefined && copy[k] !== null) copy[k] = String(copy[k])
  for (const k of ['show', 'enabled', 'rate_time_enable'])
    if (copy[k] !== undefined && copy[k] !== null) copy[k] = Boolean(copy[k])
  return copy
}
export class ReadbackError extends Error {
  constructor(public keys: string[]) {
    super(`保存请求已返回，但回读存在差异：${keys.join('、')}。请重新加载核对。`)
    this.name = 'ReadbackError'
  }
}
export async function saveNode(api: XboardApi, original: RecordData, changes: RecordData) {
  const payload = nodePayload(original, changes)
  if (original.id == null) throw new Error('本阶段仅支持编辑已有节点')
  const latest = (await api.list('server/manage/getNodes')).find((n) => n.id === original.id)
  if (!latest) throw new Error('节点已不存在，请刷新列表')
  if (
    canonical(normalized(pick(latest, nodeKeys))) !==
    canonical(normalized(pick(original, nodeKeys)))
  )
    throw new Error('节点配置已被其他操作更新，请关闭编辑器并重新打开')
  await api.admin('server/manage/save', payload)
  const saved = (await api.list('server/manage/getNodes')).find((n) => n.id === original.id)
  if (!saved) throw new ReadbackError(['节点不存在'])
  const mismatch = differences(normalized(payload), normalized(saved))
  if (mismatch.length) throw new ReadbackError(mismatch)
  return saved
}
