import { type RecordData, XboardApi, isRecord } from '@/api/client'
import { canonical, pick, differences, ReadbackError } from '@/domain/records'
import { requestValue } from '@/domain/request-text'
import { verifiedMutation } from '@/domain/mutation'
export { canonical, pick, differences, ReadbackError } from '@/domain/records'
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
  'relay_port',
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
export function nodeFormView(node: RecordData): RecordData {
  return {
    ...node,
    transfer_gib: node.transfer_enable == null ? null : Number(node.transfer_enable) / 1073741824,
  }
}
export function nodeFormChanges(original: RecordData, values: RecordData): RecordData {
  const changes = { ...values }
  if (Object.hasOwn(changes, 'transfer_gib')) {
    const value = changes.transfer_gib
    if (value == null) changes.transfer_enable = null
    else if (Number(value) === nodeFormView(original).transfer_gib)
      changes.transfer_enable = original.transfer_enable
    else {
      const bytes = Math.round(Number(value) * 1073741824)
      if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error('节点流量上限超出可准确保存的范围')
      changes.transfer_enable = bytes
    }
    delete changes.transfer_gib
  }
  if (changes.code === '') changes.code = null
  return changes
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
  if (
    ['vless', 'trojan'].includes(String(result.type)) &&
    Number(result.protocol_settings.tls) === 2 &&
    isRecord(result.protocol_settings.reality_settings)
  ) {
    const prior =
      isRecord(original.protocol_settings) && isRecord(original.protocol_settings.reality_settings)
        ? original.protocol_settings.reality_settings
        : {}
    for (const [key, label] of [
      ['public_key', 'Reality 公钥'],
      ['private_key', 'Reality 私钥'],
    ]) {
      const value = result.protocol_settings.reality_settings[key]
      if (original.id != null && value === prior[key]) continue
      if (value == null || value === '') continue
      if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}=?$/.test(value.trim()))
        throw Error(label + '格式不正确，请核对粘贴的密钥。')
    }
  }
  // The model emits an empty Mieru default, while the request middleware turns
  // empty strings into null and its optional string rule rejects that null.
  // Omit only this empty optional default; do not discard arbitrary fields.
  if (result.type === 'mieru' && result.protocol_settings.traffic_pattern === '') {
    result.protocol_settings = { ...result.protocol_settings }
    delete (result.protocol_settings as RecordData).traffic_pattern
  }
  if (result.transfer_enable != null && !Number.isSafeInteger(Number(result.transfer_enable)))
    throw Error('节点流量上限超出安全整数范围，已停止保存以避免精度丢失')
  return result
}
const normalized = (data: RecordData) => {
  const copy = { ...data }
  if (
    copy.type === 'mieru' &&
    isRecord(copy.protocol_settings) &&
    !Object.hasOwn(copy.protocol_settings, 'traffic_pattern')
  )
    copy.protocol_settings = { ...copy.protocol_settings, traffic_pattern: '' }
  for (const k of ['rate', 'transfer_enable', 'parent_id', 'machine_id', 'relay_port'])
    if (copy[k] !== undefined && copy[k] !== null) copy[k] = Number(copy[k])
  for (const k of ['port', 'server_port'])
    if (copy[k] !== undefined && copy[k] !== null) copy[k] = String(copy[k])
  for (const k of ['show', 'enabled', 'rate_time_enable'])
    if (copy[k] !== undefined && copy[k] !== null) copy[k] = Boolean(copy[k])
  return copy
}
export function nodeRequestDefaults(payload: RecordData): RecordData {
  const result = structuredClone(payload)
  if (isRecord(result.protocol_settings)) {
    const settings = result.protocol_settings
    if (
      isRecord(settings.utls) &&
      (settings.utls.fingerprint == null || settings.utls.fingerprint === '')
    )
      settings.utls.fingerprint = 'chrome'
    if (
      isRecord(settings.multiplex) &&
      (settings.multiplex.protocol == null || settings.multiplex.protocol === '')
    )
      settings.multiplex.protocol = 'yamux'
  }
  return result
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
  return verifiedMutation({
    write: () => api.admin('server/manage/save', payload),
    read: async () => {
      const saved = (await api.list('server/manage/getNodes')).find((n) => n.id === original.id)
      if (!saved) throw new ReadbackError(['节点不存在'])
      return saved
    },
    verify: (saved) => {
      const mismatch = differences(normalized(payload), normalized(saved))
      if (mismatch.length) {
        const request = requestValue(payload) as RecordData
        if (differences(normalized(request), normalized(saved)).length) {
          const normalizedMismatch = differences(
            normalized(nodeRequestDefaults(request)),
            normalized(saved),
          )
          if (normalizedMismatch.length) throw new ReadbackError(normalizedMismatch)
        }
      }
    },
  })
}
