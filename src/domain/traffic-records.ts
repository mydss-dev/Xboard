import { ApiError, isRecord, records, type XboardApi } from '@/api/client'
import {
  metric,
  dayRange,
  positiveId,
  maskedUser,
  queryString,
  validatePage,
} from '@/domain/statistics'
export const resetTypes: [string, string][] = [
  ['monthly', '按月'],
  ['first_day_month', '每月1日'],
  ['yearly', '按年'],
  ['first_day_year', '每年1月1日'],
  ['manual', '手动'],
  ['purchase', '购买'],
]
export const resetSources: [string, string][] = [
  ['auto', '自动'],
  ['manual', '手动'],
  ['api', 'API'],
  ['cron', '定时任务'],
  ['user_access', '用户访问'],
]
export interface ResetFilters {
  page: number
  size: number
  userId: string
  email: string
  type: string
  source: string
  start: string
  end: string
}
export function resetQuery(f: ResetFilters) {
  validatePage(f.page, f.size)
  if (f.userId) positiveId(f.userId)
  if (f.email.length > 200) throw Error('邮箱关键词过长')
  if (f.type && !resetTypes.some(([k]) => k === f.type)) throw Error('重置类型无效')
  if (f.source && !resetSources.some(([k]) => k === f.source)) throw Error('来源筛选不受后端支持')
  if (f.start || f.end) dayRange(f.start, f.end)
  return queryString({
    page: f.page,
    per_page: f.size,
    user_id: f.userId || undefined,
    user_email: f.email.trim() || undefined,
    reset_type: f.type || undefined,
    trigger_source: f.source || undefined,
    start_date: f.start || undefined,
    end_date: f.end || undefined,
  })
}
const groupTraffic = (v: unknown) => {
  const d = isRecord(v) ? v : {}
  return {
    upload: metric(d.upload, true),
    download: metric(d.download, true),
    total: metric(d.total, true),
  }
}
function logSummary(r: Record<string, unknown>) {
  return {
    id: metric(r.id, true),
    userId: metric(r.user_id, true),
    user: r.user_email === 'N/A' ? '用户已删除 / 无邮箱' : maskedUser(r.user_email),
    type: typeof r.reset_type === 'string' ? r.reset_type : '—',
    source: typeof r.trigger_source === 'string' ? r.trigger_source : '—',
    time: typeof r.reset_time === 'string' ? r.reset_time : null,
    old: groupTraffic(r.old_traffic),
    next: groupTraffic(r.new_traffic),
  }
}
export async function resetLogs(api: XboardApi, f: ResetFilters, signal?: AbortSignal) {
  const body = await api.admin('traffic-reset/logs?' + resetQuery(f), undefined, {
    signal,
    envelope: true,
  })
  if (!isRecord(body) || !isRecord(body.pagination)) throw Error('重置日志分页格式不匹配')
  const p = body.pagination
  for (const key of ['current_page', 'last_page', 'per_page', 'total'])
    if (!Number.isSafeInteger(p[key]) || Number(p[key]) < (key === 'total' ? 0 : 1))
      throw Error('日志分页字段无效')
  return {
    rows: records(body.data).map(logSummary),
    page: Number(p.current_page),
    lastPage: Number(p.last_page),
    size: Number(p.per_page),
    total: Number(p.total),
  }
}
export async function resetStatistics(api: XboardApi, days: number, signal?: AbortSignal) {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw Error('统计天数须为1–365')
  const d = await api.admin('traffic-reset/stats?days=' + days, undefined, { signal })
  if (!isRecord(d)) throw Error('重置统计格式不匹配')
  return {
    total: metric(d.total_resets, true),
    auto: metric(d.auto_resets, true),
    manual: metric(d.manual_resets, true),
    cron: metric(d.cron_resets, true),
  }
}
export async function resetHistory(
  api: XboardApi,
  id: string,
  limit: number,
  signal?: AbortSignal,
) {
  positiveId(id)
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw Error('历史条数须为1–50')
  let d: unknown
  try {
    d = await api.admin(`traffic-reset/user/${id}/history?limit=${limit}`, undefined, { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      throw Error('用户不存在或已删除，无法查询其当前重置历史；原有事件仍可在重置日志中查看。')
    throw error
  }
  if (!isRecord(d) || !isRecord(d.user)) throw Error('用户历史格式不匹配')
  return {
    user: {
      id: metric(d.user.id, true),
      email: maskedUser(d.user.email),
      count: metric(d.user.reset_count, true),
      last:
        typeof d.user.last_reset_at === 'string' || typeof d.user.last_reset_at === 'number'
          ? d.user.last_reset_at
          : null,
      next:
        typeof d.user.next_reset_at === 'string' || typeof d.user.next_reset_at === 'number'
          ? d.user.next_reset_at
          : null,
    },
    rows: records(d.history).map(logSummary),
  }
}
