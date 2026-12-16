import { type RecordData, XboardApi, isRecord } from '@/api/client'
import { canonical, pick, differences, ReadbackError } from '@/domain/records'
import { protocolSettingsForSave } from '@/domain/protocol'
import { certificateFields } from '@/domain/node-advanced-fields'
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
function realityKeys(settings: unknown): RecordData {
  return isRecord(settings) && isRecord(settings.reality_settings) ? settings.reality_settings : {}
}
function missingRealityKey(value: unknown) {
  return value == null || value === ''
}
export function hasNoRealityKeys(settings: unknown) {
  if (
    !isRecord(settings) ||
    (settings.reality_settings != null && !isRecord(settings.reality_settings))
  )
    return false
  const keys = realityKeys(settings)
  return missingRealityKey(keys.public_key) && missingRealityKey(keys.private_key)
}
function usesReality(type: unknown, settings: unknown) {
  return (
    ['vless', 'trojan'].includes(String(type)) && isRecord(settings) && Number(settings.tls) === 2
  )
}
export function canGenerateRealityKeys(type: unknown, settings: unknown, priorSettings: unknown) {
  return (
    usesReality(type, settings) && hasNoRealityKeys(settings) && hasNoRealityKeys(priorSettings)
  )
}
function blankShortId(value: unknown) {
  return value == null || (typeof value === 'string' && !value.trim())
}
export function canGenerateRealityShortId(type: unknown, settings: unknown, original?: RecordData) {
  if (!usesReality(type, settings)) return false
  const keys = realityKeys(settings)
  const prior = realityKeys(original?.protocol_settings)
  if (!blankShortId(keys.short_id) || !blankShortId(prior.short_id)) return false
  if (canGenerateRealityKeys(type, settings, original?.protocol_settings ?? {})) return true
  if (missingRealityKey(keys.public_key) || missingRealityKey(keys.private_key)) return false
  return !usesReality(original?.type, original?.protocol_settings) || canonical(keys) !== canonical(prior)
}

