import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import type { BedStatus, Room } from "@/lib/hostel-types";

export interface BoardBed {
  id: string;
  label: string;
  status: BedStatus;
  status_reason: string | null;
  allocation?: { id: string; start_date: string; monthly_rent: number; resident: { id: string; full_name: string; phone: string | null } | null };
  reservation?: { id: string; reserved_until: string; guest_name: string | null; guest_phone: string | null; resident_id: string | null; resident: { full_name: string } | null };
}
export type BoardRoom = Room & { beds: BoardBed[] };

/** Rooms of a branch with each bed's current occupant or reservation. */
export function useRoomBoard(orgId: string, hostelId: string | undefined) {
  return useQuery({
    queryKey: ["org", orgId, "room-board", hostelId],
    enabled: !!hostelId,
    queryFn: async () => {
      const [rooms, allocs, holds] = await Promise.all([
        supabase.from("rooms").select("*, beds(id, label, status, status_reason)").eq("hostel_id", hostelId!),
        supabase.from("bed_allocations").select("id, bed_id, start_date, monthly_rent, resident:residents(id, full_name, phone)")
          .eq("hostel_id", hostelId!).eq("status", "active"),
        supabase.from("bed_reservations").select("id, bed_id, reserved_until, guest_name, guest_phone, resident_id, resident:residents(full_name)")
          .eq("hostel_id", hostelId!).eq("status", "active"),
      ]);
      const byBedAlloc = new Map(unwrap(allocs).map((a) => [a.bed_id, a]));
      const byBedHold = new Map(unwrap(holds).map((r) => [r.bed_id, r]));
      return unwrap(rooms)
        .map((r) => ({
          ...r,
          beds: [...r.beds]
            .sort((a, b) => a.label.length - b.label.length || a.label.localeCompare(b.label))
            .map((b) => ({ ...b, allocation: byBedAlloc.get(b.id), reservation: byBedHold.get(b.id) })),
        }))
        .sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true })) as BoardRoom[];
    },
  });
}

export const firstName = (n?: string | null) => (n ?? "").split(" ")[0];
