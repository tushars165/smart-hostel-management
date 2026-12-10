import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtMoney } from "@/lib/format";
import type { FinanceSummary } from "@/lib/finance-types";
import type { Database } from "@/integrations/supabase/types";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";

/** Formats money in the organization's currency (from organization settings). */
export function useMoney() {
  const org = useOrg();
  const settings = useQuery({
    queryKey: ["org", org.id, "currency"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () =>
      unwrap(await supabase.from("organization_settings").select("currency").eq("organization_id", org.id).maybeSingle()),
  });
  const currency = settings.data?.currency ?? "INR";
  return (n: number | null | undefined) => fmtMoney(n === null || n === undefined ? n : Number(n), currency);
}

export function useFinanceSummary(hostelId: string | null, enabled = true) {
  const org = useOrg();
  const { can } = useWorkspace();
  return useQuery({
    queryKey: ["org", org.id, "finance", "summary", hostelId],
    enabled: enabled && can("finance.view"),
    queryFn: async () =>
      unwrap(await supabase.rpc("get_finance_summary", { p_org: org.id, ...(hostelId ? { p_hostel_id: hostelId } : {}) })) as unknown as FinanceSummary,
  });
}

export function useFeeCategories() {
  const org = useOrg();
  return useQuery({
    queryKey: ["org", org.id, "finance", "fee-categories"],
    queryFn: async () =>
      unwrap(await supabase.from("fee_categories").select("*").eq("organization_id", org.id).order("is_system", { ascending: false }).order("name")),
  });
}

export function useTaxRates() {
  const org = useOrg();
  return useQuery({
    queryKey: ["org", org.id, "finance", "tax-rates"],
    queryFn: async () => unwrap(await supabase.from("tax_rates").select("*").eq("organization_id", org.id).order("name")),
  });
}

export function useBillingSettings() {
  const org = useOrg();
  return useQuery({
    queryKey: ["org", org.id, "finance", "billing-settings"],
    queryFn: async () =>
      unwrap(await supabase.from("billing_settings").select("*").eq("organization_id", org.id).maybeSingle()),
  });
}

/** A row of get_resident_directory (see migration 20261210000800). */
export interface DirectoryResident {
  id: string; hostel_id: string; full_name: string; resident_code: string; phone: string | null; email: string | null;
  status: Database["public"]["Enums"]["resident_status"]; photo_path: string | null; left_on: string | null;
  address_line: string | null; city: string | null; state: string | null; pin_code: string | null;
  room: string | null; has_active_bed: boolean;
}

/**
 * Basic resident identity (name, code, room) for finance screens. Comes from
 * get_resident_directory, so accountants see names without access to full
 * resident profiles.
 */
export function useResidentDirectory(ids: (string | null | undefined)[] | null, opts: { hostelId?: string | null; includeLeft?: boolean } = {}) {
  const org = useOrg();
  const unique = ids ? [...new Set(ids.filter(Boolean) as string[])].sort() : null;
  const q = useQuery({
    queryKey: ["org", org.id, "resident-directory", unique, opts.hostelId ?? null, opts.includeLeft ?? true],
    enabled: unique === null || unique.length > 0,
    queryFn: async () => unwrap(await supabase.rpc("get_resident_directory", {
      p_org: org.id, ...(unique ? { p_ids: unique } : {}), ...(opts.hostelId ? { p_hostel_id: opts.hostelId } : {}), p_include_left: opts.includeLeft ?? true,
    })) as unknown as DirectoryResident[],
  });
  const map = new Map((q.data ?? []).map((r) => [r.id, r]));
  return { ...q, list: q.data ?? [], get: (id: string | null | undefined) => (id ? map.get(id) : undefined) };
}

/** Residents the caller can bill, for pickers (not moved out). */
export function useBillableResidents(hostelId: string | null) {
  return useResidentDirectory(null, { hostelId, includeLeft: false });
}

export const financeKey = (orgId: string) => ["org", orgId, "finance"];
