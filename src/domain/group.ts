import { type RecordData, XboardApi } from '@/api/client'
import { removeResource } from '@/domain/resource'
export const groupSortOptions: [string, string][] = [
  ['id_desc', '最新优先'],
  ['id_asc', '最早优先'],
  ['name_asc', '名称升序'],
  ['name_desc', '名称降序'],
  ['users_count_desc', '用户数从多到少'],
  ['users_count_asc', '用户数从少到多'],
  ['server_count_desc', '节点数从多到少'],
  ['server_count_asc', '节点数从少到多'],
]
export function sortGroups(rows: RecordData[], sort: string) {
  if (!groupSortOptions.some(([key]) => key === sort)) throw Error('权限组排序无效')
  const direction = sort.endsWith('_asc') ? 1 : -1,
    key = sort.slice(0, sort.lastIndexOf('_'))
  return [...rows].sort((a, b) => {
    if (key === 'name')
      return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-CN') * direction
    if (a[key] == null || b[key] == null) return a[key] == null ? (b[key] == null ? 0 : 1) : -1
    return (Number(a[key]) - Number(b[key])) * direction
  })
}
export async function removeGroup(api: XboardApi, original: RecordData) {
  const groups = await api.list('server/group/fetch'),
    fresh = groups.find((g) => g.id === original.id)
  if (!fresh || fresh.name !== original.name) throw Error('权限组已变化，请刷新')
  const nodes = await api.list('server/manage/getNodes')
  if (
    nodes.some(
      (n) =>
        Array.isArray(n.group_ids) && n.group_ids.some((id) => String(id) === String(original.id)),
    )
  )
    throw Error('该组已被节点引用，无法删除')
  const plans = await api.list('plan/fetch')
  if (plans.some((p) => Number(p.group_id) === Number(original.id)))
    throw Error('该组已被套餐引用，无法删除')
  const users = await api.paged('user', {
    current: 1,
    pageSize: 1,
    filter: [{ id: 'group_id', value: 'eq:' + original.id }],
  })
  if (users.total) throw Error('该组已被用户引用，无法删除')
  return removeResource(api, { list: 'server/group/fetch', drop: 'server/group/drop' }, original.id)
}
