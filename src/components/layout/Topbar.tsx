import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, Building2, Check, CheckCheck, ChevronsUpDown, LogOut, Plus, Search, UserRound } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Bell3DIcon, Hostel3DIcon, SmoothSolidIcon } from "@/components/common/Icons3D";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useGlobalSearch, useMyNotifications, useNotificationsRealtime } from "@/hooks/use-system-data";
import { useAuth } from "@/providers/AuthProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { useBranch } from "@/providers/BranchProvider";
import { fromNow, initials } from "@/lib/format";

export function Topbar() {
  const { signOut } = useAuth();
  const { context, org, switchOrg } = useWorkspace();
  const navigate = useNavigate();
  const profile = context?.profile;
  const { hostels, hostel, setHostelId } = useBranch();
  useNotificationsRealtime(org?.id);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const search = useGlobalSearch(searchQuery);
  const notifs = useMyNotifications();
  const unread = (notifs.data ?? []).filter((n) => !n.read_at);

  const markRead = useActionMutation(
    () => supabase.rpc("mark_notifications_read"),
    { invalidate: [["my-notifications"]] },
  );

  return (
    <header className="admin-header-gradient sticky top-0 z-20 flex h-[60px] items-center gap-2.5 border-b border-border/80 px-4 backdrop-blur-md lg:px-6">
      <SidebarTrigger className="-ml-1 size-9 rounded-lg text-slate-600 hover:bg-muted" />
      <Separator orientation="vertical" className="mx-0.5 h-5 bg-border" />

      {context && context.organizations.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-9 gap-2 rounded-lg px-2.5 font-medium text-slate-800 hover:bg-muted">
              <Hostel3DIcon className="size-5" />
              <span className="max-w-[180px] truncate">{org?.name}</span>
              <ChevronsUpDown className="size-4 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Organizations</DropdownMenuLabel>
            {context.organizations.map((o) => (
              <DropdownMenuItem key={o.id} onClick={() => { switchOrg(o.id); navigate("/"); }}>
                <span className="flex-1 truncate">{o.name}</span>
                {o.status !== "active" && <Badge variant="destructive">{o.status}</Badge>}
                {o.id === org?.id && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate("/onboarding")}>
              <Plus className="size-4" /> New organization
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {hostels.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-2 rounded-lg border-border bg-white font-normal text-slate-700 shadow-none hover:bg-muted">
              <SmoothSolidIcon icon={Building2} className="size-3.5 text-primary" />
              <span className="max-w-[160px] truncate">{hostel ? hostel.name : hostels.length > 1 ? "All branches" : hostels[0].name}</span>
              <ChevronsUpDown className="size-3.5 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Branch</DropdownMenuLabel>
            {hostels.length > 1 && (
              <DropdownMenuItem onClick={() => setHostelId(null)}>
                <span className="flex-1">All branches</span>
                {!hostel && <Check className="size-4" />}
              </DropdownMenuItem>
            )}
            {hostels.map((h) => (
              <DropdownMenuItem key={h.id} onClick={() => setHostelId(h.id)}>
                <span className="flex-1 truncate">{h.name}</span>
                <span className="font-mono text-[10px] text-muted-foreground">{h.code}</span>
                {hostel?.id === h.id && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {org && (
        <div className="relative hidden md:block md:w-64 lg:w-72">
          <SmoothSolidIcon icon={Search} filled={false} className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <Input
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
            onChange={(e) => { setSearchQuery(e.target.value); setSearchOpen(true); }}
            placeholder="Quick search residents, invoices, branches…"
            className="h-9 rounded-lg border-transparent bg-[#f4f6fa] pl-9 text-sm shadow-none focus-visible:border-primary/40 focus-visible:bg-white"
          />
          {searchOpen && searchQuery.trim().length >= 2 && (
            <div className="absolute top-10 left-0 z-30 w-80 rounded-lg border bg-white p-1 shadow-lg">
              {search.isLoading ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">Searching…</p>
              ) : (search.data ?? []).length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">No matches found</p>
              ) : (
                <ul className="divide-y">
                  {search.data!.map((hit) => (
                    <li key={`${hit.kind}-${hit.id}`}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-xs hover:bg-slate-50"
                        onMouseDown={() => {
                          setSearchOpen(false);
                          setSearchQuery("");
                          navigate(hit.url);
                        }}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{hit.label}</p>
                          <p className="truncate text-muted-foreground">{hit.sublabel}</p>
                        </div>
                        <Badge variant="outline" className="shrink-0 capitalize text-[10px]">{hit.kind}</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <div className="ml-auto flex items-center gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="relative size-9 rounded-full bg-[#f4f6fa] text-slate-600 transition-colors hover:bg-accent hover:text-primary" aria-label="Notifications">
              {unread.length > 0 ? <Bell3DIcon className="size-5" /> : <SmoothSolidIcon icon={Bell} className="size-4 text-slate-600" />}
              {unread.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-destructive text-[10px] font-semibold text-white">
                  {unread.length > 9 ? "9+" : unread.length}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <div className="flex items-center justify-between border-b px-3 py-2.5">
              <span className="text-sm font-semibold">Notifications</span>
              {unread.length > 0 && (
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => markRead.mutate(undefined)}>
                  <CheckCheck className="size-3.5" />Mark read
                </Button>
              )}
            </div>
            {(notifs.data ?? []).length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">You're all caught up.</p>
            ) : (
              <ul className="max-h-72 divide-y overflow-y-auto">
                {notifs.data!.slice(0, 6).map((n) => (
                  <li key={n.id} className={`p-3 text-xs ${!n.read_at ? "bg-blue-50/50" : ""}`}>
                    <p className="font-medium text-slate-900">{n.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-muted-foreground">{n.body}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">{fromNow(n.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t p-2 text-center">
              <Button variant="link" size="sm" className="h-7 text-xs" asChild>
                <Link to="/notifications">View all notifications</Link>
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-10 gap-2.5 rounded-lg px-2 hover:bg-muted">
              <Avatar className="size-8 ring-1 ring-border">
                <AvatarFallback className="bg-primary text-xs font-semibold text-white">
                  {initials(profile?.full_name, profile?.email ?? "?")}
                </AvatarFallback>
              </Avatar>
              <div className="hidden text-left leading-tight sm:block">
                <div className="max-w-[130px] truncate text-[13px] font-semibold text-slate-800">
                  {profile?.full_name || profile?.email}
                </div>
                <div className="max-w-[130px] truncate text-[11px] font-normal text-muted-foreground">
                  {org?.roles?.[0]?.name ?? "Admin"}
                </div>
              </div>
              <ChevronsUpDown className="hidden size-3.5 text-muted-foreground sm:block" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="truncate text-sm font-medium">{profile?.full_name || "Your account"}</div>
              <div className="truncate text-xs text-muted-foreground">{profile?.email}</div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate("/account")}>
              <SmoothSolidIcon icon={UserRound} className="size-4 text-blue-600" /> My profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={async () => { await signOut(); navigate("/auth/sign-in"); }}>
              <SmoothSolidIcon icon={LogOut} className="size-4 text-rose-600" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
