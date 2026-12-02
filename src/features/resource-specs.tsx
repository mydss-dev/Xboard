import { type ReactNode } from 'react'
import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec } from '@/components/common'
import { money, text, date } from '@/domain/format'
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
  machines: {
    title: '服务器',
    description: '查看机器状态及关联节点。',
    path: 'server/machine/fetch',
    save: 'server/machine/save',
    drop: 'server/machine/drop',
    fields: [
      { key: 'name', label: '名称', required: true },
      { key: 'notes', label: '备注', kind: 'textarea' },
      { key: 'is_active', label: '启用', kind: 'boolean' },
    ],
    columns: [
      simple('id', 'ID'),
      name,
      { label: '状态', render: (r) => (r.is_active ? '启用' : '禁用') },
      simple('servers_count', '关联节点'),
      { label: '最近连接', render: (r) => date(r.last_seen_at) },
    ],
  },
  plans: {
    title: '套餐管理',
    description: '查看订阅套餐、周期价格与容量。',
    path: 'plan/fetch',
    save: 'plan/save',
    drop: 'plan/drop',
    create: true,
    defaults: {
      name: '',
      content: '',
      transfer_enable: 100,
      prices: {},
      group_id: null,
      speed_limit: null,
      device_limit: null,
      capacity_limit: null,
      tags: [],
      reset_traffic_method: null,
    },
    fields: [
      { key: 'name', label: '套餐名称', required: true },
      { key: 'group_id', label: '权限组 ID', kind: 'number' },
      {
        key: 'transfer_enable',
        label: '流量配额（GiB）',
        kind: 'number',
        required: true,
        min: 1,
        step: '1',
      },
      { key: 'speed_limit', label: '限速（Mbps）', kind: 'number', min: 0 },
      { key: 'device_limit', label: '设备数限制', kind: 'number', min: 0 },
      { key: 'capacity_limit', label: '容量限制', kind: 'number', min: 0 },
      {
        key: 'reset_traffic_method',
        label: '重置方式',
        kind: 'number',
        hint: '0 跟随系统；1 每月1日；2 按月；3 不重置；4 每年1月1日；5 按年。',
      },
      { key: 'content', label: '套餐说明（原 HTML）', kind: 'textarea' },
      {
        key: 'prices',
        label: '周期价格（分）',
        kind: 'json',
        hint: '保持后端周期键，例如 monthly、yearly。金额单位为分。',
      },
      { key: 'tags', label: '标签', kind: 'json' },
    ],
    columns: [
      simple('id', 'ID'),
      name,
      { label: '流量', render: (r) => `${text(r.transfer_enable)} GiB` },
      {
        label: '价格（元）',
        render: (r) =>
          isRecord(r.prices)
            ? Object.entries(r.prices)
                .map(([k, v]) => `${k} ${money(v, 'cent')}`)
                .join(' / ')
            : '—',
      },
      {
        label: '状态',
        render: (r) => `${r.show ? '显示' : '隐藏'} · ${r.sell ? '可购买' : '停售'}`,
      },
      simple('active_users_count', '有效用户'),
    ],
  },
  payments: {
    title: '支付渠道',
    description: '查看网关、通知地址与手续费配置。',
    path: 'payment/fetch',
    save: 'payment/save',
    drop: 'payment/drop',
    fields: [
      { key: 'name', label: '显示名称', required: true },
      { key: 'payment', label: '支付网关', required: true },
      { key: 'icon', label: '图标地址' },
      { key: 'notify_domain', label: '自定义通知域名' },
      { key: 'handling_fee_fixed', label: '固定手续费（分）', kind: 'number', min: 0, step: '1' },
      { key: 'handling_fee_percent', label: '百分比手续费', kind: 'number', min: 0 },
      {
        key: 'config',
        label: '完整网关配置',
        kind: 'json',
        hint: '包含敏感密钥；仅在管理员编辑窗口内显示。保留未修改项。',
      },
    ],
    columns: [
      simple('id', 'ID'),
      name,
      simple('payment', '网关'),
      { label: '启用状态', render: (r) => (r.enable ? '已启用' : '未启用') },
      { label: '固定手续费（元）', render: (r) => money(r.handling_fee_fixed, 'cent') },
      { label: '费率', render: (r) => `${text(r.handling_fee_percent)}%` },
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
  plugins: {
    title: '插件',
    description: '查看已安装插件与可用扩展。插件配置单独加载。',
    path: 'plugin/getPlugins',
    columns: [
      simple('code', '标识'),
      name,
      simple('version', '版本'),
      simple('type', '类型'),
      {
        label: '状态',
        render: (r) => (r.is_installed ? (r.is_enabled ? '已启用' : '已安装') : '未安装'),
      },
    ],
  },
}
