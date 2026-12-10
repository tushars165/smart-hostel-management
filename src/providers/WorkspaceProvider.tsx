import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import type { MyContext, OrgMembership, RoleKey } from "@/lib/app-types";
import { applySectorTheme, getSectorTheme, type SectorTheme } from "@/lib/themes";
import { useAuth } from "./AuthProvider";

// Only a UI preference (which org was open last) is remembered locally.
// Every permission comes from the database on each load.
const LAST_ORG_KEY = "hostelhub.lastOrg";

interface WorkspaceState {
  context: MyContext | undefined;
  loading: boolean;
  error: unknown;
  org: OrgMembership | null;
  switchOrg: (id: string) => void;
  can: (permission: string) => boolean;
  canAny: (permissions: string[]) => boolean;
  hasRole: (...roles: RoleKey[]) => boolean;
  isPlatformAdmin: boolean;
  theme: SectorTheme;
  refresh: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceState | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const userId = session?.user.id;

  const query = useQuery({
    queryKey: ["my-context", userId],
    enabled: !!userId,
    queryFn: async () => unwrap(await supabase.rpc("get_my_context")) as unknown as MyContext,
  });

  const [orgId, setOrgId] = useState<string | null>(() => localStorage.getItem(LAST_ORG_KEY));
  const orgs = query.data?.organizations ?? [];
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0] ?? null;
  const activeThemeKey = org?.theme_key ?? query.data?.platform_theme_key ?? "corporate_pg";
  const theme = useMemo(() => getSectorTheme(activeThemeKey), [activeThemeKey]);

  useEffect(() => {
    if (org && org.id !== orgId) setOrgId(org.id);
  }, [org, orgId]);

  useEffect(() => {
    applySectorTheme(activeThemeKey);
  }, [activeThemeKey]);

  const switchOrg = useCallback(
    (id: string) => {
      localStorage.setItem(LAST_ORG_KEY, id);
      setOrgId(id);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] === "org" });
    },
    [qc],
  );

  const value = useMemo<WorkspaceState>(() => {
    const active = org?.status === "active";
    const perms = new Set(active ? org?.permissions : []);
    return {
      context: query.data,
      loading: query.isLoading,
      error: query.error,
      org,
      switchOrg,
      can: (p) => perms.has(p),
      canAny: (ps) => ps.some((p) => perms.has(p)),
      hasRole: (...roles) => !!org && active && org.roles.some((r) => roles.includes(r.key)),
      isPlatformAdmin: !!query.data?.is_platform_admin,
      theme,
      refresh: async () => {
        await qc.invalidateQueries({ queryKey: ["my-context"] });
      },
    };
  }, [org, query.data, query.isLoading, query.error, switchOrg, qc]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}

/** The current organization; only call inside routes that require one. */
export function useOrg() {
  const { org } = useWorkspace();
  if (!org) throw new Error("No organization selected");
  return org;
}
