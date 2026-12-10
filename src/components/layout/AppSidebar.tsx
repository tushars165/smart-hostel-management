import { NavLink, useLocation } from "react-router-dom";
import { Building2, ChevronRight } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CURRENT_PHASE, NAV, PLATFORM_NAV, type NavGroup, type NavItem } from "@/lib/navigation";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { cn } from "@/lib/utils";

const isAvailable = (item: NavItem) => item.phase <= CURRENT_PHASE && !!item.to;

const ALL_ROUTES = [...NAV.flatMap((g) => g.items), ...PLATFORM_NAV.items].map((i) => i.to).filter(Boolean) as string[];

/** The nav route that best matches the path (longest prefix wins). */
function activeRoute(pathname: string) {
  return ALL_ROUTES.filter((to) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

function NavEntry({ item }: { item: NavItem }) {
  const { pathname } = useLocation();
  if (!isAvailable(item)) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          aria-disabled
          tooltip={`${item.label}: coming in phase ${item.phase}`}
          className="h-8 cursor-default text-sidebar-foreground/45 hover:bg-transparent hover:text-sidebar-foreground/45"
        >
          <item.icon />
          <span className="truncate">{item.label}</span>
          <span className="ml-auto rounded-full border border-sidebar-border px-1.5 py-px text-[9px] font-medium uppercase tracking-wide text-sidebar-foreground/50 group-data-[collapsible=icon]:hidden">
            Soon
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }
  const active = activeRoute(pathname) === item.to;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={active}
        tooltip={item.label}
        className={cn(
          "relative h-9 font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-white",
          "data-[active=true]:bg-sidebar-primary/15 data-[active=true]:text-white",
          "data-[active=true]:before:absolute data-[active=true]:before:inset-y-1.5 data-[active=true]:before:-left-2",
          "data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-r-full data-[active=true]:before:bg-sidebar-primary",
          "data-[active=true]:[&>svg]:text-sidebar-primary",
        )}
      >
        <NavLink to={item.to!}>
          <item.icon />
          <span className="truncate">{item.label}</span>
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function Group({ group }: { group: NavGroup }) {
  // Working modules first, upcoming ones after; groups with nothing usable yet start collapsed.
  const ready = group.items.filter(isAvailable);
  const upcoming = group.items.filter((i) => !isAvailable(i));
  const items = [...ready, ...upcoming];

  return (
    <Collapsible defaultOpen={ready.length > 0} className="group/collapsible">
      <SidebarGroup className="py-1">
        <SidebarGroupLabel
          asChild
          className="h-7 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 hover:text-sidebar-foreground"
        >
          <CollapsibleTrigger className="w-full">
            {group.label}
            {ready.length === 0 && (
              <span className="ml-2 text-[10px] font-normal normal-case tracking-normal text-sidebar-foreground/40">
                {upcoming.length} coming
              </span>
            )}
            <ChevronRight className="ml-auto size-3.5 transition-transform group-data-[state=open]/collapsible:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {items.map((item) => (
                <NavEntry key={item.label} item={item} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

export function AppSidebar() {
  const { org, canAny, isPlatformAdmin } = useWorkspace();
  const groups = org
    ? NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.permissions || canAny(i.permissions)) })).filter(
        (g) => g.items.length > 0,
      )
    : [];

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border px-3 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sidebar-primary to-indigo-500 text-white shadow-md shadow-sidebar-primary/30">
            <Building2 className="size-[18px]" />
          </div>
          <div className="grid leading-tight group-data-[collapsible=icon]:hidden">
            <span className="text-[15px] font-semibold tracking-tight text-white">HostelHub</span>
            <span className="text-xs text-sidebar-foreground/60">Hostel management</span>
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
        <p className="text-[11px] leading-snug text-sidebar-foreground/50">
          Phase {CURRENT_PHASE} of 8 is live. Modules marked "Soon" arrive in later phases.
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
