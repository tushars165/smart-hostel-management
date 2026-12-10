import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useRealtimeInvalidation } from "@/hooks/use-realtime-invalidation";
import { RESIDENT_BUCKET } from "@/hooks/use-resident-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import type {
  AttendanceSummary,
  GuardianAttendancePortal,
  ResidentAttendancePortal,
} from "@/lib/attendance-types";

export interface ResidentBasic {
  id: string;
  hostel_id: string;
  full_name: string;
  resident_code: string;
  phone: string | null;
  email: string | null;
  status: string;
  photo_path: string | null;
  room: string | null;
  has_active_bed: boolean;
}

/** Basic resident directory (available to security guards, wardens, hostel admins). */
export function useAttendanceResidents(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "attendance-residents", hostelId],
    enabled: !!org,
    queryFn: async () =>
      unwrap(
        await supabase.rpc("get_resident_directory", {
          p_org: org!.id,
          ...(hostelId ? { p_hostel_id: hostelId } : {}),
          p_include_left: false,
        }),
      ) as unknown as ResidentBasic[],
  });
}

export function useAttendanceSummary(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "attendance-summary", hostelId],
    enabled: !!org,
    queryFn: async () =>
      unwrap(
        await supabase.rpc("get_attendance_summary", {
          p_org: org!.id,
          ...(hostelId ? { p_hostel_id: hostelId } : {}),
        }),
      ) as unknown as AttendanceSummary,
  });
}

/** Subscribes to Supabase Realtime changes on Phase 5 tables and invalidates org attendance/leave queries. */
export function useAttendanceRealtime(orgId: string | undefined) {
  useRealtimeInvalidation(
    orgId ? `phase5-live-${orgId}` : null,
    orgId
      ? [
          { table: "resident_presence", filter: `organization_id=eq.${orgId}` },
          { event: "INSERT", table: "attendance_logs", filter: `organization_id=eq.${orgId}` },
          { table: "leave_requests", filter: `organization_id=eq.${orgId}` },
          { table: "outpasses", filter: `organization_id=eq.${orgId}` },
          { table: "attendance_exceptions", filter: `organization_id=eq.${orgId}` },
        ]
      : [],
    orgId
      ? [
          ["org", orgId, "attendance"],
          ["org", orgId, "attendance-summary"],
          ["org", orgId, "presence"],
          ["org", orgId, "leave"],
          ["org", orgId, "outpasses"],
          ["org", orgId, "exceptions"],
        ]
      : [],
  );
}

export function usePresenceList(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "presence", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("resident_presence").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("updated_at", { ascending: false }));
    },
  });
}

export function useAttendanceLogs(hostelId: string | null, limit = 200) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "attendance", "logs", hostelId, limit],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("attendance_logs").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("event_time", { ascending: false }).limit(limit));
    },
  });
}

export function useAttendanceExceptions(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "exceptions", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("attendance_exceptions").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("detected_at", { ascending: false }).limit(200));
    },
  });
}

export function useAttendanceCorrections(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "attendance", "corrections", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("attendance_corrections").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }).limit(100));
    },
  });
}

export function useGateDevices(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "attendance", "devices", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("entry_exit_devices").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("name"));
    },
  });
}

export function useLeaveRequests(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "leave", "requests", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("leave_requests").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }).limit(250));
    },
  });
}

export function useOutpasses(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "outpasses", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("outpasses").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }).limit(250));
    },
  });
}

export function useLeaveReturns(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "leave", "returns", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("leave_return_records").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("actual_return", { ascending: false }).limit(200));
    },
  });
}

export function useResidentAttendancePortal() {
  return useQuery({
    queryKey: ["portal", "resident-attendance"],
    queryFn: async () => unwrap(await supabase.rpc("get_resident_attendance_leave")) as unknown as ResidentAttendancePortal[],
  });
}

export function useGuardianAttendancePortal() {
  return useQuery({
    queryKey: ["portal", "guardian-attendance"],
    queryFn: async () => unwrap(await supabase.rpc("get_guardian_attendance_leave")) as unknown as GuardianAttendancePortal[],
  });
}

const docExt = (f: File) => (f.type === "application/pdf" ? "pdf" : f.type.split("/")[1].replace("jpeg", "jpg"));

export async function uploadLeaveDocument(orgId: string, residentId: string, file: File) {
  const path = `${orgId}/${residentId}/leave/${crypto.randomUUID()}.${docExt(file)}`;
  unwrap(await supabase.storage.from(RESIDENT_BUCKET).upload(path, file, { contentType: file.type }));
  return path;
}
