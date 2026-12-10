import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Gavel, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useMoney } from "@/hooks/use-finance-data";
import { fmtDateTime } from "@/lib/format";
import { actionTypeLabel } from "@/lib/compliance-types";

export function ResidentComplianceTab({ residentId }: { residentId: string }) {
  const money = useMoney();

  const violations = useQuery({
    queryKey: ["resident", residentId, "violations"],
    queryFn: async () =>
      unwrap(await supabase.from("rule_violations").select("*").eq("resident_id", residentId).order("occurred_at", { ascending: false })),
  });

  const actions = useQuery({
    queryKey: ["resident", residentId, "disciplinary-actions"],
    queryFn: async () =>
      unwrap(await supabase.from("disciplinary_actions").select("*").eq("resident_id", residentId).order("issued_at", { ascending: false })),
  });

  const acks = useQuery({
    queryKey: ["resident", residentId, "rule-acks"],
    queryFn: async () =>
      unwrap(await supabase.from("rule_acknowledgements").select("id, acknowledged_at, rule:hostel_rules(title, category)").eq("resident_id", residentId).order("acknowledged_at", { ascending: false })),
  });

  if (violations.isLoading || actions.isLoading) return <LoadingRows rows={3} />;
  if (violations.error) return <QueryError error={violations.error} />;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldAlert className="size-4" />Rule violations</CardTitle></CardHeader>
        <CardContent>
          {(violations.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No rule violations recorded.</p> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Violation</TableHead><TableHead>Severity</TableHead><TableHead>Status</TableHead><TableHead>Date</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {violations.data!.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>
                      <p className="font-mono text-xs">{v.violation_number}</p>
                      <p className="text-sm font-medium">{v.title}</p>
                    </TableCell>
                    <TableCell><StatusBadge status={v.severity} /></TableCell>
                    <TableCell><StatusBadge status={v.status} /></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmtDateTime(v.occurred_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Gavel className="size-4" />Disciplinary actions</CardTitle></CardHeader>
        <CardContent>
          {(actions.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No disciplinary actions issued.</p> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Action</TableHead><TableHead>Fine</TableHead><TableHead>Status</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {actions.data!.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <p className="font-mono text-xs">{a.action_number} · {actionTypeLabel(a.action_type)}</p>
                      <p className="text-xs text-muted-foreground">{a.summary}</p>
                    </TableCell>
                    <TableCell className="text-sm">
                      {Number(a.fine_amount) > 0 ? `${money(Number(a.fine_amount))} (${a.fine_status})` : "—"}
                    </TableCell>
                    <TableCell><StatusBadge status={a.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader><CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-4" />Rule acknowledgements</CardTitle></CardHeader>
        <CardContent>
          {(acks.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No rules acknowledged yet.</p> : (
            <ul className="divide-y text-sm">
              {acks.data!.map((ack) => {
                const rule = ack.rule as unknown as { title: string; category: string } | null;
                return (
                  <li key={ack.id} className="flex items-center justify-between py-2">
                    <span className="font-medium">{rule?.title ?? "Hostel rule"}</span>
                    <span className="text-xs text-muted-foreground">{fmtDateTime(ack.acknowledged_at)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
