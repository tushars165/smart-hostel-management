import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Lock } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { EmptyState, FullPageLoader, QueryError } from "./States";

export function RequireAuth() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoader />;
  if (!session) return <Navigate to={`/auth/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Outlet />;
}

/** Inside the app shell: waits for the user's context and sends people without an organization to onboarding. */
export function RequireWorkspace() {
  const { context, loading, error, org, isPlatformAdmin } = useWorkspace();
  const { pathname } = useLocation();
  if (loading) return <FullPageLoader />;
  if (error || !context) return <div className="p-6"><QueryError error={error} /></div>;
  if (!org && !pathname.startsWith("/platform") && pathname !== "/account") {
    return <Navigate to={isPlatformAdmin ? "/platform" : "/onboarding"} replace />;
  }
  return <Outlet />;
}

export function RequirePermission({ permission, children }: { permission: string | string[]; children: ReactNode }) {
  const { can } = useWorkspace();
  const allowed = Array.isArray(permission) ? permission.some((p) => can(p)) : can(permission);
  if (!allowed) {
    return <EmptyState icon={Lock} title="You don't have access to this page" description="Ask an organization owner or admin if you need it." />;
  }
  return <>{children}</>;
}

export function RequirePlatformAdmin() {
  const { isPlatformAdmin } = useWorkspace();
  if (!isPlatformAdmin) return <Navigate to="/" replace />;
  return <Outlet />;
}
