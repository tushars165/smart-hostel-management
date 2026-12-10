import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { PAYMENT_METHODS, methodLabel, type PaymentMethod } from "@/lib/finance-types";
import { useMoney } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { Field, useRefreshOrg } from "./FinanceDialogs";

const today = () => new Date().toISOString().slice(0, 10);

interface Draft { id?: string; hostel: string; category: string; amount: string; spent_on: string; vendor: string; description: string; method: string; reference: string }

export default function Expenses() {
  const org = useOrg();
  const { can } = useWorkspace();
  const money = useMoney();
  const refresh = useRefreshOrg();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [edit, setEdit] = useState<Draft | null>(null);
  const orgWide = org.roles.some((r) => r.scope === "organization");
  const canEditRow = (h: string | null) => can("expenses.manage") && (orgWide || (!!h && org.roles.some((r) => r.hostel_id === h)));

  const cats = useQuery({
    queryKey: ["org", org.id, "finance", "expense-categories"],
    queryFn: async () => unwrap(await supabase.from("expense_categories").select("*").eq("organization_id", org.id).order("name")),
  });
  const list = useQuery({
    queryKey: ["org", org.id, "finance", "expenses", scope, month],
    queryFn: async () => {
      const start = `${month}-01`;
      const [y, m] = month.split("-").map(Number);
      const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      let q = supabase.from("expenses").select("*").eq("organization_id", org.id).gte("spent_on", start).lt("spent_on", end);
      if (scope) q = q.eq("hostel_id", scope);
      return unwrap(await q.order("spent_on", { ascending: false }).order("created_at", { ascending: false }));
    },
  });
  const catName = new Map((cats.data ?? []).map((c) => [c.id, c.name]));
  const hostelName = new Map(hostels.map((h) => [h.id, h.name]));
  const rows = list.data ?? [];
  const total = rows.reduce((t, e) => t + Number(e.amount), 0);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of rows) m.set(e.category_id, (m.get(e.category_id) ?? 0) + Number(e.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  async function remove(id: string) {
    const { error } = await supabase.from("expenses").delete().eq("id", id);
    if (error) return toast.error(errorMessage(error));
    toast.success("Expense removed");
    refresh();
  }

  return (
    <>
      <PageHeader title="Expenses" description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · hostel running costs`}
        actions={<>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44 bg-white" aria-label="Month" />
          {can("expenses.manage") && <Button onClick={() => setEdit({ hostel: scope ?? (orgWide ? "org" : hostels[0]?.id ?? ""), category: "", amount: "", spent_on: today(), vendor: "", description: "", method: "", reference: "" })}>
            <Plus className="size-4" />Add expense</Button>}
        </>} />

      <div className="grid gap-6 lg:grid-cols-4">
        <Card className="lg:col-span-3 py-0"><CardContent className="p-0">
          {list.error ? <div className="p-4"><QueryError error={list.error} /></div> : list.isLoading ? <div className="p-4"><LoadingRows /></div> :
            rows.length === 0 ? <div className="p-4"><EmptyState icon={Receipt} title="No expenses this month" description="Record electricity bills, salaries, repairs, groceries and other costs to see profit against rent collected." /></div> : (
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="pl-4">Date</TableHead><TableHead>Category</TableHead><TableHead>Description</TableHead>
                  <TableHead>Branch</TableHead><TableHead>Paid by</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="pr-4" />
                </TableRow></TableHeader>
                <TableBody>
                  {rows.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="pl-4 text-sm">{fmtDate(e.spent_on)}</TableCell>
                      <TableCell className="text-sm">{catName.get(e.category_id)}</TableCell>
                      <TableCell className="max-w-xs text-sm">{e.description}{e.vendor && <div className="text-xs text-muted-foreground">{e.vendor}</div>}</TableCell>
                      <TableCell className="text-sm">{e.hostel_id ? hostelName.get(e.hostel_id) : <span className="text-muted-foreground">Organization</span>}</TableCell>
                      <TableCell className="text-sm">{methodLabel(e.payment_method)}{e.reference && <div className="font-mono text-xs text-muted-foreground">{e.reference}</div>}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(e.amount)}</TableCell>
                      <TableCell className="pr-4 text-right">
                        {canEditRow(e.hostel_id) && <div className="flex justify-end">
                          <Button variant="ghost" size="icon" aria-label="Edit expense" onClick={() => setEdit({
                            id: e.id, hostel: e.hostel_id ?? "org", category: e.category_id, amount: String(e.amount), spent_on: e.spent_on, vendor: e.vendor ?? "",
                            description: e.description, method: e.payment_method ?? "", reference: e.reference ?? "",
                          })}><Pencil className="size-4" /></Button>
                          <ConfirmDialog title="Remove this expense?" description="It will no longer count in expense totals." confirmLabel="Remove" destructive onConfirm={() => remove(e.id)}
                            trigger={<Button variant="ghost" size="icon" aria-label="Remove expense"><Trash2 className="size-4" /></Button>} />
                        </div>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
        </CardContent></Card>

        <Card>
          <CardHeader><CardTitle>{money(total)}</CardTitle><CardDescription>Total for the month</CardDescription></CardHeader>
          <CardContent>
            {byCat.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
              <ul className="space-y-2 text-sm">
                {byCat.map(([id, amt]) => (
                  <li key={id}>
                    <div className="flex justify-between"><span>{catName.get(id)}</span><span className="tabular-nums">{money(amt)}</span></div>
                    <div className="mt-1 h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-orange-500" style={{ width: `${(amt / total) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <ExpenseDialog draft={edit} onClose={() => setEdit(null)} categories={(cats.data ?? []).filter((c) => c.is_active || c.id === edit?.category)} orgWide={orgWide} />
    </>
  );
}

function ExpenseDialog({ draft, onClose, categories, orgWide }: { draft: Draft | null; onClose: () => void; categories: { id: string; name: string }[]; orgWide: boolean }) {
  const org = useOrg();
  const refresh = useRefreshOrg();
  const { hostels } = useBranch();
  const [v, setV] = useState<Draft | null>(draft);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(draft), [draft]);
  if (!v) return null;
  const set = (p: Partial<Draft>) => setV({ ...v, ...p });
  const valid = !!v.category && Number(v.amount) > 0 && !!v.description.trim() && !!v.spent_on && !!v.hostel;

  async function save() {
    if (!v) return;
    setBusy(true);
    const row = {
      hostel_id: v.hostel === "org" ? null : v.hostel, category_id: v.category, amount: Number(v.amount), spent_on: v.spent_on,
      vendor: v.vendor.trim() || null, description: v.description.trim(), payment_method: (v.method || null) as PaymentMethod | null, reference: v.reference.trim() || null,
    };
    const { error } = v.id ? await supabase.from("expenses").update(row).eq("id", v.id) : await supabase.from("expenses").insert({ ...row, organization_id: org.id });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Expense saved");
    refresh();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{v.id ? "Edit expense" : "Add expense"}</DialogTitle><DialogDescription>Money spent running the hostel.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category"><div>
            <Select value={v.category} onValueChange={(c) => set({ category: c })}>
              <SelectTrigger className="w-full" aria-label="Category"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div></Field>
          <Field label="Branch"><div>
            <Select value={v.hostel} onValueChange={(h) => set({ hostel: h })}>
              <SelectTrigger className="w-full" aria-label="Branch"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>
                {orgWide && <SelectItem value="org">Whole organization</SelectItem>}
                {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div></Field>
          <Field label="Amount"><Input type="number" min="0.01" step="0.01" value={v.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={v.spent_on} max={today()} onChange={(e) => set({ spent_on: e.target.value })} /></Field>
          <Field label="Description" className="space-y-1.5 sm:col-span-2"><Textarea rows={2} maxLength={300} value={v.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Field label="Vendor (optional)"><Input maxLength={120} value={v.vendor} onChange={(e) => set({ vendor: e.target.value })} /></Field>
          <Field label="Paid by (optional)"><div>
            <Select value={v.method || "none"} onValueChange={(m) => set({ method: m === "none" ? "" : m })}>
              <SelectTrigger className="w-full" aria-label="Paid by"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not recorded</SelectItem>
                {PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div></Field>
          <Field label="Reference (optional)" className="space-y-1.5 sm:col-span-2"><Input maxLength={80} value={v.reference} onChange={(e) => set({ reference: e.target.value })} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !valid} onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
