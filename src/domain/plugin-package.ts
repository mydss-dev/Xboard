import { inspectZipPackage } from '@/domain/zip-package'
export interface PluginPackage {
  code: string
  name: string
  version: string
  type: string
  entryCount: number
  expandedBytes: number
  fileHash: string
}
export const lifecycleCode = (v: unknown) => {
  if (typeof v !== 'string' || !/^[a-z0-9_]+$/.test(v))
    throw Error('插件标识仅支持小写字母、数字和下划线')
  return v
}
export const pluginDirectory = (v: string) =>
  lifecycleCode(v)
    .split(/[_-]/)
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join('')
export async function fileHash(file: File) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')
}
export function newerRelease(next: string, old: string) {
  const parse = (v: string) => {
    if (!/^\d+(?:\.\d+){0,3}$/.test(v))
      throw Error('覆盖上传仅支持1至4段数字正式版本；其他版本需专用适配')
    return v.split('.').map(BigInt)
  }
  const a = parse(next),
    b = parse(old)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return false
}
export async function inspectPluginPackage(file: File): Promise<PluginPackage> {
  const { config, entries, root, expandedBytes } = await inspectZipPackage(file)
  if (root.split('/').filter(Boolean).length > 1)
    throw Error('插件配置必须位于ZIP根目录或一层目录内')
  if (
    entries.some((e) =>
      e.path
        .split('/')
        .filter(Boolean)
        .some(
          (p) =>
            /[. ]$|[\x00-\x1f<>"|?*]/.test(p) ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
        ),
    )
  )
    throw Error('插件包含不兼容或歧义路径')
  const code = lifecycleCode(config.code)
  for (const k of ['name', 'version', 'description', 'author'])
    if (
      typeof config[k] !== 'string' ||
      !String(config[k]).trim() ||
      String(config[k]).length > 1000
    )
      throw Error('插件配置缺少有效字段：' + k)
  if (!/^\d+\.\d+\.\d+$/.test(String(config.version))) throw Error('插件版本号需要三段数字')
  const type = config.type ?? 'feature'
  if (!['feature', 'payment'].includes(String(type))) throw Error('插件类型不支持')
  return {
    code,
    name: String(config.name),
    version: String(config.version),
    type: String(type),
    entryCount: entries.length,
    expandedBytes,
    fileHash: await fileHash(file),
  }
}
