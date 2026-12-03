import { useEffect, useState, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { LayoutDashboard, ChevronRight, Blocks, LogOut, Moon, Sun, Layers } from 'lucide-react'
import {
  navigation,
  menuTarget,
  sectionForPath,
  sectionPreferences,
  expandSection,
  sectionExpanded,
  navigationLabel,
  type NavigationItem,
  type NavigationSection,
} from '@/app/navigation'
import { useSession } from '@/app/session'
import { useQuery } from '@tanstack/react-query'
import { extensionCatalog } from '@/domain/plugin-extensions'
import { Button } from '@/components/ui/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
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
const PREFERENCES = 'xboard-admin:nav-sections:v1'
function storedSections() {
  try {
    return sectionPreferences(JSON.parse(localStorage.getItem(PREFERENCES) ?? 'null'))
  } catch {
    return {}
  }
}
function Menu() {
  const { api } = useSession(),
    sidebar = useSidebar()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const extensions = useQuery({
    queryKey: ['plugin-extension-catalog'],
    queryFn: () => extensionCatalog(api),
  })
  const pluginGroups: NavigationSection[] = []
  for (const entry of extensions.data ?? []) {
    if (!entry.installed || !entry.enabled) continue
    const id = 'plugin:' + entry.code
    let group = pluginGroups.find((g) => g.id === id)
    if (!group) {
      group = { id, label: entry.pluginName, icon: Blocks, items: [] }
      pluginGroups.push(group)
    }
    group.items.push(['/plugin-extensions/' + entry.code + '/' + entry.path, entry.title, Blocks])
  }
  const owner =
    pluginGroups.find((g) => g.items.some(([to]) => to === pathname))?.id ??
    sectionForPath(pathname)
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    expandSection(storedSections(), owner),
  )
  useEffect(() => {
    setExpanded((previous) => expandSection(previous, owner))
  }, [pathname, owner])
  const iconOnly = sidebar.state === 'collapsed' && !sidebar.isMobile
  function toggle(id: string) {
    setExpanded((previous) => {
      const next = { ...previous, [id]: !sectionExpanded(previous, id, sidebar.isMobile) }
      // Persist manual choices only; automatic route expansion does not reset them.
      try {
        const preferences = storedSections()
        localStorage.setItem(PREFERENCES, JSON.stringify({ ...preferences, [id]: next[id] }))
      } catch {
        /* Navigation remains usable when storage is unavailable. */
      }
      return next
    })
  }
  function item([to, label, Icon]: NavigationItem) {
    const active =
      pathname === to || (!pluginGroups.some((g) => g.id === owner) && menuTarget(pathname) === to)
    return (
      <SidebarMenuItem key={to}>
        <SidebarMenuButton className="nav-leaf" asChild isActive={active} tooltip={label}>
          <Link
            to={to}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            onClick={() => sidebar.setOpenMobile(false)}
          >
            <Icon />
            <span>{label}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }
  return (
    <nav aria-label="管理导航">
      <SidebarGroup>
        <SidebarMenu>{item(['/', '概览', LayoutDashboard])}</SidebarMenu>
      </SidebarGroup>
      {[...navigation, ...pluginGroups].map((group) => {
        const open = iconOnly || sectionExpanded(expanded, group.id, sidebar.isMobile),
          current = owner === group.id,
          menuId = 'nav-' + group.id,
          GroupIcon = group.icon
        return (
          <SidebarGroup key={group.id} className="nav-section" data-current={current}>
            {!iconOnly && (
              <SidebarMenuButton
                type="button"
                className="nav-section-toggle"
                isActive={current && !open}
                aria-label={group.label}
                aria-expanded={open}
                aria-controls={menuId}
                aria-current={current && !open ? 'true' : undefined}
                data-current={current}
                onClick={() => toggle(group.id)}
              >
                <GroupIcon />
                <span className="min-w-0 flex-1 truncate">{group.label}</span>
                <ChevronRight size={14} className={'nav-chevron ' + (open ? 'rotate-90' : '')} />
              </SidebarMenuButton>
            )}
            <SidebarMenu
              id={menuId}
              style={{ display: open ? undefined : 'none' }}
              className={iconOnly ? '' : 'nav-section-items'}
            >
              {group.items.map(item)}
            </SidebarMenu>
          </SidebarGroup>
        )
      })}
    </nav>
  )
}
export function Shell({ children }: { children: ReactNode }) {
  const session = useSession()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const label = navigationLabel(path)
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
                <SidebarMenuButton
                  onClick={session.logout}
                  tooltip="退出当前会话"
                  aria-label="退出当前会话"
                >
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
