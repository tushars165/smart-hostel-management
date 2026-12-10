import { cloneElement, useEffect, useId, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import {
  PAYMENT_METHODS, REMINDER_CHANNELS, needsReference, round2, toItemsJson, type DraftLine,
} from "@/lib/finance-types";
import { useBillableResidents, useFeeCategories, useMoney, useTaxRates } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactElement<{ id?: string }>; hint?: ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className ?? "space-y-1.5"}>
      <Label htmlFor={id}>{label}</Label>
      {cloneElement(children, { id })}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Refreshes every query of the organization (finance touches many screens). */
export function useRefreshOrg() {
  const org = useOrg();
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["org", org.id] });
}

type OpenProps = { open: boolean; onOpenChange: (o: boolean) => void };

function MethodSelect({ value, onChange, label = "Method" }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full" aria-label={label}><SelectValue placeholder="Select" /></SelectTrigger>
      <SelectContent>{PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function ResidentSelect({ value, onChange, disabled }: { value: string; onChange: (id: string) => void; disabled?: boolean }) {
  const { hostel, hostels } = useBranch();
  const residents = useBillableResidents(hostel?.id ?? null);
  const name = new Map(hostels.map((h) => [h.id, h.name]));
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="w-full" aria-label="Resident"><SelectValue placeholder={residents.isLoading ? "Loading…" : "Choose a resident"} /></SelectTrigger>
      <SelectContent>
        {residents.list.map((r) => (
          <SelectItem key={r.id} value={r.id}>
            {r.full_name} <span className="text-muted-foreground">· {r.resident_code}{!hostel && hostels.length > 1 ? ` · ${name.get(r.hostel_id)}` : ""}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------------------------------------------------------------------
// Reason prompt (cancel, void, waive)
// ---------------------------------------------------------------------
export function ReasonDialog({ open, onOpenChange, title, description, confirmLabel, destructive, onSubmit }: OpenProps & {
  title: string; description: ReactNode; confirmLabel: string; destructive?: boolean; onSubmit: (reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(""); }, [open]);
  async function submit() {
    setBusy(true);
    try { await onSubmit(reason.trim()); onOpenChange(false); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <Field label="Reason"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Back</Button>
          <Button variant={destructive ? "destructive" : "default"} disabled={!reason.trim() || busy} onClick={submit}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Create invoice
// ---------------------------------------------------------------------
const blankLine = (): DraftLine => ({ fee_category_id: "", description: "", quantity: "1", unit_price: "", discount: "", tax_rate_id: "" });

export function CreateInvoiceDialog({ open, onOpenChange, residentId, onCreated }: OpenProps & { residentId?: string; onCreated?: (id: string) => void }) {
  const refresh = useRefreshOrg();
  const money = useMoney();
  const cats = useFeeCategories();
  const taxes = useTaxRates();
  const [resident, setResident] = useState("");
  const [due, setDue] = useState(plusDays(5));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([blankLine()]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setResident(residentId ?? ""); setDue(plusDays(5)); setNotes(""); setLines([blankLine()]);
  }, [open, residentId]);

  const usable = (cats.data ?? []).filter((c) => c.is_active && c.kind !== "late_fee");
  const catById = new Map((cats.data ?? []).map((c) => [c.id, c]));
  const taxById = new Map((taxes.data ?? []).map((t) => [t.id, t]));
  const activeTaxes = (taxes.data ?? []).filter((t) => t.is_active);

  // Preview only; the database computes the real totals.
  const preview = useMemo(() => {
    let total = 0;
    for (const l of lines) {
      const cat = catById.get(l.fee_category_id);
      const gross = round2(Number(l.quantity || 1) * Number(l.unit_price || 0));
      if (cat?.kind === "discount") { total -= gross; continue; }
      const disc = Number(l.discount || 0);
      const taxId = l.tax_rate_id === "none" ? null : l.tax_rate_id || cat?.tax_rate_id;
      const rate = taxId ? Number(taxById.get(taxId)?.rate_percent ?? 0) : 0;
      total += gross - disc + round2(((gross - disc) * rate) / 100);
    }
    return round2(total);
  }, [lines, catById, taxById]);

  const set = (i: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pickCategory = (i: number, id: string) => {
    const c = catById.get(id);
    set(i, { fee_category_id: id, unit_price: lines[i].unit_price || (c?.default_amount != null ? String(c.default_amount) : "") });
  };
  const valid = !!resident && !!due && lines.length > 0
    && lines.every((l) => l.fee_category_id && l.unit_price !== "" && Number(l.unit_price) >= 0 && Number(l.quantity || 1) > 0);

  async function save(issue: boolean) {
    setBusy(true);
    const { data, error } = await supabase.rpc("create_invoice", {
      p_resident_id: resident, p_due_date: due, p_issue: issue, p_notes: notes.trim() || undefined, p_items: toItemsJson(lines),
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(issue ? "Invoice issued" : "Draft saved");
    refresh();
    onOpenChange(false);
    onCreated?.(data as string);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>New invoice</DialogTitle>
          <DialogDescription>One-time charges such as electricity, laundry or repairs. Monthly rent invoices are generated from Rent Management.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Resident"><div><ResidentSelect value={resident} onChange={setResident} disabled={!!residentId} /></div></Field>
          <Field label="Due date"><Input type="date" value={due} min={today()} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <div className="space-y-2">
          <div className="hidden grid-cols-[1.3fr_1.6fr_0.6fr_0.9fr_0.8fr_1fr_auto] gap-2 text-xs font-medium text-muted-foreground sm:grid">
            <span>Charge</span><span>Description</span><span>Qty</span><span>Amount</span><span>Discount</span><span>Tax</span><span />
          </div>
          {lines.map((l, i) => {
            const cat = catById.get(l.fee_category_id);
            const isDiscount = cat?.kind === "discount";
            return (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1.3fr_1.6fr_0.6fr_0.9fr_0.8fr_1fr_auto]">
                <Select value={l.fee_category_id} onValueChange={(v) => pickCategory(i, v)}>
                  <SelectTrigger className="w-full" aria-label="Charge"><SelectValue placeholder="Charge" /></SelectTrigger>
                  <SelectContent>{usable.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
                <Input aria-label="Description" placeholder={cat?.name ?? "Description"} value={l.description} maxLength={200} onChange={(e) => set(i, { description: e.target.value })} />
                <Input aria-label="Quantity" type="number" min="0.01" step="0.01" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
                <Input aria-label="Amount" type="number" min="0" step="0.01" placeholder="0.00" value={l.unit_price} onChange={(e) => set(i, { unit_price: e.target.value })} />
                <Input aria-label="Discount" type="number" min="0" step="0.01" placeholder="0" disabled={isDiscount} value={isDiscount ? "" : l.discount} onChange={(e) => set(i, { discount: e.target.value })} />
                <Select value={l.tax_rate_id || "default"} onValueChange={(v) => set(i, { tax_rate_id: v === "default" ? "" : v })} disabled={isDiscount}>
                  <SelectTrigger className="w-full" aria-label="Tax"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">{cat?.tax_rate_id ? `Default (${taxById.get(cat.tax_rate_id)?.name ?? "tax"})` : "Default (no tax)"}</SelectItem>
                    <SelectItem value="none">No tax</SelectItem>
                    {activeTaxes.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button variant="ghost" size="icon" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
          <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])}><Plus className="size-4" />Add line</Button>
          {activeTaxes.length === 0 && <p className="text-xs text-muted-foreground">No tax rates are set up. Add them under Rent Management → Settings if you charge tax.</p>}
        </div>
        <Field label="Notes (shown on the invoice)"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={2} /></Field>
        <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3 text-sm">
          <span className="text-muted-foreground">Estimated total</span>
          <span className="text-lg font-semibold tabular-nums">{money(preview)}</span>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={!valid || busy} onClick={() => save(false)}>Save draft</Button>
          <Button disabled={!valid || busy} onClick={() => save(true)}>Issue invoice</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Record payment
// ---------------------------------------------------------------------
export function RecordPaymentDialog({ open, onOpenChange, residentId, invoiceId, onRecorded }: OpenProps & {
  residentId?: string; invoiceId?: string; onRecorded?: (paymentId: string) => void;
}) {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const money = useMoney();
  const [resident, setResident] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [key, setKey] = useState(newKey());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setResident(residentId ?? ""); setAmount(""); setMethod("cash"); setPaidOn(today()); setReference(""); setNotes("");
    setPicked(invoiceId ? [invoiceId] : []); setKey(newKey());
  }, [open, residentId, invoiceId]);

  const open_invoices = useQuery({
    queryKey: ["org", org.id, "finance", "open-invoices", resident],
    enabled: open && !!resident,
    queryFn: async () => unwrap(await supabase.from("invoices").select("id, invoice_number, due_date, balance, status")
      .eq("resident_id", resident).in("status", ["issued", "partially_paid", "overdue"]).order("due_date")),
  });
  const invoices = open_invoices.data ?? [];
  const due = invoices.reduce((s, i) => s + Number(i.balance), 0);
  const pickedDue = invoices.filter((i) => picked.includes(i.id)).reduce((s, i) => s + Number(i.balance), 0);

  useEffect(() => {
    if (open && invoiceId && invoices.length && !amount) {
      const inv = invoices.find((i) => i.id === invoiceId);
      if (inv) setAmount(String(inv.balance));
    }
  }, [open, invoiceId, invoices, amount]);

  const amt = Number(amount);
  const valid = !!resident && amt > 0 && /^\d+(\.\d{1,2})?$/.test(amount) && (!needsReference(method) || !!reference.trim()) && !!paidOn;

  async function submit() {
    setBusy(true);
    const { data, error } = await supabase.rpc("record_payment", {
      p_resident_id: resident, p_amount: amt, p_method: method as never, p_paid_on: paidOn,
      p_reference: reference.trim() || undefined, p_notes: notes.trim() || undefined,
      p_invoice_ids: picked.length ? picked : undefined, p_idempotency_key: key,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    const r = data as { payment_id: string; receipt_number: string; credit: number; duplicate: boolean };
    toast.success(`Receipt ${r.receipt_number} recorded${Number(r.credit) > 0 ? ` · ${money(r.credit)} kept as credit` : ""}`);
    refresh();
    onOpenChange(false);
    onRecorded?.(r.payment_id);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>Money received from a resident. It pays the ticked invoices first, then the oldest dues. Anything left over is kept as credit.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Resident"><div><ResidentSelect value={resident} onChange={(v) => { setResident(v); setPicked([]); }} disabled={!!residentId} /></div></Field>
          {resident && (
            <div className="rounded-lg border">
              <div className="flex items-center justify-between border-b px-3 py-2 text-sm">
                <span className="font-medium">Open invoices</span>
                <span className="text-muted-foreground">Total due {money(due)}</span>
              </div>
              {invoices.length === 0 ? <p className="px-3 py-2 text-sm text-muted-foreground">{open_invoices.isLoading ? "Loading…" : "Nothing due. The payment will be kept as credit."}</p> : (
                <ul className="max-h-40 divide-y overflow-y-auto">
                  {invoices.map((i) => (
                    <li key={i.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                        <Checkbox checked={picked.includes(i.id)} onCheckedChange={(c) => setPicked((p) => (c ? [...p, i.id] : p.filter((x) => x !== i.id)))} />
                        <span className="font-mono text-xs">{i.invoice_number}</span>
                        <span className="text-muted-foreground">due {fmtDate(i.due_date)}</span>
                        {i.status === "overdue" && <span className="text-xs font-medium text-destructive">Overdue</span>}
                        <span className="ml-auto tabular-nums">{money(i.balance)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {picked.length > 0 && (
                <div className="border-t px-3 py-2 text-right">
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setAmount(String(round2(pickedDue)))}>Use {money(pickedDue)}</Button>
                </div>
              )}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount"><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Received on"><Input type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} /></Field>
            <Field label="Method"><div><MethodSelect value={method} onChange={setMethod} /></div></Field>
            <Field label={needsReference(method) ? "Transaction reference" : "Reference (optional)"}
              hint={needsReference(method) ? "UTR, cheque number or payment ID. The same reference can't be recorded twice." : undefined}>
              <Input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes"><Textarea rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></Field>
          {amt > due && due > 0 && <p className="text-sm text-muted-foreground">{money(round2(amt - due))} more than is due; it will be kept as credit for the next invoice.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!valid || busy} onClick={submit}>Record payment</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Refund unused credit
// ---------------------------------------------------------------------
export function RefundCreditDialog({ open, onOpenChange, payment }: OpenProps & { payment: { id: string; receipt_number: string; unallocated: number } | null }) {
  const refresh = useRefreshOrg();
  const money = useMoney();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && payment) { setAmount(String(payment.unallocated)); setMethod("cash"); setReference(""); setReason(""); }
  }, [open, payment]);
  if (!payment) return null;
  const amt = Number(amount);
  async function submit() {
    setBusy(true);
    const { data, error } = await supabase.rpc("refund_payment_credit", {
      p_payment_id: payment!.id, p_amount: amt, p_method: method as never, p_reason: reason.trim(), p_reference: reference.trim() || undefined,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(`Refund ${data} recorded`);
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Refund credit</DialogTitle>
          <DialogDescription>Receipt {payment.receipt_number} has {money(payment.unallocated)} that hasn't been used on any invoice.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount"><Input type="number" min="0.01" max={payment.unallocated} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Paid back by"><div><MethodSelect value={method} onChange={setMethod} label="Paid back by" /></div></Field>
          <Field label="Reference" className="space-y-1.5 sm:col-span-2"><Input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field label="Reason" className="space-y-1.5 sm:col-span-2"><Textarea value={reason} rows={2} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !(amt > 0 && amt <= payment.unallocated) || !reason.trim()} onClick={submit}>Record refund</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Reminders and late fees
// ---------------------------------------------------------------------
export function ReminderDialog({ open, onOpenChange, invoice }: OpenProps & { invoice: { id: string; invoice_number: string } | null }) {
  const refresh = useRefreshOrg();
  const [channel, setChannel] = useState("call");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setChannel("call"); setNote(""); } }, [open]);
  if (!invoice) return null;
  async function submit() {
    setBusy(true);
    const { error } = await supabase.rpc("record_invoice_reminder", { p_invoice_id: invoice!.id, p_channel: channel, p_note: note.trim() || undefined });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Reminder logged");
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Log a reminder</DialogTitle>
          <DialogDescription>
            Record that you reminded the resident about {invoice.invoice_number}. HostelHub doesn't send SMS, WhatsApp or email yet; that arrives with notifications in phase 8.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="How"><div>
            <Select value={channel} onValueChange={setChannel}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{REMINDER_CHANNELS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
          </div></Field>
          <Field label="Note"><Textarea rows={2} value={note} maxLength={500} placeholder="e.g. Promised to pay by Friday" onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy} onClick={submit}>Log reminder</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LateFeeDialog({ open, onOpenChange, invoiceId }: OpenProps & { invoiceId: string }) {
  const refresh = useRefreshOrg();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setAmount(""); setReason(""); } }, [open]);
  async function submit() {
    setBusy(true);
    const { error } = await supabase.rpc("apply_late_fee", { p_invoice_id: invoiceId, p_amount: Number(amount), p_reason: reason.trim() || undefined });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Late fee added");
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a late fee</DialogTitle>
          <DialogDescription>Adds a late-fee line to this invoice. Automatic late fees follow the rule in billing settings; use this for a one-off charge.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Amount"><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Reason (optional)"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !(Number(amount) > 0)} onClick={submit}>Add late fee</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Monthly invoices
// ---------------------------------------------------------------------
export function GenerateInvoicesDialog({ open, onOpenChange }: OpenProps) {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const { hostel, hostels } = useBranch();
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [branch, setBranch] = useState<string>("all");
  const [issue, setIssue] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setMonth(thisMonth); setBranch(hostel?.id ?? "all"); setIssue(true); } }, [open, hostel, thisMonth]);

  async function submit() {
    setBusy(true);
    const { data, error } = await supabase.rpc("generate_monthly_invoices", {
      p_org: org.id, p_month: `${month}-01`, p_issue: issue, ...(branch !== "all" ? { p_hostel_id: branch } : {}),
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    const r = data as { created: number; skipped: number };
    toast.success(r.created ? `${r.created} invoice(s) ${issue ? "issued" : "drafted"}${r.skipped ? `, ${r.skipped} already billed` : ""}` : `Nothing new: ${r.skipped} resident(s) already billed for this month`);
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Generate monthly invoices</DialogTitle>
          <DialogDescription>
            One invoice per resident with an active bed: their monthly rent (prorated for a mid-month move-in if that's turned on) plus the branch's recurring charges. Residents already billed for the month are skipped.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Month"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
            <Field label="Branch"><div>
              <Select value={branch} onValueChange={setBranch}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All branches I can bill</SelectItem>
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div></Field>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
            <span><span className="font-medium">Issue immediately</span><span className="block text-muted-foreground">Off: create drafts to review and issue one by one.</span></span>
            <Switch checked={issue} onCheckedChange={setIssue} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !month} onClick={submit}>Generate</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------
export interface DepositRow {
  id: string; resident_id: string; amount_required: number; amount_collected: number; amount_deducted: number;
  amount_adjusted: number; amount_refunded: number; status: string; resident?: { full_name: string; status: string } | null;
}

export function CollectDepositDialog({ open, onOpenChange, deposit }: OpenProps & { deposit: DepositRow | null }) {
  const refresh = useRefreshOrg();
  const money = useMoney();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState("");
  const [key, setKey] = useState(newKey());
  const [busy, setBusy] = useState(false);
  const remaining = deposit ? round2(Number(deposit.amount_required) - Number(deposit.amount_collected)) : 0;
  useEffect(() => {
    if (open && deposit) { setAmount(String(remaining)); setMethod("cash"); setPaidOn(today()); setReference(""); setKey(newKey()); }
  }, [open, deposit, remaining]);
  if (!deposit) return null;
  const amt = Number(amount);
  async function submit() {
    setBusy(true);
    const { data, error } = await supabase.rpc("record_deposit_payment", {
      p_deposit_id: deposit!.id, p_amount: amt, p_method: method as never, p_paid_on: paidOn,
      p_reference: reference.trim() || undefined, p_idempotency_key: key,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(`Receipt ${(data as { receipt_number: string }).receipt_number} recorded`);
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Collect deposit</DialogTitle>
          <DialogDescription>{deposit.resident?.full_name}: {money(remaining)} of {money(deposit.amount_required)} still to collect.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount"><Input type="number" min="0.01" max={remaining} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Received on"><Input type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} /></Field>
          <Field label="Method"><div><MethodSelect value={method} onChange={setMethod} /></div></Field>
          <Field label={needsReference(method) ? "Transaction reference" : "Reference (optional)"}><Input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !(amt > 0 && amt <= remaining) || (needsReference(method) && !reference.trim())} onClick={submit}>Record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SettleDepositDialog({ open, onOpenChange, deposit }: OpenProps & { deposit: DepositRow | null }) {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const money = useMoney();
  const [deduction, setDeduction] = useState("");
  const [notes, setNotes] = useState("");
  const [adjust, setAdjust] = useState(true);
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setDeduction(""); setNotes(""); setAdjust(true); setMethod("cash"); setReference(""); } }, [open]);

  const dues = useQuery({
    queryKey: ["org", org.id, "finance", "resident-due", deposit?.resident_id],
    enabled: open && !!deposit,
    queryFn: async () => {
      const rows = unwrap(await supabase.from("invoices").select("balance").eq("resident_id", deposit!.resident_id).in("status", ["issued", "partially_paid", "overdue"]));
      return round2(rows.reduce((s, r) => s + Number(r.balance), 0));
    },
  });
  if (!deposit) return null;
  const held = round2(Number(deposit.amount_collected) - Number(deposit.amount_deducted) - Number(deposit.amount_adjusted) - Number(deposit.amount_refunded));
  const ded = Number(deduction || 0);
  const afterDed = round2(Math.max(0, held - ded));
  const toDues = adjust ? Math.min(afterDed, dues.data ?? 0) : 0;
  const refund = round2(afterDed - toDues);
  const valid = ded >= 0 && ded <= held && (ded === 0 || !!notes.trim()) && (refund === 0 || !needsReference(method) || !!reference.trim());

  async function submit() {
    setBusy(true);
    const { error } = await supabase.rpc("settle_deposit", {
      p_deposit_id: deposit!.id, p_deduction: ded, p_deduction_notes: notes.trim() || undefined, p_adjust_dues: adjust,
      ...(refund > 0 ? { p_refund_method: method as never, p_refund_reference: reference.trim() || undefined } : {}),
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Deposit settled");
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Settle deposit</DialogTitle>
          <DialogDescription>{deposit.resident?.full_name} has moved out. {money(held)} of their deposit is held.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Deduction for damages"><Input type="number" min="0" max={held} step="0.01" placeholder="0" value={deduction} onChange={(e) => setDeduction(e.target.value)} /></Field>
            <Field label={ded > 0 ? "What for" : "What for (if deducting)"}><Input value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
            <span><span className="font-medium">Clear unpaid invoices from the deposit</span>
              <span className="block text-muted-foreground">{dues.isLoading ? "Checking dues…" : `${money(dues.data ?? 0)} unpaid`}</span></span>
            <Switch checked={adjust} onCheckedChange={setAdjust} />
          </label>
          <dl className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
            <div className="flex justify-between"><dt>Held</dt><dd className="tabular-nums">{money(held)}</dd></div>
            <div className="flex justify-between"><dt>Deduction</dt><dd className="tabular-nums">−{money(Math.min(ded, held))}</dd></div>
            <div className="flex justify-between"><dt>Towards unpaid invoices</dt><dd className="tabular-nums">−{money(toDues)}</dd></div>
            <div className="flex justify-between border-t pt-1 font-semibold"><dt>Refund to resident</dt><dd className="tabular-nums">{money(refund)}</dd></div>
          </dl>
          {refund > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Refund by"><div><MethodSelect value={method} onChange={setMethod} label="Refund by" /></div></Field>
              <Field label={needsReference(method) ? "Transaction reference" : "Reference (optional)"}><Input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} /></Field>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !valid || dues.isLoading} onClick={submit}>Settle deposit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

