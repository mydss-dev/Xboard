import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
export function pluginValues(config: RecordData): RecordData {
  return Object.fromEntries(
    Object.entries(config)
      .filter(([, v]) => isRecord(v))
      .map(([key, v]) => [key, (v as RecordData).value]),
  )
}
export function pluginPayload(source: RecordData, changes: RecordData): RecordData {
  const values = pluginValues(source)
  for (const key of Object.keys(changes))
    if (!Object.hasOwn(values, key)) throw Error('未知插件配置项：' + key)
  return { ...values, ...changes }
}
export async function pluginConfig(api: XboardApi, code: string): Promise<RecordData> {
  const result = await api.admin('plugin/config?code=' + encodeURIComponent(code))
  if (Array.isArray(result) && result.length === 0) return {}
  if (!isRecord(result)) throw Error('插件配置格式不匹配')
  return result
}
export async function savePluginConfig(
  api: XboardApi,
  code: string,
  source: RecordData,
  changes: RecordData,
) {
  const fresh = await pluginConfig(api, code)
  if (canonical(pluginValues(fresh)) !== canonical(pluginValues(source)))
    throw Error('插件配置已变化，请重新加载后保存')
  const payload = pluginPayload(source, changes)
  return verifiedMutation({
    write: () => api.admin('plugin/config', { code, config: payload }, { envelope: true }),
    read: () => pluginConfig(api, code),
    verify: (saved) => {
      const after = pluginValues(saved)
      if (canonical(after) !== canonical(payload)) throw new ReadbackError(['插件配置'])
    },
  })
}
export async function changePluginState(
  api: XboardApi,
  code: unknown,
  kind: 'enable' | 'disable' | 'install' | 'uninstall',
) {
  return verifiedMutation({
    write: () => api.admin('plugin/' + kind, { code }, { envelope: true }),
    read: () => api.list('plugin/getPlugins'),
    verify: (rows) => {
      const row = rows.find((p) => p.code === code)
      if (!row) throw new ReadbackError(['未找到插件'])
      const key = kind === 'enable' || kind === 'disable' ? 'is_enabled' : 'is_installed',
        expected = kind === 'enable' || kind === 'install'
      if (row[key] !== expected) throw new ReadbackError(['插件状态'])
    },
  })
}
