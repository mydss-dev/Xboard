import {
  Users,
  Ticket,
  FileText,
  Package,
  ReceiptText,
  Tag,
  Gift,
  Network,
  Server,
  Shield,
  Route,
  Settings2,
  CreditCard,
  Bell,
  BookOpen,
  Blocks,
  Activity,
  type LucideIcon,
} from 'lucide-react'

export type NavigationItem = [path: string, label: string, icon: LucideIcon]
export interface NavigationSection {
  id: string
  label: string
  icon: LucideIcon
  items: NavigationItem[]
}
export const navigation: NavigationSection[] = [
  {
    id: 'users',
    label: '用户服务',
    icon: Users,
    items: [
      ['/users', '用户管理', Users],
      ['/tickets', '工单', Ticket],
      ['/traffic-records', '流量记录', FileText],
    ],
  },
  {
    id: 'subscriptions',
    label: '订阅营销',
    icon: Package,
    items: [
      ['/plans', '套餐管理', Package],
      ['/orders', '订单管理', ReceiptText],
      ['/coupons', '优惠券', Tag],
      ['/gift-cards', '礼品卡', Gift],
    ],
  },
  {
    id: 'network',
    label: '节点网络',
    icon: Network,
    items: [
      ['/nodes', '节点管理', Network],
      ['/machines', '服务器', Server],
      ['/groups', '权限组', Shield],
      ['/routes', '路由规则', Route],
    ],
  },
  {
    id: 'system',
    label: '系统管理',
    icon: Settings2,
    items: [
      ['/settings', '系统设置', Settings2],
      ['/payments', '支付渠道', CreditCard],
      ['/mail-templates', '邮件模板', FileText],
      ['/notices', '公告', Bell],
      ['/knowledge', '知识库', BookOpen],
      ['/plugins', '插件', Blocks],
    ],
  },
  {
    id: 'operations',
    label: '运行诊断',
    icon: Activity,
    items: [
      ['/system', '运行状态', Activity],
      ['/statistics', '详细统计', Activity],
      ['/audit', '审计日志', FileText],
    ],
  },
]
export function menuTarget(path: string) {
  if (path === '/themes') return '/settings'
  if (path === '/plugin-extensions' || path.startsWith('/plugin-extensions/')) return '/plugins'
  return path
}
export function sectionForPath(path: string) {
  return navigation.find((group) => group.items.some(([to]) => to === menuTarget(path)))?.id
}
export function sectionPreferences(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const ids = new Set(navigation.map((group) => group.id))
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, v]) =>
        typeof v === 'boolean' &&
        (ids.has(key) || /^plugin:[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(key)),
    ),
  )
}
export function expandSection(previous: Record<string, boolean>, owner?: string) {
  return owner && !previous[owner] ? { ...previous, [owner]: true } : previous
}
export function sectionExpanded(preferences: Record<string, boolean>, id: string, mobile: boolean) {
  return (
    preferences[id] ??
    (!mobile && navigation.some((group) => group.id === id && id !== 'operations'))
  )
}
export function navigationLabel(path: string) {
  if (path === '/') return '概览'
  if (path === '/themes') return '内置主题'
  if (path === '/plugin-extensions' || path.startsWith('/plugin-extensions/')) return '插件扩展'
  return navigation.flatMap((group) => group.items).find(([to]) => to === path)?.[1] ?? '控制台'
}
