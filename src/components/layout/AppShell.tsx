import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { Ban } from "lucide-react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { Skeleton } from "@/components/ui/skeleton";
import { AppSidebar } from "./AppSidebar";
import { Topbar } from "./Topbar";
import { BranchProvider } from "@/providers/BranchProvider";

export function AppShell() {
  const { org } = useWorkspace();
  return (
    <BranchProvider>
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="bg-background">
        <Topbar />
        <main className="w-full flex-1 p-4 md:p-6 lg:px-8">
          {org && org.status !== "active" ? (
            <Alert variant="destructive" className="mb-6 bg-white">
              <Ban className="size-4" />
              <AlertTitle>{org.name} is {org.status}</AlertTitle>
              <AlertDescription>
                {org.status_reason ? `${org.status_reason}. ` : ""}
                Access to this organization's data is paused. Contact HostelHub support to restore it.
              </AlertDescription>
            </Alert>
          ) : org && !org.subscription_active ? (
            <Alert className="mb-6 border-warning/40 bg-orange-50">
              <AlertTitle>Subscription inactive</AlertTitle>
              <AlertDescription>
                The trial or subscription for {org.name} has ended. Ask the organization owner to renew it.
              </AlertDescription>
            </Alert>
          ) : null}
          <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
            <Outlet />
          </Suspense>
        </main>
        <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-white/60 px-6 py-3 text-xs text-muted-foreground">
          <span>{new Date().getFullYear()} © HostelHub</span>
          <span>Multi-Tenant Hostel Management Platform</span>
        </footer>
      </SidebarInset>
    </SidebarProvider>
    </BranchProvider>
  );
}
