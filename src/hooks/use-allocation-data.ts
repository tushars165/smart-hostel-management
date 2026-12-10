import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";

export interface BedOption {
  id: string;
  label: string;
  status: string;
  hostel_id: string;
  room: {
    id: string; room_number: string; monthly_rent: number; security_deposit: number; status: string; sharing: string;
    floor: { name: string } | null; hostel: { name: string } | null;
  } | null;
}

/** Free beds in rooms that accept allocations (optionally one branch). */
export function useAvailableBeds(orgId: string, hostelId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["org", orgId, "available-beds", hostelId ?? "all"],
    enabled,
    queryFn: async () => {
      let q = supabase.from("beds")
        .select("id, label, status, hostel_id, room:rooms(id, room_number, monthly_rent, security_deposit, status, sharing, floor:floors(name), hostel:hostels(name))")
        .eq("organization_id", orgId).eq("status", "available");
      if (hostelId) q = q.eq("hostel_id", hostelId);
      const rows = unwrap(await q) as unknown as BedOption[];
      return rows
        .filter((b) => b.room?.status === "active")
        .sort((a, b) => (a.room?.hostel?.name ?? "").localeCompare(b.room?.hostel?.name ?? "")
          || (a.room?.room_number ?? "").localeCompare(b.room?.room_number ?? "", undefined, { numeric: true })
          || a.label.localeCompare(b.label));
    },
  });
}

/** Active residents with no current bed. */
export function useUnallocatedResidents(orgId: string, enabled = true) {
  return useQuery({
    queryKey: ["org", orgId, "unallocated-residents"],
    enabled,
    queryFn: async () => {
      const rows = unwrap(await supabase.from("residents")
        .select("id, full_name, phone, hostel_id, bed_allocations(status)")
        .eq("organization_id", orgId).eq("status", "active").order("full_name"));
      return rows.filter((r) => !r.bed_allocations.some((a) => a.status === "active"));
    },
  });
}

/** Everything that changes when a bed moves. */
export function useRefreshAllocations(orgId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["org", orgId] });
}

export const bedName = (b: Pick<BedOption, "label" | "room">, withHostel = false) =>
  `${withHostel && b.room?.hostel ? `${b.room.hostel.name} · ` : ""}Room ${b.room?.room_number ?? "?"} · Bed ${b.label}`;
