import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useRealtimeInvalidation } from "@/hooks/use-realtime-invalidation";
import { RESIDENT_BUCKET } from "@/hooks/use-resident-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import type {
  ComplianceSummary,
  GuardianCompliancePortal,
  ResidentCompliancePortal,
} from "@/lib/compliance-types";

export function useComplianceRealtime(orgId: string | undefined) {
  useRealtimeInvalidation(
    orgId ? `phase6-live-${orgId}` : null,
    orgId
      ? [
          { table: "rule_violations", filter: `organization_id=eq.${orgId}` },
          { table: "disciplinary_actions", filter: `organization_id=eq.${orgId}` },
          { table: "announcements", filter: `organization_id=eq.${orgId}` },
        ]
      : [],
    orgId
      ? [
          ["org", orgId, "compliance"],
          ["org", orgId, "rules"],
          ["org", orgId, "violations"],
          ["org", orgId, "discipline"],
          ["org", orgId, "announcements"],
        ]
      : [],
  );
}

export function useHostelRules(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "rules", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("hostel_rules").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.or(`hostel_id.is.null,hostel_id.eq.${hostelId}`);
      return unwrap(await q.order("is_active", { ascending: false }).order("effective_from", { ascending: false }));
    },
  });
}

export function useRuleAcknowledgements(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "rules", "acks", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("rule_acknowledgements").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("acknowledged_at", { ascending: false }));
    },
  });
}

export function useComplianceSummary(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "compliance", "summary", hostelId],
    enabled: !!org,
    queryFn: async () =>
      unwrap(
        await supabase.rpc("get_compliance_summary", {
          p_org: org!.id,
          ...(hostelId ? { p_hostel_id: hostelId } : {}),
        }),
      ) as unknown as ComplianceSummary,
  });
}

export function useRuleViolations(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "violations", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("rule_violations").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("occurred_at", { ascending: false }).limit(250));
    },
  });
}

export function useDisciplinaryActions(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "discipline", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("disciplinary_actions").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.eq("hostel_id", hostelId);
      return unwrap(await q.order("issued_at", { ascending: false }).limit(250));
    },
  });
}

export function useAnnouncements(hostelId: string | null) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "announcements", hostelId],
    enabled: !!org,
    queryFn: async () => {
      let q = supabase.from("announcements").select("*").eq("organization_id", org!.id);
      if (hostelId) q = q.or(`hostel_id.is.null,hostel_id.eq.${hostelId}`);
      return unwrap(await q.order("is_pinned", { ascending: false }).order("published_at", { ascending: false }).limit(100));
    },
  });
}

export function useResidentCompliancePortal() {
  return useQuery({
    queryKey: ["portal", "resident-compliance"],
    queryFn: async () => unwrap(await supabase.rpc("get_resident_compliance")) as unknown as ResidentCompliancePortal[],
  });
}

export function useGuardianCompliancePortal() {
  return useQuery({
    queryKey: ["portal", "guardian-compliance"],
    queryFn: async () => unwrap(await supabase.rpc("get_guardian_compliance")) as unknown as GuardianCompliancePortal[],
  });
}

const fileExt = (f: File) => (f.type === "application/pdf" ? "pdf" : f.type.split("/")[1].replace("jpeg", "jpg"));

export async function uploadViolationEvidence(
  orgId: string,
  hostelId: string,
  violationId: string,
  residentId: string,
  file: File,
  caption?: string,
) {
  const path = `${orgId}/${residentId}/violation/${crypto.randomUUID()}.${fileExt(file)}`;
  unwrap(await supabase.storage.from(RESIDENT_BUCKET).upload(path, file, { contentType: file.type }));
  const res = await supabase.from("violation_evidence").insert({
    organization_id: orgId,
    hostel_id: hostelId,
    violation_id: violationId,
    resident_id: residentId,
    storage_path: path,
    file_name: file.name,
    mime_type: file.type,
    size_bytes: file.size,
    caption: caption?.trim() || null,
  });
  if (res.error) {
    await supabase.storage.from(RESIDENT_BUCKET).remove([path]);
    throw res.error;
  }
  return path;
}
