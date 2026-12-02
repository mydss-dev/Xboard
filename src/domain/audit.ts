import { isRecord, type XboardApi } from '@/api/client'

export const HIDDEN = '[已隐藏]'
const safeNumbers = new Set([
  'id',
  'admin_id',
  'user_id',
  'plan_id',
  'payment_id',
  'template_id',
  'current',
  'page',
  'page_size',
  'pageSize',
  'per_page',
  'limit',
  'sort',
  'status',
])
const safeBooleans = new Set([
  'enable',
  'enabled',
  'show',
  'renew',
  'is_admin',
  'is_staff',
  'is_banned',
])
const sensitive =
  /pass|secret|token|key|authorization|cookie|credential|private|code|email|phone|address|url|domain|host|content|message|text|uuid|config/i

// Deny unknown scalar values, including innocently named strings containing credentials.
// This is a display/cache boundary, not a substitute for server-side log minimization.
export function redactAudit(value: unknown, key = '', depth = 0): unknown {
  if (sensitive.test(key)) return HIDDEN
  if (depth > 8) return '[层级已省略]'
  if (value === null) return null
  if (Array.isArray(value))
    return value
      .slice(0, 30)
      .map((v) => redactAudit(v, key, depth + 1))
      .concat(value.length > 30 ? ['[其余项已省略]'] : [])
  if (isRecord(value)) {
    const entries = Object.entries(value)
    return Object.fromEntries(
      entries
        .slice(0, 60)
        .map(([k, v], i) => [
          /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) ? k : `[字段${i + 1}]`,
          redactAudit(v, k, depth + 1),
        ])
        .concat(entries.length > 60 ? [['[省略]', true]] : []),
    )
  }
  if (typeof value === 'number' && Number.isFinite(value) && safeNumbers.has(key)) return value
  if (typeof value === 'boolean' && safeBooleans.has(key)) return value
  return HIDDEN
}
function requestDetail(value: unknown) {
  if (typeof value === 'string') {
    if (value.length > 100_000) return '[数据过大，已隐藏]'
    try {
      value = JSON.parse(value)
    } catch {
      return '[非 JSON 请求数据，已隐藏]'
    }
  }
  return redactAudit(value)
}
function id(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}
function actionName(value: unknown) {
  return typeof value === 'string' &&
    /^[a-z][a-zA-Z0-9_]{0,45}\.[a-zA-Z][a-zA-Z0-9_]{0,45}$/.test(value)
    ? value
    : '[未知操作]'
}
function maskedEmail(value: unknown) {
  if (typeof value !== 'string') return '—'
  const match = /^([^@\s]+)@([^@\s]+)$/.exec(value)
  return match ? `${match[1][0]}***@${match[2].split('.')[0]?.[0] ?? '*'}***` : HIDDEN
}
function maskedIp(value: unknown) {
  if (typeof value !== 'string') return '—'
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(value)) return value.split('.').slice(0, 2).join('.') + '.*.*'
  if (/^[a-fA-F0-9:]+$/.test(value) && value.includes(':'))
    return value.split(':').slice(0, 2).join(':') + ':…'
  return HIDDEN
}
export function auditSummary(raw: unknown) {
  if (!isRecord(raw) || !id(raw.id)) throw Error('审计记录格式不匹配')
  const action = actionName(raw.action)
  return {
    id: id(raw.id)!,
    adminId: id(raw.admin_id),
    action,
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(
      String(raw.method),
    )
      ? String(raw.method)
      : '—',
    // Never retain the raw URI: it can include secure admin paths and query credentials.
    path: action === '[未知操作]' ? HIDDEN : `/api/…/${action.replace('.', '/')}`,
    admin: maskedEmail(isRecord(raw.admin) ? raw.admin.email : null),
    ip: maskedIp(raw.ip),
    createdAt:
      typeof raw.created_at === 'number' && Number.isFinite(raw.created_at) ? raw.created_at : null,
    request: requestDetail(raw.request_data),
  }
}
export type AuditRow = ReturnType<typeof auditSummary>
export type AuditFilters = {
  current: number
  pageSize: number
  action: string
  adminId: string
  keyword: string
}
export function auditQuery(filters: AuditFilters) {
  if (
    !Number.isSafeInteger(filters.current) ||
    filters.current < 1 ||
    ![10, 20, 50, 100].includes(filters.pageSize)
  )
    throw Error('分页参数无效')
  const action = filters.action.trim(),
    admin = filters.adminId.trim(),
    keyword = filters.keyword.trim()
  if (action && actionName(action) === '[未知操作]') throw Error('操作名称格式示例：user.update')
  if (admin && (!/^[1-9]\d*$/.test(admin) || !Number.isSafeInteger(Number(admin))))
    throw Error('管理员 ID 必须是正整数')
  if (keyword.length > 200) throw Error('关键词最多 200 个字符')
  const query = new URLSearchParams({
    current: String(filters.current),
    page_size: String(filters.pageSize),
  })
  if (action) query.set('action', action)
  if (admin) query.set('admin_id', admin)
  if (keyword) query.set('keyword', keyword)
  return query.toString()
}
export async function auditList(api: XboardApi, filters: AuditFilters, signal?: AbortSignal) {
  const body = await api.admin('system/getAuditLog?' + auditQuery(filters), undefined, {
    envelope: true,
    signal,
  })
  if (
    !isRecord(body) ||
    !Array.isArray(body.data) ||
    typeof body.total !== 'number' ||
    !Number.isSafeInteger(body.total) ||
    body.total < 0
  )
    throw Error('审计分页响应格式不匹配')
  return {
    data: body.data.map(auditSummary),
    total: body.total,
    lastPage: Math.max(1, Math.ceil(body.total / filters.pageSize)),
  }
}
