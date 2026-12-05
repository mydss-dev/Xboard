import type { RecordData } from '@/api/client'
export const routeActions: [string, string][] = [
  ['block', '禁止访问'],
  ['direct', '直连'],
  ['dns', '指定 DNS 解析'],
  ['proxy', '转发到标签'],
]
export function routePayload(values: RecordData): RecordData {
  const match = routeMatches(values.match).filter((line) => line.trim() !== '')
  if (!match.length) throw Error('匹配规则需要至少一条非空字符串')
  if (!routeActions.some(([key]) => key === values.action)) throw Error('请选择有效的路由动作')
  const needsValue = ['dns', 'proxy'].includes(String(values.action))
  if (needsValue && (typeof values.action_value !== 'string' || !values.action_value.trim()))
    throw Error(values.action === 'dns' ? '请填写 DNS 服务器' : '请填写出站标签')
  return { ...values, match, action_value: needsValue ? values.action_value : null }
}
export function routeMatches(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    throw Error('匹配规则须为字符串数组，请用JSON模式修正；不会自动改写未知格式')
  return [...value]
}
export function changeRouteMatch(
  value: unknown,
  index: number,
  action: 'remove' | 'up' | 'down' | 'edit',
  text = '',
) {
  const rows = routeMatches(value)
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) throw Error('匹配行已变化')
  if (action === 'edit') rows[index] = text
  else if (action === 'remove') rows.splice(index, 1)
  else {
    const to = index + (action === 'up' ? -1 : 1)
    if (to < 0 || to >= rows.length) return rows
    ;[rows[index], rows[to]] = [rows[to], rows[index]]
  }
  return rows
}
export function routeMatchKind(value: string) {
  return value.startsWith('geoip:')
    ? 'GeoIP'
    : value.startsWith('geosite:')
      ? 'GeoSite'
      : value.includes('/')
        ? 'IP/CIDR或原始规则'
        : '域名或原始规则'
}
