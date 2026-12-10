import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Ban, BellRing, CreditCard, Printer, Send, TimerReset, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { ESCALATION_LABEL, REMINDER_CHANNELS, methodLabel } from "@/lib/finance-types";
import { useMoney, useResidentDirectory } from "@/hooks/use-finance-data";
import { useBranchCan } from "@/hooks/use-hostel-data";
import { useProfileNames } from "@/hooks/use-profiles";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { initiateRazorpayCheckout } from "@/lib/razorpay";
import { LateFeeDialog, ReasonDialog, RecordPaymentDialog, ReminderDialog, useRefreshOrg } from "./FinanceDialogs";

export function useInvoice(id: string | undefined) {
  const org = useOrg();
  return useQuery({
    queryKey: ["org", org.id, "finance", "invoice", id],
    enabled: !!id,
    queryFn: async () => unwrap(await supabase.from("invoices")
      .select(`*, hostel:hostels(name, address_line, city, state, pin_code, contact_phone),
               invoice_items(*), late_fees(*), invoice_reminders(*),
               payment_allocations(id, amount, created_at, payment:payments(id, receipt_number, method, reference, paid_on, status))`)
      .eq("id", id!).maybeSingle()),
  });
}

export default function InvoiceDetail() {
  const { id } = useParams();
  const refresh = useRefreshOrg();
  const org = useOrg();
  const { context } = useWorkspace();
  const money = useMoney();
  const q = useInvoice(id);
  const inv = q.data;
  const resident = useResidentDirectory([inv?.resident_id]).get(inv?.resident_id);
  const branchCan = useBranchCan(inv?.hostel_id);
  const [pay, setPay] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [remind, setRemind] = useState(false);
  const [late, setLate] = useState(false);
  const [waive, setWaive] = useState<string | null>(null);
  const names = useProfileNames([...(inv?.invoice_reminders ?? []).map((r) => r.sent_by), inv?.cancelled_by ?? null]);

  if (q.error) return <QueryError error={q.error} />;
  if (q.isLoading) return <LoadingRows />;
  if (!inv) return <p className="text-sm text-muted-foreground">Invoice not found, or you don't have access to it.</p>;

  const open = ["issued", "partially_paid", "overdue"].includes(inv.status);
  const items = [...inv.invoice_items].sort((a, b) => a.sort_order - b.sort_order);
  const allocations = inv.payment_allocations.filter((a) => a.payment);
  const reminders = [...inv.invoice_reminders].sort((a, b) => b.sent_at.localeCompare(a.sent_at));

  async function issue() {
    const { data, error } = await supabase.rpc("issue_invoice", { p_invoice_id: inv!.id });
    if (error) return toast.error(errorMessage(error));
    toast.success(`Issued as ${data}`);
    refresh();
  }

  return (
    <>
      <PageHeader title={inv.invoice_number}
        description={<span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={inv.status} />
          <Link to={`/residents/${inv.resident_id}`} className="hover:underline">{resident?.full_name ?? "Resident"}</Link>
          <span>· {inv.hostel?.name}</span>
          {inv.escalation !== "none" && <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">Escalated: {ESCALATION_LABEL[inv.escalation]}</Badge>}
        </span>}
        actions={<>
          <Button variant="outline" asChild><Link to="/invoices"><ArrowLeft className="size-4" />Invoices</Link></Button>
          {inv.status !== "draft" && <Button variant="outline" asChild><Link to={`/invoices/${inv.id}/print`} target="_blank"><Printer className="size-4" />Print</Link></Button>}
          {inv.status === "draft" && branchCan("invoices.manage") && (
            <ConfirmDialog title="Issue this invoice?" description="It gets its invoice number, the resident can see it, and any credit they have is applied. Issued invoices can't be edited."
              confirmLabel="Issue" onConfirm={issue} trigger={<Button><Send className="size-4" />Issue</Button>} />
          )}
          {open && branchCan("payments.record") && (
            <>
              <Button variant="outline" onClick={() =>
                initiateRazorpayCheckout({
                  organization_id: org.id,
                  purpose: "invoice",
                  invoice_id: inv.id,
                  prefill: { name: resident?.full_name ?? context?.profile?.full_name, email: resident?.email ?? context?.profile?.email },
                  description: `HostelHub Invoice ${inv.invoice_number}`,
                })
                  .then((r) => toast.success(r.message))
                  .catch((e) => toast.error(errorMessage(e)))
              }>
                Pay online (Razorpay)
              </Button>
              <Button onClick={() => setPay(true)}><CreditCard className="size-4" />Record payment</Button>
            </>
          )}
        </>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Charges</CardTitle>
            <CardDescription>
              {inv.period_start ? `Billing period ${fmtDate(inv.period_start)} – ${fmtDate(inv.period_end)} · ` : ""}
              {inv.issue_date ? `Issued ${fmtDate(inv.issue_date)} · ` : "Not issued yet · "}Due {fmtDate(inv.due_date)}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-6">Description</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Discount</TableHead><TableHead className="text-right">Tax</TableHead><TableHead className="pr-6 text-right">Amount</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {items.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell className="pl-6">{it.description}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number(it.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(it.unit_price)}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number(it.discount) ? money(it.discount) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number(it.tax_amount) ? <>{money(it.tax_amount)}<div className="text-xs text-muted-foreground">{it.tax_name}</div></> : "—"}</TableCell>
                    <TableCell className="pr-6 text-right tabular-nums">{money(it.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter className="bg-transparent">
                <TotalRow label="Subtotal" value={money(inv.subtotal)} />
                {Number(inv.discount_total) > 0 && <TotalRow label="Discounts" value={`−${money(inv.discount_total)}`} />}
                {Number(inv.tax_total) > 0 && <TotalRow label="Tax" value={money(inv.tax_total)} />}
                {Number(inv.late_fee_total) > 0 && <TotalRow label="Includes late fees" value={money(inv.late_fee_total)} muted />}
                <TotalRow label="Total" value={money(inv.total)} strong />
                <TotalRow label="Paid" value={money(inv.amount_paid)} />
                <TotalRow label="Balance" value={money(inv.balance)} strong />
              </TableFooter>
            </Table>
            {inv.notes && <p className="border-t px-6 py-3 text-sm text-muted-foreground">{inv.notes}</p>}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Actions</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-2">
              {open && branchCan("payments.record") && <Button variant="outline" className="justify-start" onClick={() => setRemind(true)}><BellRing className="size-4" />Log a reminder</Button>}
              {open && branchCan("invoices.manage") && <Button variant="outline" className="justify-start" onClick={() => setLate(true)}><TimerReset className="size-4" />Add late fee</Button>}
              {["draft", "issued", "overdue"].includes(inv.status) && Number(inv.amount_paid) === 0 && branchCan("invoices.manage") && (
                <Button variant="outline" className="justify-start text-destructive" onClick={() => setCancel(true)}><Ban className="size-4" />Cancel invoice</Button>
              )}
              {inv.status === "cancelled" && (
                <p className="text-sm text-muted-foreground">Cancelled {fmtDateTime(inv.cancelled_at)}{inv.cancelled_by ? ` by ${names.data?.get(inv.cancelled_by) ?? "staff"}` : ""}: {inv.cancelled_reason}</p>
              )}
              {inv.status === "paid" && <p className="text-sm text-muted-foreground">Paid in full.</p>}
              {open && Number(inv.amount_paid) > 0 && <p className="text-xs text-muted-foreground">Invoices with payments can't be cancelled. Void the payments first if they were recorded by mistake.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
            <CardContent>
              {allocations.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
                <ul className="divide-y text-sm">
                  {allocations.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <Link to={`/payments/${a.payment!.id}/receipt`} target="_blank" className="font-mono text-xs hover:underline">{a.payment!.receipt_number}</Link>
                        <p className="text-xs text-muted-foreground">{fmtDate(a.payment!.paid_on)} · {methodLabel(a.payment!.method)}</p>
                      </div>
                      <div className="text-right">
                        <p className={a.payment!.status === "voided" ? "tabular-nums line-through text-muted-foreground" : "tabular-nums"}>{money(a.amount)}</p>
                        {a.payment!.status === "voided" && <p className="text-xs text-destructive">Voided</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {inv.late_fees.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Late fees</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {inv.late_fees.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <p className={f.waived_at ? "line-through text-muted-foreground" : ""}>{money(f.amount)} · {f.is_automatic ? "automatic" : "manual"}</p>
                        <p className="text-xs text-muted-foreground">{f.waived_at ? `Waived: ${f.waived_reason}` : `Added ${fmtDate(f.applied_on)}`}</p>
                      </div>
                      {!f.waived_at && open && branchCan("invoices.manage") && <Button variant="ghost" size="sm" onClick={() => setWaive(f.id)}><Undo2 className="size-4" />Waive</Button>}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {inv.status !== "draft" && (
            <Card>
              <CardHeader><CardTitle>Reminders</CardTitle><CardDescription>{inv.reminder_count ? `${inv.reminder_count} logged` : "None logged"}</CardDescription></CardHeader>
              {reminders.length > 0 && (
                <CardContent>
                  <ul className="divide-y text-sm">
                    {reminders.map((r) => (
                      <li key={r.id} className="py-2">
                        <p>{REMINDER_CHANNELS.find((c) => c.value === r.channel)?.label ?? r.channel}{r.note ? `: ${r.note}` : ""}</p>
                        <p className="text-xs text-muted-foreground">{fmtDateTime(r.sent_at)}{r.sent_by ? ` · ${names.data?.get(r.sent_by) ?? "Staff"}` : ""}</p>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              )}
            </Card>
          )}
        </div>
      </div>

      <RecordPaymentDialog open={pay} onOpenChange={setPay} residentId={inv.resident_id} invoiceId={inv.id} />
      <ReminderDialog open={remind} onOpenChange={setRemind} invoice={inv} />
      <LateFeeDialog open={late} onOpenChange={setLate} invoiceId={inv.id} />
      <ReasonDialog open={cancel} onOpenChange={setCancel} title={`Cancel ${inv.invoice_number}?`} destructive confirmLabel="Cancel invoice"
        description="The invoice stays on record, marked cancelled. It no longer counts as due."
        onSubmit={async (reason) => { unwrap(await supabase.rpc("cancel_invoice", { p_invoice_id: inv.id, p_reason: reason })); toast.success("Invoice cancelled"); refresh(); }} />
      <ReasonDialog open={!!waive} onOpenChange={(o) => !o && setWaive(null)} title="Waive late fee?" confirmLabel="Waive"
        description="The fee is removed from the invoice total and kept on record as waived. It won't be added again automatically."
        onSubmit={async (reason) => { unwrap(await supabase.rpc("waive_late_fee", { p_late_fee_id: waive!, p_reason: reason })); toast.success("Late fee waived"); refresh(); }} />
    </>
  );
}

function TotalRow({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={5} className={`py-1.5 pl-6 text-right ${muted ? "text-xs text-muted-foreground" : ""} ${strong ? "font-semibold" : "font-normal"}`}>{label}</TableCell>
      <TableCell className={`py-1.5 pr-6 text-right tabular-nums ${muted ? "text-xs text-muted-foreground" : ""} ${strong ? "font-semibold" : "font-normal"}`}>{value}</TableCell>
    </TableRow>
  );
}
