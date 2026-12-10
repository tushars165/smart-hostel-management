import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import type { Hostel } from "@/lib/hostel-types";
import { useWorkspace } from "./WorkspaceProvider";

// The chosen branch is a UI preference only; the database decides which
// branches the user can see (RLS on hostels).
const key = (orgId: string) => `hostelhub.branch.${orgId}`;

interface BranchState {
  hostels: Hostel[];
  loading: boolean;
  /** Selected branch, or null for "All branches". */
  hostel: Hostel | null;
  setHostelId: (id: string | null) => void;
}

const BranchContext = createContext<BranchState | null>(null);

export function BranchProvider({ children }: { children: ReactNode }) {
  const { org, can } = useWorkspace();
  const orgId = org?.id;
  const query = useQuery({
    queryKey: ["org", orgId, "hostels"],
    enabled: !!orgId && can("hostels.view"),
    queryFn: async () =>
      unwrap(await supabase.from("hostels").select("*").eq("organization_id", orgId!).order("name")),
  });
  const [selected, setSelected] = useState<Record<string, string | null>>({});

  const hostels = useMemo(() => query.data ?? [], [query.data]);
  const storedId = orgId ? (orgId in selected ? selected[orgId] : localStorage.getItem(key(orgId))) : null;
  const hostel = hostels.find((h) => h.id === storedId) ?? null;

  const setHostelId = useCallback(
    (id: string | null) => {
      if (!orgId) return;
      if (id) localStorage.setItem(key(orgId), id);
      else localStorage.removeItem(key(orgId));
      setSelected((s) => ({ ...s, [orgId]: id }));
    },
    [orgId],
  );

  const value = useMemo(() => ({ hostels, loading: query.isLoading, hostel, setHostelId }), [hostels, query.isLoading, hostel, setHostelId]);
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}

export function useBranch() {
  const ctx = useContext(BranchContext);
  if (!ctx) throw new Error("useBranch must be used inside BranchProvider");
  return ctx;
}

/**
 * For pages that work on one branch at a time: the selected branch, or the
 * first one the user can see when "All branches" is selected.
 */
export function useWorkingBranch() {
  const b = useBranch();
  return { ...b, working: b.hostel ?? b.hostels[0] ?? null };
}
