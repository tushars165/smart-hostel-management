import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";
import { describeAudit, entityLabel } from "@/lib/audit";
import { useProfileNames } from "@/hooks/use-profiles";
import { useOrg } from "@/providers/WorkspaceProvider";

const PAGE = 25;
const ENTITIES = ["organizations", "organization_settings", "organization_members", "member_roles", "subscriptions", "organization_invitations"];

type Row = { id: number; action: string; entity_type: string; entity_id: string | null; actor_id: string | null; old_data: unknown; new_data: unknown; created_at: string };

function changedFields(row: Row) {
  const o = (row.old_data ?? {}) as Record<string, unknown>;
  const n = (row.new_data ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])].filter((k) => !["updated_at", "created_at"].includes(k));
  return row.action === "update" ? keys.filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k])) : keys;
}

export default function AuditLogs() {
  const org = useOrg();
  const [entity, setEntity] = useState("all");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);

  const logs = useQuery({
    queryKey: ["org", org.id, "audit", entity, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = supabase.from("audit_logs").select("id, action, entity_type, entity_id, actor_id, old_data, new_data, created_at", { count: "exact" })
        .eq("organization_id", org.id).order("created_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
      if (entity !== "all") q = q.eq("entity_type", entity);
      const res = await q;
      return { rows: unwrap(res) as Row[], count: res.count ?? 0 };
    },
  });
  const names = useProfileNames((logs.data?.rows ?? []).map((r) => r.actor_id));
  const pages = Math.max(1, Math.ceil((logs.data?.count ?? 0) / PAGE));

  return (
    <>
      <PageHeader title="Audit logs" description="A permanent record of changes in this organization. Entries cannot be edited or deleted." />
      <div className="mb-4 flex items-center gap-2">
        <Select value={entity} onValueChange={(v) => { setEntity(v); setPage(0); }}>
          <SelectTrigger className="w-60"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All record types</SelectItem>
            {ENTITIES.map((e) => <SelectItem key={e} value={e}>{entityLabel(e)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Card>
        <CardContent>
          {logs.error ? <QueryError error={logs.error} /> : !logs.data ? <LoadingRows rows={8} /> : logs.data.rows.length === 0 ? (
            <EmptyState title="No entries" />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Event</TableHead><TableHead>Record</TableHead><TableHead>By</TableHead></TableRow></TableHeader>
              <TableBody>
                {logs.data.rows.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => setSelected(r)}>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{fmtDateTime(r.created_at)}</TableCell>
                    <TableCell>{describeAudit(r)}</TableCell>
                    <TableCell><Badge variant="outline">{entityLabel(r.entity_type)}</Badge></TableCell>
                    <TableCell className="text-sm">{r.actor_id ? names.data?.get(r.actor_id) ?? "Staff member" : "System"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
            <span>{logs.data?.count ?? 0} entries</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span>Page {page + 1} of {pages}</span>
              <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>{describeAudit(selected)}</SheetTitle>
                <SheetDescription>{fmtDateTime(selected.created_at)} · {selected.actor_id ? names.data?.get(selected.actor_id) ?? "Staff member" : "System"}</SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-6">
                <Table>
                  <TableHeader><TableRow><TableHead>Field</TableHead><TableHead>Before</TableHead><TableHead>After</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {changedFields(selected).map((k) => (
                      <TableRow key={k}>
                        <TableCell className="font-mono text-xs">{k}</TableCell>
                        <TableCell className="max-w-[140px] truncate font-mono text-xs text-muted-foreground">{JSON.stringify((selected.old_data as Record<string, unknown> | null)?.[k] ?? null)}</TableCell>
                        <TableCell className="max-w-[140px] truncate font-mono text-xs">{JSON.stringify((selected.new_data as Record<string, unknown> | null)?.[k] ?? null)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
