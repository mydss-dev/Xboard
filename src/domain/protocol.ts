import { isRecord, type RecordData } from '@/api/client'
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
