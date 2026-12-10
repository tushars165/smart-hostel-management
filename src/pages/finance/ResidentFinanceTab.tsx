import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, FilePlus2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { methodLabel } from "@/lib/finance-types";
import { useMoney } from "@/hooks/use-finance-data";
import { useBranchCan } from "@/hooks/use-hostel-data";
import { useOrg } from "@/providers/WorkspaceProvider";
import { CreateInvoiceDialog, RecordPaymentDialog } from "./FinanceDialogs";

/** Finance tab on the resident profile (staff with finance.view). */
export function ResidentFinanceTab({ residentId, hostelId, residentLeft }: { residentId: string; hostelId: string; residentLeft: boolean }) {
  const org = useOrg();
  const money = useMoney();
  const branchCan = useBranchCan(hostelId);
  const [invoice, setInvoice] = useState(false);
  const [payment, setPayment] = useState(false);

  const q = useQuery({
    queryKey: ["org", org.id, "finance", "resident", residentId],
    queryFn: async () => {
      const [invoices, payments, deposits] = await Promise.all([
        supabase.from("invoices").select("id, invoice_number, status, kind, issue_date, due_date, total, balance").eq("resident_id", residentId).order("due_date", { ascending: false }),
        supabase.from("payments").select("id, receipt_number, purpose, amount, unallocated, method, paid_on, status").eq("resident_id", residentId).order("paid_on", { ascending: false }),
        supabase.from("security_deposits").select("*").eq("resident_id", residentId).order("created_at", { ascending: false }),
      ]);
      return { invoices: unwrap(invoices), payments: unwrap(payments), deposits: unwrap(deposits) };
    },
  });
  if (q.error) return <QueryError error={q.error} />;
  if (q.isLoading || !q.data) return <LoadingRows />;
  const { invoices, payments, deposits } = q.data;
  const open = invoices.filter((i) => ["issued", "partially_paid", "overdue"].includes(i.status));
  const due = open.reduce((t, i) => t + Number(i.balance), 0);
  const overdue = open.filter((i) => i.status === "overdue").reduce((t, i) => t + Number(i.balance), 0);
  const credit = payments.filter((p) => p.status === "completed" && p.purpose === "invoice").reduce((t, p) => t + Number(p.unallocated), 0);
  const dep = deposits[0];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Outstanding" value={money(due)} tone={due > 0 ? "text-orange-700" : undefined} hint={overdue > 0 ? `${money(overdue)} overdue` : `${open.length} open invoice(s)`} />
        <Summary label="Credit on account" value={money(credit)} hint="Used on the next invoice" />
        <Summary label="Paid in total" value={money(payments.filter((p) => p.status === "completed" && p.purpose === "invoice").reduce((t, p) => t + Number(p.amount), 0))} />
        <Summary label="Security deposit" value={dep ? money(dep.amount_collected) : "—"}
          hint={dep ? `${dep.status === "settled" ? "Settled" : `of ${money(dep.amount_required)} required`}` : "None"} />
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between">
          <div><CardTitle>Invoices</CardTitle><CardDescription>Newest first</CardDescription></div>
          <div className="flex gap-2">
            {branchCan("invoices.manage") && !residentLeft && <Button size="sm" variant="outline" onClick={() => setInvoice(true)}><FilePlus2 className="size-4" />New invoice</Button>}
            {branchCan("payments.record") && <Button size="sm" onClick={() => setPayment(true)}><CreditCard className="size-4" />Record payment</Button>}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {invoices.length === 0 ? <p className="px-6 pb-4 text-sm text-muted-foreground">No invoices yet.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead className="pl-6">Invoice</TableHead><TableHead>Issued</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Balance</TableHead><TableHead className="pr-6">Status</TableHead></TableRow></TableHeader>
              <TableBody>
                {invoices.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="pl-6"><Link to={`/invoices/${i.id}`} className="font-mono text-sm hover:underline">{i.invoice_number}</Link></TableCell>
                    <TableCell className="text-sm">{fmtDate(i.issue_date)}</TableCell>
                    <TableCell className="text-sm">{fmtDate(i.due_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(i.total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number(i.balance) > 0 && i.status !== "cancelled" ? money(i.balance) : "—"}</TableCell>
                    <TableCell className="pr-6"><StatusBadge status={i.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Payment history</CardTitle></CardHeader>
        <CardContent className="p-0">
          {payments.length === 0 ? <p className="px-6 pb-4 text-sm text-muted-foreground">No payments yet.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead className="pl-6">Receipt</TableHead><TableHead>Date</TableHead><TableHead>For</TableHead><TableHead>Method</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="pr-6">Status</TableHead></TableRow></TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="pl-6"><Link to={`/payments/${p.id}/receipt`} target="_blank" className="inline-flex items-center gap-1 font-mono text-sm hover:underline"><Printer className="size-3" />{p.receipt_number}</Link></TableCell>
                    <TableCell className="text-sm">{fmtDate(p.paid_on)}</TableCell>
                    <TableCell className="text-sm">{p.purpose === "deposit" ? "Deposit" : "Rent & charges"}</TableCell>
                    <TableCell className="text-sm">{methodLabel(p.method)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${p.status === "voided" ? "text-muted-foreground line-through" : ""}`}>{money(p.amount)}</TableCell>
                    <TableCell className="pr-6"><StatusBadge status={p.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <CreateInvoiceDialog open={invoice} onOpenChange={setInvoice} residentId={residentId} />
      <RecordPaymentDialog open={payment} onOpenChange={setPayment} residentId={residentId} />
    </div>
  );
}

function Summary({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={`mt-1 text-xl font-semibold tabular-nums ${tone ?? ""}`}>{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
