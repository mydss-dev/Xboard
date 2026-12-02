import { type RecordData, type XboardApi } from '@/api/client'
import { canonical, pick, ReadbackError } from '@/domain/records'
import { pluginValues } from '@/domain/plugin'
import { ReviewRequiredError } from '@/domain/mutation'
import {
  lifecycleCode,
  pluginDirectory,
  newerRelease,
  inspectPluginPackage,
  type PluginPackage,
} from '@/domain/plugin-package'

const keys = [
  'code',
  'name',
  'version',
  'description',
  'author',
  'type',
  'is_installed',
  'is_enabled',
  'is_protected',
  'can_be_deleted',
  'need_upgrade',
]
const summary = (p: RecordData) => pick(p, keys)
async function snapshot(api: XboardApi) {
  const rows = await api.list('plugin/getPlugins'),
    codes = new Set<string>(),
    dirs = new Set<string>()
  for (const p of rows) {
    const code = lifecycleCode(p.code),
      dir = pluginDirectory(code).toLowerCase()
    if (codes.has(code) || dirs.has(dir)) throw Error('插件标识或目录重复，停止操作')
    codes.add(code)
    dirs.add(dir)
    if (
      typeof p.version !== 'string' ||
      !p.version ||
      ['is_installed', 'is_enabled', 'is_protected', 'can_be_deleted', 'need_upgrade'].some(
        (k) => typeof p[k] !== 'boolean',
      ) ||
      (p.is_enabled && !p.is_installed)
    )
      throw Error('插件状态信息不完整，请刷新核对')
  }
  return rows.sort((a, b) => String(a.code).localeCompare(String(b.code)))
}
async function revision(rows: RecordData[]) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(rows))),
    ),
  ]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')
}
function target(rows: RecordData[], original: RecordData) {
  const p = rows.find((r) => r.code === lifecycleCode(original.code))
  if (!p || canonical(summary(p)) !== canonical(summary(original)))
    throw Error('插件状态、版本或权限已变化，请刷新')
  return p
}
function others(before: RecordData[], after: RecordData[], code: string) {
  if (
    canonical(before.filter((p) => p.code !== code)) !==
    canonical(after.filter((p) => p.code !== code))
  )
    throw new ReadbackError(['其他插件完整数据'])
}
function preservedConfig(before: RecordData, after: RecordData) {
  const a = before.config,
    b = after.config
  if (a === undefined || (Array.isArray(a) && a.length === 0)) return
  if (
    !a ||
    typeof a !== 'object' ||
    Array.isArray(a) ||
    !b ||
    typeof b !== 'object' ||
    Array.isArray(b)
  )
    throw new ReadbackError(['插件配置结构'])
  const old = pluginValues(a as RecordData),
    current = pluginValues(b as RecordData)
  if (canonical(old) !== canonical(pick(current, Object.keys(old))))
    throw new ReadbackError(['原插件配置值'])
}
// Controller catches post-migration/file-copy failures as HTTP400 too. Once dispatched,
// ANY failed response requires manual readback; never infer that nothing happened.
async function mutate(
  api: XboardApi,
  path: string,
  payload: RecordData | FormData,
  verify: (rows: RecordData[]) => void,
) {
  try {
    const ack = await api.admin(path, payload, { envelope: true })
    if (ack && typeof ack === 'object' && (ack as RecordData).data === false)
      throw Error('后端未确认成功')
    const rows = await snapshot(api)
    verify(rows)
    return rows.map(summary)
  } catch (e) {
    throw e instanceof ReadbackError ? e : new ReviewRequiredError(e)
  }
}
export interface PluginUploadPlan {
  pack: PluginPackage
  kind: 'new' | 'replace' | 'upgrade'
  previousVersion: string | null
  revision: string
}
function uploadKind(rows: RecordData[], pack: PluginPackage) {
  const existing = rows.find(
    (p) =>
      String(p.code).toLowerCase() === pack.code.toLowerCase() ||
      pluginDirectory(String(p.code)).toLowerCase() === pluginDirectory(pack.code).toLowerCase(),
  )
  if (!existing) return { kind: 'new' as const, previousVersion: null }
  if (existing.code !== pack.code) throw Error('插件目录与其他标识冲突')
  if (existing.is_protected || !existing.can_be_deleted) throw Error('核心或受保护插件不能上传覆盖')
  if (existing.type !== pack.type) throw Error('覆盖包不能改变插件类型')
  if (!newerRelease(pack.version, String(existing.version)))
    throw Error('上传版本必须高于现有文件版本')
  return {
    kind: existing.is_installed ? ('upgrade' as const) : ('replace' as const),
    previousVersion: String(existing.version),
  }
}
export async function preparePluginUpload(api: XboardApi, file: File): Promise<PluginUploadPlan> {
  const pack = await inspectPluginPackage(file),
    rows = await snapshot(api)
  return { pack, ...uploadKind(rows, pack), revision: await revision(rows) }
}
export async function uploadPlugin(api: XboardApi, file: File, plan: PluginUploadPlan) {
  const pack = await inspectPluginPackage(file)
  if (canonical(pack) !== canonical(plan.pack)) throw Error('上传文件已变化，请重新选择')
  const before = await snapshot(api),
    kind = uploadKind(before, pack)
  if ((await revision(before)) !== plan.revision || kind.kind !== plan.kind)
    throw Error('插件列表或配置已变化，请重新选择文件核对')
  const form = new FormData()
  form.append('file', file)
  return mutate(api, 'plugin/upload', form, (rows) => {
    const saved = rows.find((p) => p.code === pack.code),
      old = before.find((p) => p.code === pack.code)
    if (
      !saved ||
      saved.version !== pack.version ||
      saved.type !== pack.type ||
      saved.name !== pack.name ||
      saved.is_protected ||
      !saved.can_be_deleted ||
      saved.is_installed !== (plan.kind === 'upgrade') ||
      saved.is_enabled !== (plan.kind === 'upgrade') ||
      saved.need_upgrade
    )
      throw new ReadbackError(['上传插件版本、类型、安装和启用状态'])
    others(before, rows, pack.code)
    if (old?.is_installed) preservedConfig(old, saved)
  })
}
export async function upgradePlugin(api: XboardApi, original: RecordData) {
  const before = await snapshot(api),
    p = target(before, original)
  if (!p.is_installed || !p.need_upgrade) throw Error('插件未安装或没有待升级版本')
  // API exposes local file version and need_upgrade, never the database version.
  return mutate(api, 'plugin/upgrade', { code: p.code }, (rows) => {
    const saved = rows.find((r) => r.code === p.code)
    if (
      !saved ||
      saved.version !== p.version ||
      saved.type !== p.type ||
      !saved.is_installed ||
      !saved.is_enabled ||
      saved.need_upgrade ||
      saved.is_protected !== p.is_protected ||
      saved.can_be_deleted !== p.can_be_deleted
    )
      throw new ReadbackError(['升级版本、待升级标记和启用状态'])
    preservedConfig(p, saved)
    others(before, rows, String(p.code))
  })
}
export async function removePlugin(api: XboardApi, original: RecordData) {
  const before = await snapshot(api),
    p = target(before, original)
  if (p.is_protected || p.can_be_deleted !== true || p.is_installed || p.is_enabled)
    throw Error('删除文件前需先卸载，核心或受保护插件不可删除')
  return mutate(api, 'plugin/delete', { code: p.code }, (rows) => {
    if (rows.some((r) => r.code === p.code)) throw new ReadbackError(['插件文件删除后的列表缺失'])
    others(before, rows, String(p.code))
  })
}
