import { useEffect, useState, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  LayoutDashboard,
  Users,
  Package,
  ReceiptText,
  Network,
  Route,
  Server,
  Shield,
  Settings2,
  CreditCard,
  Blocks,
  LogOut,
  Moon,
  Sun,
  Layers,
  Bell,
  BookOpen,
  Ticket,
  Tag,
  Gift,
  Activity,
  FileText,
  type LucideIcon,
} from 'lucide-react'
import { useSession } from '@/app/session'
import { useQuery } from '@tanstack/react-query'
import { extensionCatalog } from '@/domain/plugin-extensions'
import { Button } from '@/components/ui/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
export const navigation: { label: string; items: [string, string, LucideIcon][] }[] = [
  {
    label: '工作空间',
    items: [
      ['/', '概览', LayoutDashboard],
      ['/users', '用户管理', Users],
      ['/plans', '套餐管理', Package],
      ['/orders', '订单管理', ReceiptText],
      ['/statistics', '详细统计', Activity],
      ['/traffic-records', '流量记录', FileText],
    ],
  },
  {
    label: '基础设施',
    items: [
      ['/nodes', '节点管理', Network],
      ['/machines', '服务器', Server],
      ['/groups', '权限组', Shield],
      ['/routes', '路由规则', Route],
    ],
  },
  {
    label: '运营',
    items: [
      ['/tickets', '工单', Ticket],
      ['/notices', '公告', Bell],
      ['/knowledge', '知识库', BookOpen],
      ['/coupons', '优惠券', Tag],
      ['/gift-cards', '礼品卡', Gift],
    ],
  },
  {
    label: '系统',
    items: [
      ['/settings', '系统设置', Settings2],
      ['/mail-templates', '邮件模板', FileText],
      ['/themes', '内置主题（兼容）', Layers],
      ['/payments', '支付渠道', CreditCard],
      ['/plugins', '插件', Blocks],
      ['/plugin-extensions', '插件扩展', Blocks],
      ['/system', '运行状态', Activity],
      ['/audit', '审计日志', FileText],
    ],
  },
]
function Menu() {
  const { api } = useSession(),
    extensions = useQuery({
      queryKey: ['plugin-extension-catalog'],
      queryFn: () => extensionCatalog(api),
    })
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const sidebar = useSidebar()
  return (
    <>
      {navigation.map((group) => (
        <SidebarGroup key={group.label}>
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarMenu>
            {group.items.map(([to, label, Icon]) => (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton asChild isActive={pathname === to} tooltip={label}>
                  <Link to={to} onClick={() => sidebar.setOpenMobile(false)}>
                    <Icon />
                    <span>{label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
      {!!extensions.data?.filter((e) => e.installed && e.enabled).length && (
        <SidebarGroup>
          <SidebarGroupLabel>插件扩展菜单</SidebarGroupLabel>
          <SidebarMenu>
            {extensions.data
              .filter((e) => e.installed && e.enabled)
              .map((e) => {
                const to = '/plugin-extensions/' + e.code + '/' + e.path
                return (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild isActive={pathname === to} tooltip={e.title}>
                      <Link to={to} onClick={() => sidebar.setOpenMobile(false)}>
                        <Blocks />
                        <span>
                          {e.pluginName} · {e.title}
                        </span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
          </SidebarMenu>
        </SidebarGroup>
      )}
    </>
  )
}
export function Shell({ children }: { children: ReactNode }) {
  const session = useSession()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const label =
    navigation.flatMap((g) => g.items).find((i) => i[0] === path)?.[1] ??
    (path.startsWith('/plugin-extensions/') ? '插件扩展' : '控制台')
  const [dark, setDark] = useState(() => localStorage.getItem('xboard-admin:theme') === 'dark')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('xboard-admin:theme', dark ? 'dark' : 'light')
  }, [dark])
  return (
    <TooltipProvider>
      <SidebarProvider>
        <a href="#main" className="skip-link">
          跳转到主要内容
        </a>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <div className="brand h-12 px-2">
              <div className="brand-mark">
                <Layers size={19} />
              </div>
              <div className="brand-copy">
                <strong>XBoard</strong>
                <span>管理控制台</span>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <Menu />
          </SidebarContent>
          <SidebarFooter>
            <div className="sidebar-environment">
              <span className="text-xs text-muted-foreground">当前后端</span>
              <p title={session.config.apiOrigin}>{new URL(session.config.apiOrigin).host}</p>
            </div>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton onClick={session.logout} tooltip="退出当前会话">
                  <LogOut />
                  <span>退出当前会话</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="min-w-0">
          <header className="topbar">
            <div className="flex items-center gap-3">
              <SidebarTrigger aria-label="切换导航" />
              <span className="h-4 w-px bg-border" />
              <span className="text-sm text-muted-foreground">工作空间</span>
              <span className="text-muted-foreground">/</span>
              <span className="text-sm font-medium">{label}</span>
            </div>
            <div className="flex items-center gap-4">
              <span className="hidden text-xs text-muted-foreground md:block">独立预览</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={dark ? '切换浅色模式' : '切换深色模式'}
                onClick={() => setDark(!dark)}
              >
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </Button>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                管
              </span>
            </div>
          </header>
          <main id="main" className="main-content">
            {children}
          </main>
          <footer className="main-footer">
            <span>XBoard 管理控制台</span>
            <span>Shadcn Admin · 独立预览</span>
          </footer>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
