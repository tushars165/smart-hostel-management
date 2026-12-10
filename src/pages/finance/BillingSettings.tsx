import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { FEE_KIND_LABEL, type FeeKind, type LateFeeType } from "@/lib/finance-types";
import { useBillingSettings, useFeeCategories, useMoney, useTaxRates } from "@/hooks/use-finance-data";
import { useRoomTypes } from "@/hooks/use-hostel-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { Field, useRefreshOrg } from "./FinanceDialogs";

function useOrgFinanceAdmin() {
  const { org, can } = useWorkspace();
  const orgWide = !!org?.roles.some((r) => r.scope === "organization");
  return { canConfigure: orgWide && can("invoices.manage"), canSettings: orgWide && (can("invoices.manage") || can("settings.manage")), canExpenses: orgWide && can("expenses.manage") };
}

export default function BillingSettings() {
  return (
    <>
      <PageHeader title="Billing settings" description="Billing rules, charges, taxes and recurring charges. Nothing here is hard-coded; set what your hostels charge."
        actions={<Button variant="outline" asChild><Link to="/finance"><ArrowLeft className="size-4" />Rent management</Link></Button>} />
      <div className="space-y-6">
        <BillingRules />
        <div className="grid gap-6 xl:grid-cols-2">
          <TaxRates />
          <ExpenseCategories />
        </div>
        <FeeCategories />
        <RecurringCharges />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------
function BillingRules() {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const { canSettings } = useOrgFinanceAdmin();
  const q = useBillingSettings();
  const [v, setV] = useState({ invoice_day: "1", due_in_days: "5", late_fee_type: "none" as LateFeeType, late_fee_value: "0", late_fee_grace_days: "0",
    late_fee_max: "", prorate_first_month: true, auto_generate: false, receipt_prefix: "RCPT" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const s = q.data;
    if (s) setV({ invoice_day: String(s.invoice_day), due_in_days: String(s.due_in_days), late_fee_type: s.late_fee_type, late_fee_value: String(s.late_fee_value),
      late_fee_grace_days: String(s.late_fee_grace_days), late_fee_max: s.late_fee_max === null ? "" : String(s.late_fee_max),
      prorate_first_month: s.prorate_first_month, auto_generate: s.auto_generate, receipt_prefix: s.receipt_prefix });
  }, [q.data]);
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));

  async function save() {
    setBusy(true);
    const { error } = await supabase.from("billing_settings").update({
      invoice_day: Number(v.invoice_day), due_in_days: Number(v.due_in_days), late_fee_type: v.late_fee_type,
      late_fee_value: v.late_fee_type === "none" ? 0 : Number(v.late_fee_value), late_fee_grace_days: Number(v.late_fee_grace_days),
      late_fee_max: v.late_fee_max.trim() === "" ? null : Number(v.late_fee_max), prorate_first_month: v.prorate_first_month,
      auto_generate: v.auto_generate, receipt_prefix: v.receipt_prefix.trim().toUpperCase(),
    }).eq("organization_id", org.id);
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Billing rules saved");
    refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Billing rules</CardTitle>
        <CardDescription>When monthly invoices are due and how late fees work. The invoice number prefix is in Organization Settings.</CardDescription>
      </CardHeader>
      <CardContent>
        {q.error ? <QueryError error={q.error} /> : q.isLoading ? <LoadingRows rows={3} /> : (
          <fieldset disabled={!canSettings} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Billing day of month" hint="1 to 28"><Input type="number" min={1} max={28} value={v.invoice_day} onChange={(e) => set({ invoice_day: e.target.value })} /></Field>
              <Field label="Due after (days)" hint="Days after the invoice date"><Input type="number" min={0} max={60} value={v.due_in_days} onChange={(e) => set({ due_in_days: e.target.value })} /></Field>
              <Field label="Receipt prefix" hint="Receipts read PREFIX-YEAR-00001"><Input value={v.receipt_prefix} maxLength={10} onChange={(e) => set({ receipt_prefix: e.target.value.toUpperCase() })} /></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Late fee"><div>
                <Select value={v.late_fee_type} onValueChange={(x) => set({ late_fee_type: x as LateFeeType })} disabled={!canSettings}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No late fee</SelectItem>
                    <SelectItem value="fixed">Fixed amount</SelectItem>
                    <SelectItem value="percent">Percent of the invoice</SelectItem>
                  </SelectContent>
                </Select>
              </div></Field>
              {v.late_fee_type !== "none" && <>
                <Field label={v.late_fee_type === "fixed" ? "Amount" : "Percent"}><Input type="number" min={0} step="0.01" max={v.late_fee_type === "percent" ? 100 : undefined} value={v.late_fee_value} onChange={(e) => set({ late_fee_value: e.target.value })} /></Field>
                <Field label="Grace period (days)"><Input type="number" min={0} max={60} value={v.late_fee_grace_days} onChange={(e) => set({ late_fee_grace_days: e.target.value })} /></Field>
                <Field label="Maximum (optional)"><Input type="number" min={0} step="0.01" value={v.late_fee_max} onChange={(e) => set({ late_fee_max: e.target.value })} /></Field>
              </>}
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
                <span><span className="font-medium">Prorate the first month</span><span className="block text-muted-foreground">Charge only the days stayed when a resident moves in mid-month.</span></span>
                <Switch checked={v.prorate_first_month} onCheckedChange={(c) => set({ prorate_first_month: c })} />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
                <span><span className="font-medium">Generate monthly invoices automatically</span><span className="block text-muted-foreground">On the billing day, overnight. Needs the automations feature on your plan.</span></span>
                <Switch checked={v.auto_generate} onCheckedChange={(c) => set({ auto_generate: c })} />
              </label>
            </div>
            {canSettings ? <Button disabled={busy} onClick={save}>Save billing rules</Button>
              : <p className="text-sm text-muted-foreground">Only organization-wide finance staff can change these.</p>}
          </fieldset>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------
function TaxRates() {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const { canConfigure } = useOrgFinanceAdmin();
  const q = useTaxRates();
  const [edit, setEdit] = useState<{ id?: string; name: string; rate: string } | null>(null);

  async function save() {
    if (!edit) return;
    const row = { name: edit.name.trim(), rate_percent: Number(edit.rate) };
    const { error } = edit.id
      ? await supabase.from("tax_rates").update(row).eq("id", edit.id)
      : await supabase.from("tax_rates").insert({ ...row, organization_id: org.id });
    if (error) return toast.error(errorMessage(error));
    toast.success("Tax rate saved");
    setEdit(null);
    refresh();
  }
  async function toggle(id: string, is_active: boolean) {
    const { error } = await supabase.from("tax_rates").update({ is_active }).eq("id", id);
    if (error) return toast.error(errorMessage(error));
    refresh();
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div><CardTitle>Tax rates</CardTitle><CardDescription>Applied per charge. Existing invoices keep the rate they were issued with.</CardDescription></div>
        {canConfigure && <Button size="sm" variant="outline" onClick={() => setEdit({ name: "", rate: "" })}><Plus className="size-4" />Add</Button>}
      </CardHeader>
      <CardContent>
        {q.error ? <QueryError error={q.error} /> : q.isLoading ? <LoadingRows rows={2} /> : (q.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No tax rates. Invoices are issued without tax until you add one.</p>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Rate</TableHead><TableHead>Active</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {q.data!.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell className="tabular-nums">{Number(t.rate_percent)}%</TableCell>
                  <TableCell><Switch checked={t.is_active} disabled={!canConfigure} onCheckedChange={(c) => toggle(t.id, c)} aria-label={`${t.name} active`} /></TableCell>
                  <TableCell className="text-right">{canConfigure && <Button variant="ghost" size="icon" aria-label={`Edit ${t.name}`} onClick={() => setEdit({ id: t.id, name: t.name, rate: String(t.rate_percent) })}><Pencil className="size-4" /></Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{edit?.id ? "Edit tax rate" : "Add tax rate"}</DialogTitle><DialogDescription>For example "GST 12%" at 12.</DialogDescription></DialogHeader>
          {edit && <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Rate (%)"><Input type="number" min={0} max={100} step="0.01" value={edit.rate} onChange={(e) => setEdit({ ...edit, rate: e.target.value })} /></Field>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
            <Button disabled={!edit?.name.trim() || edit.rate === "" || Number(edit.rate) < 0 || Number(edit.rate) > 100} onClick={save}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------
function FeeCategories() {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const money = useMoney();
  const { canConfigure } = useOrgFinanceAdmin();
  const q = useFeeCategories();
  const taxes = useTaxRates();
  const [edit, setEdit] = useState<{ id?: string; kind: FeeKind; name: string; amount: string; tax: string; system: boolean } | null>(null);
  const taxName = new Map((taxes.data ?? []).map((t) => [t.id, t.name]));

  async function save() {
    if (!edit) return;
    const row = { name: edit.name.trim(), default_amount: edit.amount.trim() === "" ? null : Number(edit.amount), tax_rate_id: edit.tax === "none" ? null : edit.tax };
    const { error } = edit.id
      ? await supabase.from("fee_categories").update(row).eq("id", edit.id)
      : await supabase.from("fee_categories").insert({ ...row, kind: edit.kind, organization_id: org.id });
    if (error) return toast.error(errorMessage(error));
    toast.success("Charge saved");
    setEdit(null);
    refresh();
  }
  async function toggle(id: string, is_active: boolean) {
    const { error } = await supabase.from("fee_categories").update({ is_active }).eq("id", id);
    if (error) return toast.error(errorMessage(error));
    refresh();
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div><CardTitle>Charges</CardTitle><CardDescription>The kinds of charge that go on invoices, with an optional default amount and tax.</CardDescription></div>
        {canConfigure && <Button size="sm" variant="outline" onClick={() => setEdit({ kind: "misc", name: "", amount: "", tax: "none", system: false })}><Plus className="size-4" />Add charge</Button>}
      </CardHeader>
      <CardContent>
        {q.error ? <QueryError error={q.error} /> : q.isLoading ? <LoadingRows /> : (
          <Table>
            <TableHeader><TableRow><TableHead>Charge</TableHead><TableHead>Type</TableHead><TableHead>Default amount</TableHead><TableHead>Tax</TableHead><TableHead>Active</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {(q.data ?? []).map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}{c.is_system && <Badge variant="secondary" className="ml-2 text-[10px]">Built in</Badge>}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{FEE_KIND_LABEL[c.kind]}</TableCell>
                  <TableCell className="tabular-nums">{c.kind === "rent" ? <span className="text-muted-foreground">From the bed</span> : c.default_amount === null ? "—" : money(c.default_amount)}</TableCell>
                  <TableCell className="text-sm">{c.tax_rate_id ? taxName.get(c.tax_rate_id) ?? "—" : "No tax"}</TableCell>
                  <TableCell><Switch checked={c.is_active} disabled={!canConfigure || c.is_system} onCheckedChange={(x) => toggle(c.id, x)} aria-label={`${c.name} active`} /></TableCell>
                  <TableCell className="text-right">
                    {canConfigure && c.kind !== "late_fee" && (
                      <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`}
                        onClick={() => setEdit({ id: c.id, kind: c.kind, name: c.name, amount: c.default_amount === null ? "" : String(c.default_amount), tax: c.tax_rate_id ?? "none", system: c.is_system })}>
                        <Pencil className="size-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{edit?.id ? "Edit charge" : "Add charge"}</DialogTitle>
            <DialogDescription>{edit?.kind === "rent" ? "Rent comes from each bed's monthly rent; you can set its tax here." : "The default amount is filled in on new invoices and can be changed per invoice."}</DialogDescription></DialogHeader>
          {edit && <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Type"><div>
              <Select value={edit.kind} disabled={!!edit.id} onValueChange={(k) => setEdit({ ...edit, kind: k as FeeKind })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(FEE_KIND_LABEL) as FeeKind[]).filter((k) => k !== "late_fee" && k !== "rent").map((k) => <SelectItem key={k} value={k}>{FEE_KIND_LABEL[k]}</SelectItem>)}</SelectContent>
              </Select>
            </div></Field>
            {edit.kind !== "rent" && <Field label="Default amount (optional)"><Input type="number" min={0} step="0.01" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></Field>}
            {edit.kind !== "discount" && <Field label="Tax"><div>
              <Select value={edit.tax} onValueChange={(t) => setEdit({ ...edit, tax: t })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No tax</SelectItem>
                  {(taxes.data ?? []).filter((t) => t.is_active || t.id === edit.tax).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div></Field>}
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
            <Button disabled={!edit?.name.trim()} onClick={save}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------
function RecurringCharges() {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const money = useMoney();
  const { can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const cats = useFeeCategories();
  const roomTypes = useRoomTypes(org.id);
  const [branch, setBranch] = useState<string>("");
  const current = branch || hostel?.id || hostels[0]?.id || "";
  const canEdit = can("invoices.manage") && !!org.roles.some((r) => r.scope === "organization" || r.hostel_id === current);
  const q = useQuery({
    queryKey: ["org", org.id, "finance", "rent-structures", current],
    enabled: !!current,
    queryFn: async () => unwrap(await supabase.from("rent_structures").select("*").eq("hostel_id", current).order("created_at")),
  });
  const [add, setAdd] = useState<{ cat: string; type: string; amount: string } | null>(null);
  const catName = new Map((cats.data ?? []).map((c) => [c.id, c.name]));
  const typeName = new Map((roomTypes.data ?? []).map((t) => [t.id, t.name]));
  const choices = (cats.data ?? []).filter((c) => c.is_active && !["rent", "late_fee", "discount"].includes(c.kind));

  async function save() {
    if (!add) return;
    const { error } = await supabase.from("rent_structures").insert({
      organization_id: org.id, hostel_id: current, fee_category_id: add.cat, room_type_id: add.type === "all" ? null : add.type, amount: Number(add.amount),
    });
    if (error) return toast.error(errorMessage(error));
    toast.success("Recurring charge added");
    setAdd(null);
    refresh();
  }
  async function remove(id: string) {
    const { error } = await supabase.from("rent_structures").delete().eq("id", id);
    if (error) return toast.error(errorMessage(error));
    toast.success("Removed. Invoices already issued are unchanged.");
    refresh();
  }
  async function toggle(id: string, is_active: boolean) {
    const { error } = await supabase.from("rent_structures").update({ is_active }).eq("id", id);
    if (error) return toast.error(errorMessage(error));
    refresh();
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div><CardTitle>Recurring monthly charges</CardTitle><CardDescription>Added to every monthly invoice in a branch, on top of rent (mess, water, maintenance…). Can be limited to a room type.</CardDescription></div>
        <div className="flex gap-2">
          <Select value={current} onValueChange={setBranch}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Branch" /></SelectTrigger>
            <SelectContent>{hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent>
          </Select>
          {canEdit && <Button size="sm" variant="outline" className="h-9" onClick={() => setAdd({ cat: "", type: "all", amount: "" })}><Plus className="size-4" />Add</Button>}
        </div>
      </CardHeader>
      <CardContent>
        {q.error ? <QueryError error={q.error} /> : q.isLoading ? <LoadingRows rows={2} /> : (q.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No recurring charges for this branch. Monthly invoices will contain rent only.</p>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Charge</TableHead><TableHead>Applies to</TableHead><TableHead>Monthly amount</TableHead><TableHead>Active</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {q.data!.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{catName.get(r.fee_category_id)}</TableCell>
                  <TableCell className="text-sm">{r.room_type_id ? typeName.get(r.room_type_id) ?? "Room type" : "All rooms"}</TableCell>
                  <TableCell className="tabular-nums">{money(r.amount)}</TableCell>
                  <TableCell><Switch checked={r.is_active} disabled={!canEdit} onCheckedChange={(c) => toggle(r.id, c)} aria-label="Active" /></TableCell>
                  <TableCell className="text-right">
                    {canEdit && <ConfirmDialog title="Remove this charge?" description="Future monthly invoices won't include it. Invoices already created keep it."
                      confirmLabel="Remove" destructive onConfirm={() => remove(r.id)}
                      trigger={<Button variant="ghost" size="icon" aria-label="Remove"><Trash2 className="size-4" /></Button>} />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <Dialog open={!!add} onOpenChange={(o) => !o && setAdd(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add recurring charge</DialogTitle><DialogDescription>{hostels.find((h) => h.id === current)?.name}</DialogDescription></DialogHeader>
          {add && <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Charge"><div>
              <Select value={add.cat} onValueChange={(c) => setAdd({ ...add, cat: c, amount: add.amount || String((cats.data ?? []).find((x) => x.id === c)?.default_amount ?? "") })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{choices.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div></Field>
            <Field label="Room type"><div>
              <Select value={add.type} onValueChange={(t) => setAdd({ ...add, type: t })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All rooms</SelectItem>
                  {(roomTypes.data ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div></Field>
            <Field label="Monthly amount"><Input type="number" min={0} step="0.01" value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value })} /></Field>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdd(null)}>Cancel</Button>
            <Button disabled={!add?.cat || add.amount === "" || Number(add.amount) < 0} onClick={save}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------
function ExpenseCategories() {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const { canExpenses } = useOrgFinanceAdmin();
  const q = useQuery({
    queryKey: ["org", org.id, "finance", "expense-categories"],
    queryFn: async () => unwrap(await supabase.from("expense_categories").select("*").eq("organization_id", org.id).order("name")),
  });
  const [name, setName] = useState("");
  async function addCat() {
    const { error } = await supabase.from("expense_categories").insert({ organization_id: org.id, name: name.trim() });
    if (error) return toast.error(errorMessage(error));
    setName("");
    refresh();
  }
  async function toggle(id: string, is_active: boolean) {
    const { error } = await supabase.from("expense_categories").update({ is_active }).eq("id", id);
    if (error) return toast.error(errorMessage(error));
    refresh();
  }
  return (
    <Card>
      <CardHeader><CardTitle>Expense categories</CardTitle><CardDescription>Used when recording hostel expenses.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {q.error ? <QueryError error={q.error} /> : q.isLoading ? <LoadingRows rows={2} /> : (
          <div className="flex flex-wrap gap-2">
            {(q.data ?? []).map((c) => (
              <label key={c.id} className="flex items-center gap-2 rounded-full border px-3 py-1 text-sm">
                <span className={c.is_active ? "" : "text-muted-foreground line-through"}>{c.name}</span>
                {canExpenses && <Switch className="scale-75" checked={c.is_active} onCheckedChange={(x) => toggle(c.id, x)} aria-label={`${c.name} active`} />}
              </label>
            ))}
          </div>
        )}
        {canExpenses && (
          <div className="flex gap-2">
            <Input placeholder="New category" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="max-w-xs" />
            <Button variant="outline" disabled={!name.trim()} onClick={addCat}><Plus className="size-4" />Add</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
