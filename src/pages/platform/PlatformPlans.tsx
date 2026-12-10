import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtMoney } from "@/lib/format";
import type { Tables } from "@/integrations/supabase/types";

type Plan = Tables<"plans">;
const LIMITS = [
  ["max_hostels", "Branches"], ["max_rooms", "Rooms"], ["max_residents", "Residents"],
  ["max_staff", "Staff accounts"], ["max_storage_mb", "Storage (MB)"],
] as const;
const FEATURES = [["automations", "Automations"], ["whatsapp", "WhatsApp"], ["advanced_reports", "Advanced reports"]] as const;

const blank: Partial<Plan> = { code: "", name: "", description: "", currency: "INR", trial_days: 0, is_active: true, is_public: true, features: {}, sort_order: 10 };
const num = (v: string) => (v.trim() === "" ? null : Number(v));

export default function PlatformPlans() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<Plan> | null>(null);
  const [busy, setBusy] = useState(false);

  const plans = useQuery({
    queryKey: ["platform", "plans", "all"],
    queryFn: async () => unwrap(await supabase.from("plans").select("*").order("sort_order")),
  });

  const set = <K extends keyof Plan>(k: K, v: Plan[K]) => setEditing((e) => ({ ...e, [k]: v }));
  const features = (editing?.features ?? {}) as Record<string, boolean>;

  async function save() {
    if (!editing?.name || !editing.code) return toast.error("Code and name are required");
    setBusy(true);
    const payload = {
      name: editing.name, description: editing.description ?? null, price_monthly: editing.price_monthly ?? null,
      price_yearly: editing.price_yearly ?? null, currency: editing.currency ?? "INR", trial_days: editing.trial_days ?? 0,
      max_hostels: editing.max_hostels ?? null, max_rooms: editing.max_rooms ?? null, max_residents: editing.max_residents ?? null,
      max_staff: editing.max_staff ?? null, max_storage_mb: editing.max_storage_mb ?? null, features: editing.features ?? {},
      is_active: editing.is_active ?? true, is_public: editing.is_public ?? true, sort_order: editing.sort_order ?? 0,
    };
    const { error } = editing.id
      ? await supabase.from("plans").update(payload).eq("id", editing.id)
      : await supabase.from("plans").insert({ ...payload, code: editing.code });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Plan saved");
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["plans"] });
    qc.invalidateQueries({ queryKey: ["platform"] });
  }

  return (
    <>
      <PageHeader title="Plans" description="Prices, trial length, limits and features for each subscription tier. Changes apply to new subscriptions; existing ones keep their price."
        actions={<Button onClick={() => setEditing(blank)}><Plus className="size-4" />New plan</Button>} />
      <Card>
        <CardContent>
          {plans.error ? <QueryError error={plans.error} /> : !plans.data ? <LoadingRows /> : (
            <Table>
              <TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Monthly</TableHead><TableHead>Yearly</TableHead><TableHead>Trial</TableHead><TableHead>Limits (branches / residents / staff)</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {plans.data.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell><div className="font-medium">{p.name}</div><div className="font-mono text-xs text-muted-foreground">{p.code}</div></TableCell>
                    <TableCell>{fmtMoney(p.price_monthly, p.currency)}</TableCell>
                    <TableCell>{fmtMoney(p.price_yearly, p.currency)}</TableCell>
                    <TableCell>{p.trial_days ? `${p.trial_days} days` : "—"}</TableCell>
                    <TableCell className="tabular-nums">{p.max_hostels ?? "∞"} / {p.max_residents ?? "∞"} / {p.max_staff ?? "∞"}</TableCell>
                    <TableCell><StatusBadge status={p.is_active ? "active" : "disabled"} /></TableCell>
                    <TableCell><Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}><Pencil className="size-4" /></Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editing?.id ? `Edit ${editing.name}` : "New plan"}</DialogTitle></DialogHeader>
          {editing && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Code</Label><Input disabled={!!editing.id} value={editing.code ?? ""} onChange={(e) => set("code", e.target.value.toLowerCase())} /></div>
              <div className="space-y-2"><Label>Name</Label><Input value={editing.name ?? ""} onChange={(e) => set("name", e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Description</Label><Textarea value={editing.description ?? ""} onChange={(e) => set("description", e.target.value)} /></div>
              <div className="space-y-2"><Label>Monthly price (blank = not offered)</Label><Input type="number" min={0} step="0.01" value={editing.price_monthly ?? ""} onChange={(e) => set("price_monthly", num(e.target.value))} /></div>
              <div className="space-y-2"><Label>Yearly price</Label><Input type="number" min={0} step="0.01" value={editing.price_yearly ?? ""} onChange={(e) => set("price_yearly", num(e.target.value))} /></div>
              <div className="space-y-2"><Label>Currency</Label><Input value={editing.currency ?? "INR"} onChange={(e) => set("currency", e.target.value.toUpperCase())} /></div>
              <div className="space-y-2"><Label>Trial days</Label><Input type="number" min={0} value={editing.trial_days ?? 0} onChange={(e) => set("trial_days", Number(e.target.value) || 0)} /></div>
              {LIMITS.map(([k, label]) => (
                <div key={k} className="space-y-2"><Label>{label} (blank = unlimited)</Label>
                  <Input type="number" min={0} value={editing[k] ?? ""} onChange={(e) => set(k, num(e.target.value))} /></div>
              ))}
              <div className="space-y-2"><Label>Sort order</Label><Input type="number" value={editing.sort_order ?? 0} onChange={(e) => set("sort_order", Number(e.target.value) || 0)} /></div>
              <div className="space-y-3 sm:col-span-2">
                <Label>Features</Label>
                {FEATURES.map(([k, label]) => (
                  <div key={k} className="flex items-center justify-between rounded-lg border p-3"><span className="text-sm">{label}</span>
                    <Switch checked={!!features[k]} onCheckedChange={(c) => set("features", { ...features, [k]: c })} /></div>
                ))}
                <div className="flex items-center justify-between rounded-lg border p-3"><span className="text-sm">Active</span><Switch checked={!!editing.is_active} onCheckedChange={(c) => set("is_active", c)} /></div>
                <div className="flex items-center justify-between rounded-lg border p-3"><span className="text-sm">Shown on the public plan list</span><Switch checked={!!editing.is_public} onCheckedChange={(c) => set("is_public", c)} /></div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save plan"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
