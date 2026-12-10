import { useQuery } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { methodLabel, type GuardianFinance, type ResidentFinance } from "@/lib/finance-types";
import { useMoney } from "@/hooks/use-finance-data";

/** Rent status and history for a signed-in resident. Data comes from get_resident_finance. */
export function ResidentRentCard({ orgId }: { orgId: string }) {
  const money = useMoney();
  const q = useQuery({
    queryKey: ["portal", "resident-finance"],
    queryFn: async () => unwrap(await supabase.rpc("get_resident_finance")) as unknown as ResidentFinance[],
  });
  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const f = q.data?.find((x) => x.organization_id === orgId);
  if (!f) return null;

  return (
    <Card className="lg:col-span-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Wallet className="size-4" />Rent & payments</CardTitle>
        <CardDescription>Pay at the hostel office. Online payment isn't available yet.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className={`rounded-lg border p-4 ${Number(f.overdue) > 0 ? "border-red-200 bg-red-50" : ""}`}>
            <p className="text-sm text-muted-foreground">Amount due</p>
            <p className="text-2xl font-semibold tabular-nums">{money(f.outstanding)}</p>
            {Number(f.overdue) > 0 && <p className="text-sm font-medium text-red-700">{money(f.overdue)} overdue</p>}
          </div>
          <div className="rounded-lg border p-4">
            <p className="text-sm text-muted-foreground">Next due</p>
            {f.next_due ? <><p className="text-lg font-semibold">{fmtDate(f.next_due.due_date)}</p><p className="text-sm text-muted-foreground">{f.next_due.invoice_number} · {money(f.next_due.balance)}</p></>
              : <p className="text-lg font-semibold">Nothing due</p>}
          </div>
          <div className="rounded-lg border p-4">
            <p className="text-sm text-muted-foreground">Security deposit</p>
            {f.deposit ? <><p className="text-lg font-semibold tabular-nums">{money(f.deposit.collected)}</p><p className="text-sm text-muted-foreground">of {money(f.deposit.required)} · <span className="capitalize">{f.deposit.status}</span></p></>
              : <p className="text-lg font-semibold">—</p>}
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-medium">Invoices</p>
            {f.invoices.length === 0 ? <p className="text-sm text-muted-foreground">No invoices yet.</p> : (
              <Table>
                <TableHeader><TableRow><TableHead>Invoice</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>
                  {f.invoices.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="font-mono text-xs">{i.invoice_number}</TableCell>
                      <TableCell className="text-sm">{fmtDate(i.due_date)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(i.total)}</TableCell>
                      <TableCell><StatusBadge status={i.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Payments</p>
            {f.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
              <Table>
                <TableHeader><TableRow><TableHead>Receipt</TableHead><TableHead>Date</TableHead><TableHead>Method</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                <TableBody>
                  {f.payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">{p.receipt_number}{p.status === "voided" && <span className="ml-1 text-destructive">void</span>}</TableCell>
                      <TableCell className="text-sm">{fmtDate(p.paid_on)}</TableCell>
                      <TableCell className="text-sm">{methodLabel(p.method)}{p.purpose === "deposit" ? " · deposit" : ""}</TableCell>
                      <TableCell className={`text-right tabular-nums ${p.status === "voided" ? "line-through text-muted-foreground" : ""}`}>{money(p.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** Rent status for a guardian's residents (verified guardians only; the function returns nothing otherwise). */
export function useGuardianFinance() {
  return useQuery({
    queryKey: ["portal", "guardian-finance"],
    queryFn: async () => unwrap(await supabase.rpc("get_guardian_finance")) as unknown as GuardianFinance[],
  });
}

export function GuardianRentLine({ f }: { f: GuardianFinance | undefined }) {
  const money = useMoney();
  if (!f) return null;
  return (
    <div className={`mt-2 rounded-md border px-3 py-2 text-sm ${Number(f.overdue) > 0 ? "border-red-200 bg-red-50" : ""}`}>
      <p className="flex items-center gap-1.5 font-medium"><Wallet className="size-4 text-muted-foreground" />
        {Number(f.outstanding) > 0 ? <>Rent due {money(f.outstanding)}{f.next_due_date && <span className="font-normal text-muted-foreground"> · by {fmtDate(f.next_due_date)}</span>}</> : "Rent: nothing due"}
      </p>
      {Number(f.overdue) > 0 && <p className="text-red-700">{money(f.overdue)} overdue</p>}
      {f.last_payment && <p className="text-xs text-muted-foreground">Last paid {money(f.last_payment.amount)} on {fmtDate(f.last_payment.paid_on)}</p>}
    </div>
  );
}
