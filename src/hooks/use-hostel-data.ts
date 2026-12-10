import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import type { OccupancyRow } from "@/lib/hostel-types";
import { useWorkspace } from "@/providers/WorkspaceProvider";

/** Bed counts per branch the user can see (RLS-filtered on the server). */
export function useOccupancy(orgId: string) {
  return useQuery({
    queryKey: ["org", orgId, "occupancy"],
    queryFn: async () => unwrap(await supabase.rpc("get_occupancy_summary", { p_org: orgId })) as unknown as OccupancyRow[],
  });
}

export function useFloors(orgId: string, hostelId: string | undefined) {
  return useQuery({
    queryKey: ["org", orgId, "floors", hostelId],
    enabled: !!hostelId,
    queryFn: async () =>
      unwrap(await supabase.from("floors").select("*").eq("hostel_id", hostelId!).order("floor_number")),
  });
}

export function useRoomTypes(orgId: string) {
  return useQuery({
    queryKey: ["org", orgId, "room-types"],
    queryFn: async () => unwrap(await supabase.from("room_types").select("*").eq("organization_id", orgId).order("name")),
  });
}

/** Creating branches and room types needs an organization-wide role, not a branch role. */
export function useOrgWide() {
  const { org, can } = useWorkspace();
  const orgWide = !!org?.roles.some((r) => r.scope === "organization");
  return {
    canCreateBranch: orgWide && can("hostels.manage"),
    canManageRoomTypes: orgWide && can("rooms.manage"),
  };
}

/**
 * UI hint: may the user do `permission` in this branch? True when they hold
 * the permission and have an organization-wide role or a role on this
 * branch. The database re-checks every action per branch.
 */
export function useBranchCan(hostelId: string | undefined) {
  const { org, can } = useWorkspace();
  return (permission: string) =>
    !!hostelId && can(permission) && !!org?.roles.some((r) => r.scope === "organization" || r.hostel_id === hostelId);
}
