import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Clock, CreditCard, Receipt, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { initiateRazorpayCheckout } from "@/lib/razorpay";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDate } from "@/lib/format";
import { methodLabel, type GuardianFinance, type ResidentFinance } from "@/lib/finance-types";
import { useMoney } from "@/hooks/use-finance-data";

/** Rent status and history for a signed-in resident. Data comes from get_resident_finance. */
export function ResidentRentCard({ orgId }: { orgId: string }) {
  const money = useMoney();
  const { context } = useWorkspace();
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
        <CardDescription>Pay at the hostel office or initiate online checkout for unpaid invoices.</CardDescription>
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
                <TableHeader><TableRow><TableHead>Invoice</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {f.invoices.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="font-mono text-xs">{i.invoice_number}</TableCell>
                      <TableCell className="text-sm">{fmtDate(i.due_date)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(i.total)}</TableCell>
                      <TableCell><StatusBadge status={i.status} /></TableCell>
                      <TableCell className="text-right">
                        {["issued", "partially_paid", "overdue"].includes(i.status) && Number(i.balance) > 0 && (
                          <Button size="sm" variant="outline" onClick={() =>
                            initiateRazorpayCheckout({
                              organization_id: orgId,
                              purpose: "invoice",
                              invoice_id: i.id,
                              prefill: { name: context?.profile?.full_name, email: context?.profile?.email },
                              description: `HostelHub Invoice ${i.invoice_number}`,
                            })
                              .then((r) => toast.success(r.message))
                              .catch((e) => toast.error(errorMessage(e)))
                          }>
                            <CreditCard className="size-3.5" />Pay
                          </Button>
                        )}
                      </TableCell>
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
  const overdue = Number(f.overdue) > 0;
  const lateFees = Number(f.late_fees_due ?? 0);
  return (
    <div className={`mt-2 rounded-lg border px-3 py-2 text-sm ${overdue ? "border-red-200 bg-red-50/80" : "bg-muted/30"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium">
          <Wallet className="size-4 text-muted-foreground" />
          {Number(f.outstanding) > 0
            ? <>Due {money(f.outstanding)}{f.next_due_date && <span className="font-normal text-muted-foreground"> · by {fmtDate(f.next_due_date)}</span>}</>
            : "Rent: nothing due"}
        </p>
        {f.is_defaulter && <Badge variant="destructive">Defaulter alert</Badge>}
      </div>
      {(overdue || lateFees > 0) && (
        <p className="mt-1 text-xs font-medium text-red-700">
          {overdue && `${money(f.overdue)} overdue${f.days_overdue ? ` (${f.days_overdue}d)` : ""}`}
          {overdue && lateFees > 0 && " · "}
          {lateFees > 0 && `Late fees: ${money(lateFees)}`}
        </p>
      )}
      {f.last_payment && (
        <p className="mt-0.5 text-xs text-muted-foreground">
          Last paid {money(f.last_payment.amount)} on {fmtDate(f.last_payment.paid_on)}
        </p>
      )}
    </div>
  );
}

/** Dedicated Guardian Portal section showing Defaulter Alerts, Late Fees & Itemized Due Invoices. */
export function GuardianFinanceAlertsSection({ orgId }: { orgId: string }) {
  const money = useMoney();
  const q = useGuardianFinance();

  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const items = (q.data ?? []).filter((x) => !x.organization_id || x.organization_id === orgId);
  if (items.length === 0) return null;

  const defaulters = items.filter((f) => f.is_defaulter || Number(f.overdue) > 0);
  const totalDue = items.reduce((s, f) => s + Number(f.outstanding ?? 0), 0);
  const totalOverdue = items.reduce((s, f) => s + Number(f.overdue ?? 0), 0);
  const totalLateFees = items.reduce((s, f) => s + Number(f.late_fees_due ?? 0), 0);
  const invoices = items.flatMap((f) =>
    (f.due_invoices ?? []).map((inv) => ({ ...inv, resident_name: f.full_name, hostel_name: f.hostel_name })),
  );

  return (
    <div className="space-y-4">
      {defaulters.map((f) => (
        <div key={f.resident_id} className="flex flex-col gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">
                Defaulter alert · {f.full_name}
                {f.escalation && f.escalation !== "none" && (
                  <Badge variant="outline" className="ml-2 border-red-300 bg-white text-red-700 capitalize">
                    Escalated: {f.escalation}
                  </Badge>
                )}
              </p>
              <p className="mt-0.5 text-red-800">
                {f.overdue_invoices_count ?? 1} overdue invoice(s) totaling <strong>{money(f.overdue)}</strong>
                {Number(f.late_fees_due ?? 0) > 0 && <> (includes <strong>{money(f.late_fees_due ?? 0)}</strong> late fees)</>}
                {Number(f.days_overdue ?? 0) > 0 && <> · {f.days_overdue} day(s) past due</>}
              </p>
              {f.last_reminder_at && (
                <p className="mt-0.5 text-xs text-red-700">
                  Last reminder sent {fmtDate(f.last_reminder_at)} ({f.reminder_count ?? 1} reminder(s))
                </p>
              )}
            </div>
          </div>
          {f.next_due_date && (
            <div className="shrink-0 text-xs font-medium text-red-800">
              Oldest due: {fmtDate(f.next_due_date)}
            </div>
          )}
        </div>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Receipt className="size-4" />Dues, late fees &amp; fee statements</CardTitle>
          <CardDescription>Pending rent invoices, applied late fees, and overdue alerts for linked residents</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3.5">
              <p className="text-xs text-muted-foreground">Total due</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums">{money(totalDue)}</p>
            </div>
            <div className={`rounded-lg border p-3.5 ${totalOverdue > 0 ? "border-red-200 bg-red-50/70" : ""}`}>
              <p className="text-xs text-muted-foreground">Overdue balance</p>
              <p className={`mt-0.5 text-xl font-semibold tabular-nums ${totalOverdue > 0 ? "text-red-700" : ""}`}>{money(totalOverdue)}</p>
            </div>
            <div className={`rounded-lg border p-3.5 ${totalLateFees > 0 ? "border-amber-200 bg-amber-50/70" : ""}`}>
              <p className="text-xs text-muted-foreground">Late fees charged</p>
              <p className={`mt-0.5 text-xl font-semibold tabular-nums ${totalLateFees > 0 ? "text-amber-700" : ""}`}>{money(totalLateFees)}</p>
            </div>
          </div>

          {invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending or late-fee invoices across your linked residents.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice</TableHead>
                    <TableHead>Resident</TableHead>
                    <TableHead>Due date</TableHead>
                    <TableHead className="text-right">Charges</TableHead>
                    <TableHead className="text-right">Late fee</TableHead>
                    <TableHead className="text-right">Balance due</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <p className="font-mono text-xs font-medium">{inv.invoice_number}</p>
                        {inv.items.length > 0 && (
                          <p className="max-w-[220px] truncate text-xs text-muted-foreground">
                            {inv.items.map((it) => it.description).join(", ")}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{inv.resident_name}</TableCell>
                      <TableCell className="text-sm">
                        <span>{fmtDate(inv.due_date)}</span>
                        {inv.days_overdue > 0 && (
                          <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-red-600">
                            <Clock className="size-3" />{inv.days_overdue}d overdue
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm">{money(inv.subtotal + inv.tax_total - inv.discount_total)}</TableCell>
                      <TableCell className={`text-right tabular-nums text-sm ${Number(inv.late_fee_total) > 0 ? "font-medium text-amber-700" : "text-muted-foreground"}`}>
                        {Number(inv.late_fee_total) > 0 ? money(inv.late_fee_total) : "—"}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{money(inv.balance)}</TableCell>
                      <TableCell><StatusBadge status={inv.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
