import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useRealtimeInvalidation } from "@/hooks/use-realtime-invalidation";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import type { OperationsSummary, ResidentOperationsPortal } from "@/lib/operations-types";

export const OPS_BUCKET = "operations-media";

export async function uploadOperationsMedia(orgId: string, hostelId: string, kind: "maintenance" | "visitors", file: File) {
  const ext = file.type === "application/pdf" ? "pdf" : file.type.split("/")[1].replace("jpeg", "jpg");
  const path = `${orgId}/${hostelId}/${kind}/${crypto.randomUUID()}.${ext}`;
  unwrap(await supabase.storage.from(OPS_BUCKET).upload(path, file, { contentType: file.type }));
  return path;
}

export async function openOpsMedia(path: string) {
  const { signedUrl } = unwrap(await supabase.storage.from(OPS_BUCKET).createSignedUrl(path, 300));
  window.open(signedUrl, "_blank", "noopener");
}

export function useOperationsRealtime(orgId: string | undefined) {
  useRealtimeInvalidation(
    orgId ? `phase7-live-${orgId}` : null,
    orgId
      ? [
          { table: "maintenance_requests", filter: `organization_id=eq.${orgId}` },
          { table: "visitor_logs", filter: `organization_id=eq.${orgId}` },
          { table: "inventory_items", filter: `organization_id=eq.${orgId}` },
        ]
      : [],
    orgId
      ? [
          ["org", orgId, "ops"],
          ["org", orgId, "maintenance"],
          ["org", orgId, "visitors"],
          ["org", orgId, "inventory"],
        ]
      : [],
  );
}

export function useOperationsSummary(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "ops", "summary", hostelId],
    enabled: !!org,
    queryFn: async () =>
      unwrap(
        await supabase.rpc("get_operations_summary", {
          p_org: org!.id,
          ...(hostelId ? { p_hostel_id: hostelId } : {}),
        }),
      ) as unknown as OperationsSummary,
  });
}

export function useMealPlans(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "plans", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("meal_plans").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.or(`hostel_id.is.null,hostel_id.eq.${hostelId}`);
      return unwrap(await q.order("name"));
    },
  });
}

export function useMealSubscriptions(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "subs", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("resident_meal_subscriptions").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }));
    },
  });
}

export function useFoodMenus(hostelId: string | null, startDate: string, endDate: string) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "menus", hostelId, startDate, endDate],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase
        .from("food_menus")
        .select("*")
        .eq("organization_id", org!.id)
        .gte("menu_date", startDate)
        .lte("menu_date", endDate);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("menu_date").order("meal_slot"));
    },
  });
}

export function useMealAttendance(hostelId: string | null, mealDate: string) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "attendance", hostelId, mealDate],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("meal_attendance").select("*").eq("organization_id", org!.id).eq("meal_date", mealDate);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q);
    },
  });
}

export function useFoodPreferences(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "preferences", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("food_preferences").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q);
    },
  });
}

export function useMealFeedback(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "feedback", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("meal_feedback").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }).limit(100));
    },
  });
}

export function useFoodExpenses(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "kitchen", "expenses", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("food_expenses").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("expense_date", { ascending: false }).limit(150));
    },
  });
}

export function useInventoryItems(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "inventory", "items", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("inventory_items").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("name"));
    },
  });
}

export function useInventoryTransactions(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "inventory", "txns", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("inventory_transactions").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }).limit(150));
    },
  });
}

export function useMaintenanceRequests(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "maintenance", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("maintenance_requests").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("created_at", { ascending: false }).limit(250));
    },
  });
}

export function useVisitorLogs(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "visitors", "logs", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase
        .from("visitor_logs")
        .select("*, visitor:visitors(id, full_name, phone, id_type, id_number_masked, photo_path, company_or_relation)")
        .eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("entry_time", { ascending: false }).limit(250));
    },
  });
}

export function useStaffProfiles(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "staff", "profiles", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("staff_profiles").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.or(`hostel_id.is.null,hostel_id.eq.${hostelId}`);
      return unwrap(await q.order("full_name"));
    },
  });
}

export function useStaffShifts(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "staff", "shifts", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("staff_shifts").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("shift_date", { ascending: false }).limit(250));
    },
  });
}

export function useResidentOperationsPortal() {
  return useQuery({
    queryKey: ["portal", "resident-operations"],
    queryFn: async () => unwrap(await supabase.rpc("get_resident_operations")) as unknown as ResidentOperationsPortal[],
  });
}
