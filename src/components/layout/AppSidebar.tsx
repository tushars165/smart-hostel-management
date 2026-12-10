import { NavLink, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarRail,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DomainIcon3D, Hostel3DIcon, SmoothSolidIcon } from "@/components/common/Icons3D";
import { NAV, PLATFORM_NAV, type NavGroup, type NavItem } from "@/lib/navigation";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { cn } from "@/lib/utils";

const flattenItems = (items: NavItem[]): NavItem[] =>
  items.flatMap((i) => (i.children ? [i, ...flattenItems(i.children)] : [i]));

const ALL_ROUTES = [...NAV.flatMap((g) => flattenItems(g.items)), ...PLATFORM_NAV.items]
  .map((i) => i.to)
  .filter(Boolean) as string[];

/** The nav route that best matches the path (longest prefix wins). */
function activeRoute(pathname: string) {
  return ALL_ROUTES.filter((to) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

function SubNavEntry({ item }: { item: NavItem }) {
  const { pathname } = useLocation();
  const active = !!item.to && activeRoute(pathname) === item.to;

  if (!item.to) return null;

  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        asChild
        isActive={active}
        className={cn(
          "h-8 rounded-lg text-[13px] text-[#cfd6f0]/85 transition-colors hover:bg-white/10 hover:text-white",
          "data-[active=true]:bg-white/15 data-[active=true]:font-medium data-[active=true]:text-white",
          "data-[active=true]:[&>svg]:text-white",
        )}
      >
        <NavLink to={item.to}>
          <SmoothSolidIcon icon={item.icon} className="size-3.5" />
          <span className="truncate">{item.label}</span>
        </NavLink>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
}

function NavEntry({ item }: { item: NavItem }) {
  const { pathname } = useLocation();
  const current = activeRoute(pathname);

  if (item.children && item.children.length > 0) {
    const hasActiveChild = item.children.some((c) => !!c.to && c.to === current);
    return (
      <Collapsible defaultOpen className="group/sub">
        <SidebarMenuItem>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton
              tooltip={item.label}
              className={cn(
                "h-9 rounded-lg font-medium text-[#dce2f7] transition-colors hover:bg-white/10 hover:text-white",
                hasActiveChild && "bg-white/10 text-white",
              )}
            >
              <DomainIcon3D icon={item.icon} className="size-[18px]" fallbackClassName="size-4 text-white/85" />
              <span className="truncate">{item.label}</span>
              <ChevronRight className="ml-auto size-3.5 text-white/55 transition-transform group-data-[state=open]/sub:rotate-90" />
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub className="border-sidebar-border/70">
              {item.children.map((child) => (
                <SubNavEntry key={child.label} item={child} />
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      </Collapsible>
    );
  }

  if (!item.to) return null;

  const active = current === item.to;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={active}
        tooltip={item.label}
        className={cn(
          "relative h-9 rounded-lg font-medium text-[#dce2f7] transition-colors hover:bg-white/10 hover:text-white",
          "data-[active=true]:bg-white/15 data-[active=true]:text-white",
        )}
      >
        <NavLink to={item.to!}>
          <DomainIcon3D icon={item.icon} className="size-[18px]" fallbackClassName="size-4 text-white/85" />
          <span className="truncate">{item.label}</span>
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function Group({ group }: { group: NavGroup }) {
  return (
    <Collapsible defaultOpen className="group/collapsible">
      <SidebarGroup className="py-1">
        <SidebarGroupLabel
          asChild
          className="h-7 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#b4bddf]/75 hover:text-white"
        >
          <CollapsibleTrigger className="w-full">
            {group.label}
            <ChevronRight className="ml-auto size-3.5 transition-transform group-data-[state=open]/collapsible:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {group.items.map((item) => (
                <NavEntry key={item.label} item={item} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

function filterItems(items: NavItem[], canAny: (perms: string[]) => boolean): NavItem[] {
  return items
    .map((item) => {
      if (item.children) {
        const visibleChildren = filterItems(item.children, canAny);
        if (visibleChildren.length === 0) return null;
        return { ...item, children: visibleChildren };
      }
      if (item.permissions && !canAny(item.permissions)) return null;
      return item;
    })
    .filter((x): x is NavItem => x !== null);
}

export function AppSidebar() {
  const { org, canAny, isPlatformAdmin, theme } = useWorkspace();
  const groups = org
    ? NAV.map((g) => ({ ...g, items: filterItems(g.items, canAny) })).filter((g) => g.items.length > 0)
    : [];

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-white/10 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/12 ring-1 ring-white/20">
            <Hostel3DIcon className="size-5" />
          </div>
          <div className="grid leading-tight group-data-[collapsible=icon]:hidden">
            <span className="text-[16px] font-semibold tracking-tight text-white">HostelHub</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent className="sidebar-scroll gap-0 px-1 py-2">
        {isPlatformAdmin && <Group group={PLATFORM_NAV} />}
        {groups.map((g) => (
          <Group key={g.label} group={g} />
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-3 group-data-[collapsible=icon]:hidden">
        <p className="text-[11px] font-medium leading-snug text-white/80">
          {theme.shortLabel}
        </p>
        <p className="text-[10.5px] leading-snug text-sidebar-foreground/55">
          Multi-tenant hostel platform
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