export async function prepareRealityKeys(payload: RecordData, original?: RecordData) {
  const settings = payload.protocol_settings
  if (!usesReality(payload.type, settings) || !isRecord(settings)) return payload
  const keys = realityKeys(settings)
  const prior = realityKeys(original?.protocol_settings)
  const activation = !usesReality(original?.type, original?.protocol_settings)
  const generateKeys = canGenerateRealityKeys(payload.type, settings, original?.protocol_settings ?? {})
  const keysChanged = keys.public_key !== prior.public_key || keys.private_key !== prior.private_key
  if (!generateKeys && (activation || keysChanged) &&
      (missingRealityKey(keys.public_key) || missingRealityKey(keys.private_key))) {
    if (original && hasNoRealityKeys(settings))
      throw Error('不能清空已有的 Reality 密钥，请保留原值或填写完整的新密钥对。')
    throw Error('Reality 公钥和私钥请一并填写，或在没有旧密钥时两项都留空。')
  }

  const shortChanged = keys.short_id !== prior.short_id
  const generateId = canGenerateRealityShortId(payload.type, settings, original)
  if (!generateId && blankShortId(keys.short_id) && !blankShortId(prior.short_id))
    throw Error('不能清空已有的 Short ID，请保留原值或填写新值。')
  if (!blankShortId(keys.short_id) && (activation || shortChanged || generateKeys) &&
      (typeof keys.short_id !== 'string' || !/^(?:[a-f\d]{2}){1,8}$/i.test(keys.short_id.trim())))
    throw Error('Short ID 必须是 2 到 16 位、长度为偶数的十六进制字符。')

  if (!generateKeys && !generateId) return payload
  const next = { ...keys }
  if (generateKeys) {
    let key: JsonWebKey
    try {
      const pair = await crypto.subtle.generateKey('X25519', true, ['deriveBits'])
      key = await crypto.subtle.exportKey('jwk', pair.privateKey)
    } catch {
      throw Error('当前浏览器无法生成 Reality 密钥，请更新浏览器或填写已有密钥对。')
    }
    if (!key.x || !key.d) throw Error('未能生成完整的 Reality 密钥对，请重试。')
    next.public_key = key.x
    next.private_key = key.d
  }
  if (generateId)
    next.short_id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
  return { ...payload, protocol_settings: { ...settings, reality_settings: next } }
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
  if (result.rate == null || result.rate === '' || !Number.isFinite(Number(result.rate)) || Number(result.rate) < 0)
    throw new Error('倍率必须是非负数')
  if (!isRecord(result.protocol_settings)) throw new Error('协议配置必须是 JSON 对象')
  const settings = protocolSettingsForSave(String(result.type), result.protocol_settings)
  result.protocol_settings = settings
  const existing = original.id != null
  const previous = existing && isRecord(original.protocol_settings) ? original.protocol_settings : {}
  const missing = (value: unknown) => value == null || (typeof value === 'string' && !value.trim())
  if (result.type === 'socks' && Number(settings.tls) !== 0 && !missing(settings.tls) &&
      (!existing || Number(settings.tls) !== Number(previous.tls))) {
    throw Error('SOCKS 节点不支持在面板开启 TLS。')
  }
  const requiredProtocolFields: Record<string, [string, string][]> = {
    shadowsocks: [['cipher', '加密方式']],
    vless: [['tls', '安全层'], ['network', '传输协议']],
    vmess: [['tls', '安全层'], ['network', '传输协议']],
    trojan: [['network', '传输协议']],
    hysteria: [['version', '协议版本']],
    http: [['tls', '安全层']],
    naive: [['tls', '安全层']],
    mieru: [['transport', '传输方式']],
  }
  for (const [key, label] of requiredProtocolFields[String(result.type)] ?? [])
    if (missing(settings[key])) throw Error(`${label}不能为空`)
  if (result.type === 'hysteria' && isRecord(settings.obfs) &&
      [true, 1, '1'].includes(settings.obfs.open as boolean | number | string) &&
      (!existing || canonical(settings.obfs) !== canonical(previous.obfs)) &&
      missing(settings.obfs.password)) {
    throw Error('混淆密码不能为空')
  }
  if (usesReality(result.type, settings)) {
    const reality = isRecord(settings.reality_settings) ? settings.reality_settings : {}
    const prior = isRecord(previous.reality_settings) ? previous.reality_settings : {}
    if (missing(reality.server_name) &&
        (!usesReality(original.type, previous) ||
          canGenerateRealityKeys(result.type, settings, previous) ||
          !missing(prior.server_name))) {
      throw Error('Reality 目标域名不能为空')
    }
    if (!missing(reality.server_port) && (!existing || reality.server_port !== prior.server_port)) {
      const port = Number(reality.server_port)
      if (!/^\d+$/.test(String(reality.server_port)) || !Number.isInteger(port) || port < 1 || port > 65535)
        throw Error('Reality 目标端口必须是 1 到 65535 的整数')
    }
  }
  if (Array.isArray(result.rate_time_ranges) && canonical(result.rate_time_ranges) !== canonical(existing ? original.rate_time_ranges : undefined)) {
    for (const row of result.rate_time_ranges)
      if (isRecord(row) && missing(row.rate)) throw Error('分时倍率不能为空')
  }
  const cert = result.cert_config
  if (isRecord(cert) && (!existing || canonical(cert) !== canonical(original.cert_config))) {
    for (const field of certificateFields(cert))
      if (field.required && missing(cert[field.key])) throw Error(`${field.label}不能为空`)
  }
  if (
    ['vless', 'trojan'].includes(String(result.type)) &&
    Number(settings.tls) === 2 &&
    isRecord(settings.reality_settings)
  ) {
    const prior =
      isRecord(original.protocol_settings) && isRecord(original.protocol_settings.reality_settings)
        ? original.protocol_settings.reality_settings
        : {}
    for (const [key, label] of [
      ['public_key', 'Reality 公钥'],
      ['private_key', 'Reality 私钥'],
    ]) {
      const value = settings.reality_settings[key]
      if (existing && usesReality(original.type, previous) && value === prior[key]) continue
      if (value == null || value === '') continue
      if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}=?$/.test(value.trim()))
        throw Error(label + '格式不正确，请核对粘贴的密钥。')
    }
  }
  // The model emits an empty Mieru default, while the request middleware turns
  // empty strings into null and its optional string rule rejects that null.
  // Omit only this empty optional default; do not discard arbitrary fields.
  if (result.type === 'mieru' && typeof settings.traffic_pattern === 'string' && !settings.traffic_pattern.trim()) {
    result.protocol_settings = { ...settings }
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
// Eloquent round-trips network settings through PHP associative arrays.
// A JSON object with zero keys then comes back as an empty array; missing keys
// and nonempty values still have to match. Do not change the submitted data.
export function nodeTransportReadbackShape(node: RecordData): RecordData {
  const settings = node.protocol_settings
  if (!['vless', 'vmess', 'trojan'].includes(String(node.type)) ||
      !isRecord(settings) || !Object.hasOwn(settings, 'network_settings')) return node
  function normalizeEmptyMaps(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(normalizeEmptyMaps)
    if (!isRecord(value)) return value
    const entries = Object.entries(value)
    return entries.length
      ? Object.fromEntries(entries.map(([key, item]) => [key, normalizeEmptyMaps(item)]))
      : []
  }
  return {
    ...node,
    protocol_settings: { ...settings, network_settings: normalizeEmptyMaps(settings.network_settings) },
  }
}

function withTlsReadbackDefaults(request: RecordData, saved: RecordData): RecordData {
  const requested = request.protocol_settings
  const returned = saved.protocol_settings
  if (!isRecord(requested) || !isRecord(returned)) return request

  // Only accept exact defaults from Server model for omitted optional fields.
  // Explicit fields must still be present and match the request.
  const reality = usesReality(request.type, requested)
  const standard = ['vless', 'vmess', 'trojan', 'http', 'naive'].includes(String(request.type)) &&
    Number(requested.tls) === 1
  if (!reality && !standard) return request
  const key = reality ? 'reality_settings' : 'tls_settings'
  const source = requested[key]
  const actual = returned[key]
  if (!isRecord(source) || !isRecord(actual)) return request

  const defaults: RecordData = reality
    ? { allow_insecure: false, server_port: null, short_id: null }
    : { allow_insecure: false, server_name: null, ech: null }
  const reconciled = { ...source }
  for (const [field, value] of Object.entries(defaults))
    if (!Object.hasOwn(source, field) && Object.hasOwn(actual, field) && actual[field] === value)
      reconciled[field] = value
  return { ...request, protocol_settings: { ...requested, [key]: reconciled } }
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
  const payload = await prepareRealityKeys(nodePayload(original, changes), original)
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
      const actual = normalized(nodeTransportReadbackShape(saved))
      const compare = (expected: RecordData) =>
        differences(normalized(nodeTransportReadbackShape(expected)), actual)
      if (!compare(payload).length) return
      const request = requestValue(payload) as RecordData
      if (!compare(request).length) return
      const mismatch = compare(withTlsReadbackDefaults(nodeRequestDefaults(request), saved))
      if (mismatch.length) throw new ReadbackError(mismatch)
    },
  })
}
