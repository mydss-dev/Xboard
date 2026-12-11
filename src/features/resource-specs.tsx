import { navigationLabel } from '@/app/navigation'
import { type ReactNode } from 'react'
import { type TableColumnKind } from '@/components/ui/table'
import { type RecordData } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
import { text } from '@/domain/format'
import { routeActions } from '@/domain/route-match'
export interface ResourceSpec {
  title: string
  description: string
  path: string
  save?: string
  drop?: string
  fields?: FieldSpec[]
  defaults?: RecordData
  columns: {
    label: string
    kind?: TableColumnKind
    render: (r: RecordData, exitLabels?: ReadonlyMap<string, string>) => ReactNode
  }[]
  detail?: string
  create?: boolean
}
const simple = (key: string, label: string) => ({
  label,
  kind: ['users_count', 'server_count'].includes(key) ? ('metric' as const) : ('text' as const),
  render: (r: RecordData) => text(r[key]),
})
const name = simple('name', '名称')
export const resourceSpecs: Record<string, ResourceSpec> = {
  groups: {
    title: navigationLabel('/groups'),
    description: '管理用户可访问的节点分组。',
    path: 'server/group/fetch',
    save: 'server/group/save',
    drop: 'server/group/drop',
    create: true,
    fields: [{ key: 'name', label: '权限组名称', required: true }],
    defaults: { name: '' },
    columns: [
      simple('id', 'ID'),
      name,
      simple('users_count', '用户数'),
      simple('server_count', '节点数'),
    ],
  },
  routes: {
    title: '路由规则',
    description: '配置匹配条件和流量动作，由节点引用规则 ID。',
    path: 'server/route/fetch',
    save: 'server/route/save',
    drop: 'server/route/drop',
    create: true,
    fields: [
      { key: 'remarks', label: '名称', required: true },
      {
        key: 'match',
        label: '匹配规则',
        kind: 'json',
        hint: '每行一条域名、IP或匹配规则。',
        required: true,
      },
      {
        key: 'action',
        label: '动作',
        options: routeActions,
        required: true,
      },
      { key: 'action_value', label: 'DNS 服务器' },
      { key: 'exit_node_id', label: '出口节点', kind: 'number', integer: true, min: 1 },
      {
        key: 'exit_user_id',
        label: '专用出口账号 ID',
        kind: 'number',
        integer: true,
        min: 1,
        help: '仅填你控制、且有出口节点权限的专用账号 ID。引用规则的节点会收到该账号的连接凭据。',
      },
    ],
    defaults: {
      remarks: '',
      match: [],
      action: 'block',
      action_value: null,
      exit_node_id: null,
      exit_user_id: null,
    },
    columns: [
      simple('id', 'ID'),
      simple('remarks', '名称'),
      {
        label: '匹配规则',
        render: (r) => {
          if (!Array.isArray(r.match) || !r.match.length) return '—'
          return (
            <div className="grid min-w-0 max-w-72 gap-1">
              {r.match.slice(0, 2).map((rule, index) => (
                <span className="truncate" key={index} title={String(rule)}>
                  {String(rule)}
                </span>
              ))}
              {r.match.length > 2 && (
                <span className="text-xs text-muted-foreground">共 {r.match.length} 条</span>
              )}
            </div>
          )
        },
      },
      {
        label: '动作',
        render: (r) =>
          r.action === 'proxy'
            ? '旧标签转发'
            : (routeActions.find(([key]) => key === r.action)?.[1] ?? text(r.action)),
      },
      {
        label: '目标',
        render: (r, exitLabels) =>
          r.action === 'proxy_node' || r.action === 'proxy_relay'
            ? (exitLabels?.get(String(r.exit_node_id)) ?? `节点 #${r.exit_node_id}`)
            : text(r.action_value),
      },
    ],
  },
}
