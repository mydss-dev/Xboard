import { type ReactNode } from 'react'
import { type RecordData } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
import { text, date } from '@/domain/format'
export interface ResourceSpec {
  title: string
  description: string
  path: string
  save?: string
  drop?: string
  fields?: FieldSpec[]
  defaults?: RecordData
  columns: { label: string; render: (r: RecordData) => ReactNode }[]
  detail?: string
  create?: boolean
}
const simple = (key: string, label: string) => ({ label, render: (r: RecordData) => text(r[key]) })
const name = simple('name', '名称')
export const resourceSpecs: Record<string, ResourceSpec> = {
  groups: {
    title: '权限组',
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
    description: '沿用现有匹配规则与动作，由节点引用规则 ID。',
    path: 'server/route/fetch',
    save: 'server/route/save',
    drop: 'server/route/drop',
    create: true,
    fields: [
      { key: 'remarks', label: '备注', required: true },
      {
        key: 'match',
        label: '匹配规则',
        kind: 'json',
        hint: 'JSON 字符串数组，例如 ["domain:example.com"]',
        required: true,
      },
      {
        key: 'action',
        label: '动作',
        options: [
          ['block', '阻断'],
          ['direct', '直连'],
          ['dns', 'DNS'],
          ['proxy', '转发到标签'],
        ],
        required: true,
      },
      { key: 'action_value', label: '动作值 / 出站标签' },
    ],
    defaults: { remarks: '', match: [], action: 'direct', action_value: null },
    columns: [
      simple('id', 'ID'),
      simple('remarks', '备注'),
      {
        label: '匹配规则',
        render: (r) => (Array.isArray(r.match) ? r.match.map(String).join('、') : '—'),
      },
      simple('action', '动作'),
      simple('action_value', '动作值'),
    ],
  },
  notices: {
    title: '公告',
    description: '管理面向用户的公告内容。',
    path: 'notice/fetch',
    save: 'notice/save',
    drop: 'notice/drop',
    fields: [
      { key: 'title', label: '标题', required: true },
      { key: 'img_url', label: '图片地址' },
      { key: 'show', label: '显示', kind: 'boolean' },
      { key: 'popup', label: '弹窗', kind: 'boolean' },
      { key: 'content', label: '正文（原 HTML）', kind: 'textarea', required: true },
      { key: 'tags', label: '标签', kind: 'json' },
    ],
    columns: [
      simple('id', 'ID'),
      simple('title', '标题'),
      { label: '状态', render: (r) => (r.show ? '显示' : '隐藏') },
      { label: '更新于', render: (r) => date(r.updated_at) },
    ],
  },
  knowledge: {
    title: '知识库',
    description: '查看文章目录与完整内容。',
    path: 'knowledge/fetch',
    detail: 'knowledge/fetch',
    save: 'knowledge/save',
    drop: 'knowledge/drop',
    fields: [
      { key: 'title', label: '标题', required: true },
      { key: 'category', label: '分类', required: true },
      { key: 'language', label: '语言', required: true },
      { key: 'show', label: '显示', kind: 'boolean' },
      { key: 'body', label: '正文（原 HTML）', kind: 'textarea', required: true },
    ],
    columns: [
      simple('id', 'ID'),
      simple('title', '标题'),
      simple('category', '分类'),
      { label: '状态', render: (r) => (r.show ? '显示' : '隐藏') },
      { label: '更新于', render: (r) => date(r.updated_at) },
    ],
  },
}
