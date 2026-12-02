import { isRecord, type XboardApi } from '@/api/client'

const number = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
const boolean = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)
const queueName = (v: unknown) =>
  typeof v === 'string' && /^[a-zA-Z0-9_:.-]{1,80}$/.test(v) ? v : '—'
function object(value: unknown) {
  if (!isRecord(value)) throw Error('运行状态响应格式不匹配')
  return value
}
export async function systemStatus(api: XboardApi, signal?: AbortSignal) {
  const d = object(await api.admin('system/getSystemStatus', undefined, { signal }))
  const runtime =
    typeof d.schedule_last_runtime === 'string' && /^\d+$/.test(d.schedule_last_runtime)
      ? Number(d.schedule_last_runtime)
      : d.schedule_last_runtime
  return {
    schedule: boolean(d.schedule),
    horizon: boolean(d.horizon),
    lastRuntime: number(runtime),
  }
}
export async function queueStats(api: XboardApi, signal?: AbortSignal) {
  const d = object(await api.admin('system/getQueueStats', undefined, { signal })),
    periods = isRecord(d.periods) ? d.periods : {}
  return {
    failedJobs: number(d.failedJobs),
    jobsPerMinute: number(d.jobsPerMinute),
    pausedMasters: number(d.pausedMasters),
    processes: number(d.processes),
    recentJobs: number(d.recentJobs),
    status: boolean(d.status),
    failedPeriod: number(periods.failedJobs),
    recentPeriod: number(periods.recentJobs),
    maxRuntime: queueName(d.queueWithMaxRuntime),
    maxThroughput: queueName(d.queueWithMaxThroughput),
  }
}
export async function queueWorkload(api: XboardApi, signal?: AbortSignal) {
  const rows = await api.admin('system/getQueueWorkload', undefined, { signal })
  if (!Array.isArray(rows) || rows.some((v) => !isRecord(v))) throw Error('队列负载响应格式不匹配')
  return rows.map((v) => {
    const d = object(v)
    return {
      name: queueName(d.name),
      length: number(d.length),
      wait: number(d.wait),
      processes: number(d.processes),
    }
  })
}
