import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Mail, Phone, Plus, ScrollText, Star, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Form } from "@/components/ui/form";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows } from "@/components/common/States";
import { SwitchField, TextField, TextareaField } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { WEEKDAYS, type Hostel } from "@/lib/hostel-types";
import type { Tables } from "@/integrations/supabase/types";

interface SectionProps { hostel: Hostel; canManage: boolean }

// ---------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------
const contactSchema = z.object({
  name: z.string().trim().min(1, "Required").max(120),
  designation: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email("Enter a valid email").or(z.literal("")).optional(),
  is_primary: z.boolean(),
});
type ContactValues = z.infer<typeof contactSchema>;

export function HostelContacts({ hostel, canManage }: SectionProps) {
  const qc = useQueryClient();
  const key = ["org", hostel.organization_id, "hostel-contacts", hostel.id];
  const [editing, setEditing] = useState<Tables<"hostel_contacts"> | null | undefined>(undefined);
  const contacts = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase.from("hostel_contacts").select("*").eq("hostel_id", hostel.id)
      .order("is_primary", { ascending: false }).order("name")),
  });
  const form = useForm<ContactValues>({ resolver: zodResolver(contactSchema) });
  useEffect(() => {
    if (editing !== undefined) form.reset({
      name: editing?.name ?? "", designation: editing?.designation ?? "", phone: editing?.phone ?? "",
      email: editing?.email ?? "", is_primary: editing?.is_primary ?? false,
    });
  }, [editing, form]);

  async function save(v: ContactValues) {
    const row = { name: v.name, designation: v.designation || null, phone: v.phone || null, email: v.email || null, is_primary: v.is_primary };
    const { error } = editing
      ? await supabase.from("hostel_contacts").update(row).eq("id", editing.id)
      : await supabase.from("hostel_contacts").insert({ ...row, organization_id: hostel.organization_id, hostel_id: hostel.id });
    if (error) return toast.error(errorMessage(error));
    toast.success("Contact saved");
    setEditing(undefined);
    qc.invalidateQueries({ queryKey: key });
  }
  async function remove(id: string) {
    const { error } = await supabase.from("hostel_contacts").delete().eq("id", id);
    if (error) return toast.error(errorMessage(error));
    qc.invalidateQueries({ queryKey: key });
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div><CardTitle>Contacts</CardTitle><CardDescription>People residents and staff can reach at this branch</CardDescription></div>
        {canManage && <Button size="sm" onClick={() => setEditing(null)}><Plus className="size-4" />Add contact</Button>}
      </CardHeader>
      <CardContent>
        {contacts.isLoading ? <LoadingRows rows={2} /> : (contacts.data ?? []).length === 0 ? (
          <EmptyState icon={UserRound} title="No contacts yet" />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {contacts.data!.map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-3 rounded-lg border p-4">
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="flex items-center gap-2 font-medium">{c.name}
                    {c.is_primary && <Badge variant="secondary" className="gap-1"><Star className="size-3" />Primary</Badge>}</p>
                  {c.designation && <p className="text-muted-foreground">{c.designation}</p>}
                  {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground"><Phone className="size-3.5" />{c.phone}</a>}
                  {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 truncate text-muted-foreground hover:text-foreground"><Mail className="size-3.5" />{c.email}</a>}
                </div>
                {canManage && (
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>Edit</Button>
                    <ConfirmDialog title="Remove contact?" destructive confirmLabel="Remove" description={`${c.name} will be removed from this branch.`}
                      onConfirm={() => remove(c.id)} trigger={<Button variant="ghost" size="icon" aria-label="Remove contact"><Trash2 className="size-4" /></Button>} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
      <Dialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit contact" : "Add contact"}</DialogTitle></DialogHeader>
          <Form {...form}>
            <form id="contact-form" onSubmit={form.handleSubmit(save)} className="grid gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Name" />
              <TextField control={form.control} name="designation" label="Designation" placeholder="Warden, Manager…" />
              <TextField control={form.control} name="phone" label="Phone" />
              <TextField control={form.control} name="email" label="Email" type="email" />
              <SwitchField control={form.control} name="is_primary" label="Primary contact" className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-2" />
            </form>
          </Form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(undefined)}>Cancel</Button>
            <Button type="submit" form="contact-form" disabled={form.formState.isSubmitting}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------
// Operating hours
// ---------------------------------------------------------------------
type Day = { day_of_week: number; opens_at: string; closes_at: string; curfew_at: string; is_closed: boolean; id?: string };
const t = (v: string | null) => (v ? v.slice(0, 5) : "");

export function HostelHours({ hostel, canManage }: SectionProps) {
  const qc = useQueryClient();
  const key = ["org", hostel.organization_id, "hostel-hours", hostel.id];
  const hours = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase.from("hostel_operating_hours").select("*").eq("hostel_id", hostel.id)),
  });
  const [days, setDays] = useState<Day[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!hours.data) return;
    setDays(WEEKDAYS.map((_, d) => {
      const r = hours.data.find((x) => x.day_of_week === d);
      return { day_of_week: d, id: r?.id, opens_at: t(r?.opens_at ?? null), closes_at: t(r?.closes_at ?? null), curfew_at: t(r?.curfew_at ?? null), is_closed: r?.is_closed ?? false };
    }));
  }, [hours.data]);

  const set = (d: number, patch: Partial<Day>) => setDays((all) => all.map((x) => (x.day_of_week === d ? { ...x, ...patch } : x)));
  const copyMonday = () => setDays((all) => all.map((x) => ({ ...all[1], day_of_week: x.day_of_week, id: x.id })));

  async function save() {
    setSaving(true);
    const n = (s: string) => (s ? s : null);
    for (const d of days) {
      const row = { opens_at: n(d.opens_at), closes_at: n(d.closes_at), curfew_at: n(d.curfew_at), is_closed: d.is_closed };
      const { error } = d.id
        ? await supabase.from("hostel_operating_hours").update(row).eq("id", d.id)
        : await supabase.from("hostel_operating_hours").insert({ ...row, organization_id: hostel.organization_id, hostel_id: hostel.id, day_of_week: d.day_of_week });
      if (error) { setSaving(false); return toast.error(errorMessage(error)); }
    }
    setSaving(false);
    toast.success("Operating hours saved");
    qc.invalidateQueries({ queryKey: key });
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div><CardTitle>Operating hours</CardTitle><CardDescription>Gate opening and closing times, and the night curfew</CardDescription></div>
        {canManage && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={copyMonday}>Copy Monday to all</Button>
            <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save hours"}</Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {hours.isLoading ? <LoadingRows rows={7} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground">
                <th className="py-2 pr-4 font-medium">Day</th><th className="py-2 pr-4 font-medium">Gate opens</th>
                <th className="py-2 pr-4 font-medium">Gate closes</th><th className="py-2 pr-4 font-medium">Curfew</th><th className="py-2 font-medium">Closed</th>
              </tr></thead>
              <tbody className="divide-y">
                {days.map((d) => (
                  <tr key={d.day_of_week}>
                    <td className="py-2 pr-4 font-medium">{WEEKDAYS[d.day_of_week]}</td>
                    {(["opens_at", "closes_at", "curfew_at"] as const).map((f) => (
                      <td key={f} className="py-2 pr-4">
                        <Input type="time" className="w-32" value={d[f]} disabled={!canManage || d.is_closed}
                          onChange={(e) => set(d.day_of_week, { [f]: e.target.value })} />
                      </td>
                    ))}
                    <td className="py-2"><Switch checked={d.is_closed} disabled={!canManage} onCheckedChange={(v) => set(d.day_of_week, { is_closed: v })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------
// Facilities
// ---------------------------------------------------------------------
export function HostelFacilities({ hostel, canManage }: SectionProps) {
  const qc = useQueryClient();
  const key = ["org", hostel.organization_id, "hostel-facilities", hostel.id];
  const catalogue = useQuery({
    queryKey: ["facilities"],
    queryFn: async () => unwrap(await supabase.from("facilities").select("*").order("sort_order")),
  });
  const links = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase.from("hostel_facilities").select("*").eq("hostel_id", hostel.id)),
  });
  const linked = new Map((links.data ?? []).map((l) => [l.facility_id, l]));

  async function toggle(facilityId: string, on: boolean) {
    const { error } = on
      ? await supabase.from("hostel_facilities").insert({ organization_id: hostel.organization_id, hostel_id: hostel.id, facility_id: facilityId })
      : await supabase.from("hostel_facilities").delete().eq("hostel_id", hostel.id).eq("facility_id", facilityId);
    if (error) return toast.error(errorMessage(error));
    qc.invalidateQueries({ queryKey: key });
  }

  const groups = [["common", "Common areas"], ["services", "Services"], ["safety", "Safety"]] as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Facilities</CardTitle>
        <CardDescription>What this branch offers. Configure ongoing upkeep under Maintenance and Facilities &amp; Amenities.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {catalogue.isLoading || links.isLoading ? <LoadingRows rows={3} /> : groups.map(([cat, label]) => (
          <div key={cat}>
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {catalogue.data!.filter((f) => f.category === cat).map((f) => (
                <label key={f.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
                  {f.name}
                  <Switch checked={linked.has(f.id)} disabled={!canManage} onCheckedChange={(v) => toggle(f.id, v)} />
                </label>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------
const policySchema = z.object({
  title: z.string().trim().min(1, "Required").max(160),
  body: z.string().trim().max(5000),
  effective_from: z.string().optional(),
  is_active: z.boolean(),
});
type PolicyValues = z.infer<typeof policySchema>;

export function HostelPolicies({ hostel, canManage }: SectionProps) {
  const qc = useQueryClient();
  const key = ["org", hostel.organization_id, "hostel-policies", hostel.id];
  const [editing, setEditing] = useState<Tables<"hostel_policies"> | null | undefined>(undefined);
  const policies = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase.from("hostel_policies").select("*").eq("hostel_id", hostel.id).order("created_at")),
  });
  const form = useForm<PolicyValues>({ resolver: zodResolver(policySchema) });
  useEffect(() => {
    if (editing !== undefined) form.reset({
      title: editing?.title ?? "", body: editing?.body ?? "", effective_from: editing?.effective_from ?? "", is_active: editing?.is_active ?? true,
    });
  }, [editing, form]);

  async function save(v: PolicyValues) {
    const row = { title: v.title, body: v.body, effective_from: v.effective_from || null, is_active: v.is_active };
    const { error } = editing
      ? await supabase.from("hostel_policies").update(row).eq("id", editing.id)
      : await supabase.from("hostel_policies").insert({ ...row, organization_id: hostel.organization_id, hostel_id: hostel.id });
    if (error) return toast.error(errorMessage(error));
    toast.success("Policy saved");
    setEditing(undefined);
    qc.invalidateQueries({ queryKey: key });
  }
  async function remove(id: string) {
    const { error } = await supabase.from("hostel_policies").delete().eq("id", id);
    if (error) return toast.error(errorMessage(error));
    qc.invalidateQueries({ queryKey: key });
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle>Policies</CardTitle>
          <CardDescription>Check-in, notice period, refunds and similar branch terms. Enforceable hostel rules live under Hostel Rules.</CardDescription>
        </div>
        {canManage && <Button size="sm" onClick={() => setEditing(null)}><Plus className="size-4" />Add policy</Button>}
      </CardHeader>
      <CardContent>
        {policies.isLoading ? <LoadingRows rows={2} /> : (policies.data ?? []).length === 0 ? (
          <EmptyState icon={ScrollText} title="No policies yet" />
        ) : (
          <div className="space-y-3">
            {policies.data!.map((p) => (
              <div key={p.id} className="rounded-lg border p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 font-medium">{p.title}{!p.is_active && <Badge variant="outline">Inactive</Badge>}</p>
                    {p.effective_from && <p className="text-xs text-muted-foreground">Effective from {fmtDate(p.effective_from)}</p>}
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>Edit</Button>
                      <ConfirmDialog title="Delete policy?" destructive confirmLabel="Delete" description={`"${p.title}" will be removed.`}
                        onConfirm={() => remove(p.id)} trigger={<Button variant="ghost" size="icon" aria-label="Delete policy"><Trash2 className="size-4" /></Button>} />
                    </div>
                  )}
                </div>
                {p.body && <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">{p.body}</p>}
              </div>
            ))}
          </div>
        )}
      </CardContent>
      <Dialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>{editing ? "Edit policy" : "Add policy"}</DialogTitle></DialogHeader>
          <Form {...form}>
            <form id="policy-form" onSubmit={form.handleSubmit(save)} className="space-y-4">
              <TextField control={form.control} name="title" label="Title" placeholder="Notice period" />
              <TextareaField control={form.control} name="body" label="Policy text" rows={6} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField control={form.control} name="effective_from" label="Effective from" type="date" />
                <SwitchField control={form.control} name="is_active" label="Active" className="flex items-center justify-between gap-4 self-end rounded-lg border p-2.5" />
              </div>
            </form>
          </Form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(undefined)}>Cancel</Button>
            <Button type="submit" form="policy-form" disabled={form.formState.isSubmitting}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
