import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";

/** Names for a set of user ids (RLS returns only profiles the caller may see). */
export function useProfileNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter(Boolean) as string[])].sort();
  return useQuery({
    queryKey: ["profiles", unique],
    enabled: unique.length > 0,
    queryFn: async () => {
      const rows = unwrap(await supabase.from("profiles").select("id, full_name, email").in("id", unique));
      return new Map(rows.map((r) => [r.id, r.full_name || r.email || "Unknown user"]));
    },
  });
}
