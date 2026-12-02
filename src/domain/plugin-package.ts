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
  // Match Laravel Str::studly's directory aliases conservatively and consistently.
  if (typeof v !== 'string' || !/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(v) || v.length > 64)
    throw Error('插件标识需要小写字母、数字及单个分隔符')
  return v
}
export const pluginDirectory = (v: string) =>
  lifecycleCode(v)
    .split(/[_-]/)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join('')
export async function fileHash(file: File) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')
}
export function newerRelease(next: string, old: string) {
  const parse = (v: string) => {
    if (!/^\d{1,8}(?:\.\d{1,8}){0,3}$/.test(v))
      throw Error('覆盖上传仅支持1至4段数字正式版本；其他版本需专用适配')
    return v.split('.').map(Number)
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
  if (!/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(String(config.version)))
    throw Error('插件版本号需要三段数字')
  const type = config.type ?? 'feature'
  if (!['feature', 'payment'].includes(String(type))) throw Error('插件类型不支持')
  if (!entries.some((e) => e.path === root + 'Plugin.php' && e.size > 0))
    throw Error('插件包缺少Plugin.php')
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
