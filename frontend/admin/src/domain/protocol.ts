import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
export function vlessFlowOptions(current: unknown): [string, string][] {
  const vision = 'xtls-rprx-vision'
  const disabledValue = current === 'none' ? 'none' : ''
  const options: [string, string][] = [
    [disabledValue, '不启用'],
    [vision, 'Vision'],
  ]
  if (typeof current === 'string' && current && current !== vision && current !== disabledValue)
    options.push([current, '当前设置：' + current])
  return options
}
export function changeProtocolField(source: RecordData, field: FieldSpec, value: unknown) {
  const typed =
    field.kind === 'number'
      ? value == null || value === ''
        ? null
        : field.key === 'reality_settings.server_port'
          ? String(value)
          : Number(value)
      : value
  return changeProtocolPath(source, field.key, typed)
}
export function changeProtocolPath(source: RecordData, path: string, value: unknown): RecordData {
  const result = structuredClone(source),
    keys = path.split('.')
  let cursor = result
  for (const key of keys.slice(0, -1)) {
    if (!isRecord(cursor[key])) cursor[key] = {}
    cursor = cursor[key] as RecordData
  }
  cursor[keys.at(-1)!] = value
  return result
}
