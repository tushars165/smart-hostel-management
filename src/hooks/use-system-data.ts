import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useRealtimeInvalidation } from "@/hooks/use-realtime-invalidation";
import { useAuth } from "@/providers/AuthProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";

export interface SearchHit {
  kind: "resident" | "invoice" | "hostel" | "maintenance";
  id: string;
  label: string;
  sublabel: string;
  url: string;
}

export function useNotificationsRealtime(orgId: string | undefined) {
  const { session } = useAuth();
  const userId = session?.user?.id;
  useRealtimeInvalidation(
    userId ? `phase8-notifs-${userId}-${orgId ?? "global"}` : null,
    userId ? [{ table: "notifications", filter: `user_id=eq.${userId}` }] : [],
    orgId ? [["my-notifications"], ["org", orgId, "notifications"]] : [["my-notifications"]],
  );
}

export function useMyNotifications() {
  const { session } = useAuth();
  return useQuery({
    queryKey: ["my-notifications", session?.user?.id],
    enabled: !!session?.user?.id,
    queryFn: async () =>
      unwrap(
        await supabase
          .from("notifications")
          .select("*")
          .eq("user_id", session!.user.id)
          .order("created_at", { ascending: false })
          .limit(50),
      ),
  });
}

export function useAutomationRules() {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "notifications", "automations"],
    enabled: !!org,
    queryFn: async () =>
      unwrap(await supabase.from("automation_rules").select("*").eq("organization_id", org!.id).order("name")),
  });
}

export function useNotificationTemplates() {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "notifications", "templates"],
    enabled: !!org,
    queryFn: async () =>
      unwrap(
        await supabase
          .from("notification_templates")
          .select("*")
          .or(`organization_id.is.null,organization_id.eq.${org!.id}`)
          .order("event_key"),
      ),
  });
}

export function useNotificationLogs() {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "notifications", "logs"],
    enabled: !!org,
    queryFn: async () =>
      unwrap(
        await supabase
          .from("notification_logs")
          .select("*")
          .eq("organization_id", org!.id)
          .order("created_at", { ascending: false })
          .limit(200),
      ),
  });
}

export function useReportDataset(
  reportKey: string,
  hostelId: string | null,
  startDate: string,
  endDate: string,
) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "reports", reportKey, hostelId, startDate, endDate],
    enabled: !!org && !!reportKey,
    queryFn: async () =>
      unwrap(
        await supabase.rpc("get_report_dataset", {
          p_org: org!.id,
          p_report_key: reportKey,
          ...(hostelId ? { p_hostel_id: hostelId } : {}),
          p_start_date: startDate || undefined,
          p_end_date: endDate || undefined,
        }),
      ) as unknown as Record<string, unknown>[],
  });
}

export function useGlobalSearch(query: string) {
  const { org } = useWorkspace();
  return useQuery({
    queryKey: ["org", org?.id, "global-search", query],
    enabled: !!org && query.trim().length >= 2,
    queryFn: async () =>
      unwrap(await supabase.rpc("global_search", { p_org: org!.id, p_query: query.trim() })) as unknown as SearchHit[],
  });
}
