import { useNavigate } from "react-router-dom";
import { Building2, Check, ChevronsUpDown, LogOut, Plus, UserRound } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/providers/AuthProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { useBranch } from "@/providers/BranchProvider";
import { initials } from "@/lib/format";

export function Topbar() {
  const { signOut } = useAuth();
  const { context, org, switchOrg } = useWorkspace();
  const navigate = useNavigate();
  const profile = context?.profile;
  const { hostels, hostel, setHostelId } = useBranch();

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-white/90 px-4 backdrop-blur">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mx-1 h-5" />

      {context && context.organizations.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-9 gap-2 px-2 font-medium">
              <span className="max-w-[200px] truncate">{org?.name}</span>
              {org?.is_demo && <Badge variant="outline" className="border-warning text-warning">Demo</Badge>}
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
            <Button variant="outline" size="sm" className="h-8 gap-2 font-normal">
              <Building2 className="size-3.5 text-muted-foreground" />
              <span className="max-w-[180px] truncate">{hostel ? hostel.name : hostels.length > 1 ? "All branches" : hostels[0].name}</span>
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

      <div className="ml-auto flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-9 gap-2 px-1.5">
              <Avatar className="size-7">
                <AvatarFallback className="bg-primary/10 text-xs text-primary">
                  {initials(profile?.full_name, profile?.email ?? "?")}
                </AvatarFallback>
              </Avatar>
              <span className="hidden text-sm sm:inline">{profile?.full_name || profile?.email}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="truncate text-sm font-medium">{profile?.full_name || "Your account"}</div>
              <div className="truncate text-xs text-muted-foreground">{profile?.email}</div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate("/account")}>
              <UserRound className="size-4" /> My profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={async () => { await signOut(); navigate("/auth/sign-in"); }}>
              <LogOut className="size-4" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
