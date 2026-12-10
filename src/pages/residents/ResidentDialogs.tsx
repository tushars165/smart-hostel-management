import { cloneElement, useEffect, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FileUp, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form } from "@/components/ui/form";
import { SelectField, SwitchField, TextField, TextareaField, optionalNumberString, toNumberOrNull } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import {
  BLOOD_GROUPS, DEFAULT_TERMS, DOC_TYPES, GENDERS, ID_TYPES, OCCUPATIONS, PHONE_RE, RELATIONSHIPS, RESIDENT_STATUSES,
  maskIdNumber, type Agreement, type DocType, type Guardian, type Resident, type ResidentStatus, type VerificationStatus,
} from "@/lib/resident-types";
import { checkFile, inviteUrl, uploadResidentDocument } from "@/hooks/use-resident-data";

const today = () => new Date().toISOString().slice(0, 10);
const n = (s?: string | null) => (s && s.trim() ? s.trim() : null);

function Field({ label, children, hint }: { label: string; children: React.ReactElement<{ id?: string }>; hint?: React.ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {cloneElement(children, { id })}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function useRefresh(orgId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["org", orgId] });
}

// ---------------------------------------------------------------------
// Edit profile
// ---------------------------------------------------------------------
const profileSchema = z.object({
  full_name: z.string().trim().min(2, "At least 2 characters").max(120),
  phone: z.string().trim().regex(PHONE_RE, "Enter a valid phone number").or(z.literal("")),
  email: z.string().trim().email("Enter a valid email").or(z.literal("")),
  gender: z.string(), date_of_birth: z.string(), blood_group: z.string(),
  address_line: z.string().max(200), city: z.string().max(80), state: z.string().max(80),
  pin_code: z.string().trim().regex(/^\d{6}$/, "PIN code has 6 digits").or(z.literal("")),
  id_type: z.string(),
  new_id_number: z.string().max(30).refine((s) => !s || s.replace(/[^A-Za-z0-9]/g, "").length >= 4, "Too short"),
  occupation: z.string(), institution_name: z.string().max(200), course_or_designation: z.string().max(200),
  medical_notes: z.string().max(1000), notes: z.string().max(2000),
});
type ProfileValues = z.infer<typeof profileSchema>;

export function EditResidentDialog({ open, onOpenChange, resident }: { open: boolean; onOpenChange: (o: boolean) => void; resident: Resident }) {
  const refresh = useRefresh(resident.organization_id);
  const form = useForm<ProfileValues>({ resolver: zodResolver(profileSchema) });
  useEffect(() => {
    if (!open) return;
    const r = resident;
    form.reset({
      full_name: r.full_name, phone: r.phone ?? "", email: r.email ?? "", gender: r.gender ?? "", date_of_birth: r.date_of_birth ?? "",
      blood_group: r.blood_group ?? "", address_line: r.address_line ?? "", city: r.city ?? "", state: r.state ?? "", pin_code: r.pin_code ?? "",
      id_type: r.id_type ?? "", new_id_number: "", occupation: r.occupation ?? "", institution_name: r.institution_name ?? "",
      course_or_designation: r.course_or_designation ?? "", medical_notes: r.medical_notes ?? "", notes: r.notes ?? "",
    });
  }, [open, resident, form]);
  const newId = form.watch("new_id_number");

  async function submit(v: ProfileValues) {
    const { error } = await supabase.from("residents").update({
      full_name: v.full_name.trim(), phone: n(v.phone), email: n(v.email)?.toLowerCase() ?? null,
      gender: (n(v.gender) as Resident["gender"]), date_of_birth: n(v.date_of_birth), blood_group: n(v.blood_group),
      address_line: n(v.address_line), city: n(v.city), state: n(v.state), pin_code: n(v.pin_code),
      id_type: n(v.id_type) as Resident["id_type"],
      ...(v.new_id_number ? { id_number_masked: maskIdNumber(v.new_id_number) } : {}),
      occupation: n(v.occupation) as Resident["occupation"], institution_name: n(v.institution_name),
      course_or_designation: n(v.course_or_designation), medical_notes: n(v.medical_notes), notes: n(v.notes),
    }).eq("id", resident.id);
    if (error) return toast.error(errorMessage(error));
    toast.success("Profile updated");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Edit profile</DialogTitle><DialogDescription>{resident.resident_code}</DialogDescription></DialogHeader>
        <Form {...form}>
          <form id="edit-resident" onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="full_name" label="Full name" />
              <TextField control={form.control} name="phone" label="Phone" />
              <TextField control={form.control} name="email" label="Email" type="email" />
              <SelectField control={form.control} name="gender" label="Gender" options={GENDERS} />
              <TextField control={form.control} name="date_of_birth" label="Date of birth" type="date" />
              <SelectField control={form.control} name="blood_group" label="Blood group" options={BLOOD_GROUPS} />
            </div>
            <TextField control={form.control} name="address_line" label="Permanent address" />
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField control={form.control} name="city" label="City" />
              <TextField control={form.control} name="state" label="State" />
              <TextField control={form.control} name="pin_code" label="PIN code" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField control={form.control} name="id_type" label="ID type" options={ID_TYPES} />
              <TextField control={form.control} name="new_id_number" label="Replace ID number" autoComplete="off"
                description={newId ? <>Will be stored as <span className="font-mono">{maskIdNumber(newId)}</span></> : <>On file: <span className="font-mono">{resident.id_number_masked ?? "none"}</span></>} />
              <SelectField control={form.control} name="occupation" label="Occupation" options={OCCUPATIONS} />
              <TextField control={form.control} name="institution_name" label="College / company" />
              <TextField control={form.control} name="course_or_designation" label="Course / designation" />
            </div>
            <TextareaField control={form.control} name="medical_notes" label="Medical notes" rows={2} />
            <TextareaField control={form.control} name="notes" label="Staff notes" rows={2} />
          </form>
        </Form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="edit-resident" disabled={form.formState.isSubmitting}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------
export function StatusDialog({ open, onOpenChange, resident, hasBed }: {
  open: boolean; onOpenChange: (o: boolean) => void; resident: Resident; hasBed: boolean;
}) {
  const refresh = useRefresh(resident.organization_id);
  const [status, setStatus] = useState<ResidentStatus>(resident.status);
  const [reason, setReason] = useState("");
  const [leftOn, setLeftOn] = useState(today());
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setStatus(resident.status); setReason(""); setLeftOn(today()); } }, [open, resident.status]);

  async function submit() {
    setBusy(true);
    const { error } = await supabase.rpc("set_resident_status", {
      p_resident_id: resident.id, p_status: status, p_reason: reason || undefined, p_left_on: status === "left" ? leftOn : undefined,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Status updated");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Change status</DialogTitle><DialogDescription>Every change is kept in the resident's history.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <Field label="Status">
            <Select value={status} onValueChange={(s) => setStatus(s as ResidentStatus)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{RESIDENT_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {status === "left" && (
            <>
              {hasBed && <p className="flex gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800"><Info className="mt-0.5 size-4 shrink-0" />End their bed allocation first (Stay tab), or use "Move out" there.</p>}
              <Field label="Left on"><Input type="date" value={leftOn} onChange={(e) => setLeftOn(e.target.value)} /></Field>
              <p className="text-xs text-muted-foreground">An active agreement is ended, drafts are cancelled, and portal access stops.</p>
            </>
          )}
          <Field label="Reason"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy || status === resident.status}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Emergency contact
// ---------------------------------------------------------------------
export interface EmergencyContact { id: string; name: string; relationship: string | null; phone: string; alt_phone: string | null }

export function EmergencyContactDialog({ open, onOpenChange, resident, contact }: {
  open: boolean; onOpenChange: (o: boolean) => void; resident: Resident; contact?: EmergencyContact | null;
}) {
  const refresh = useRefresh(resident.organization_id);
  const [c, setC] = useState({ name: "", relationship: "", phone: "", alt_phone: "" });
  useEffect(() => {
    if (open) setC({ name: contact?.name ?? "", relationship: contact?.relationship ?? "", phone: contact?.phone ?? "", alt_phone: contact?.alt_phone ?? "" });
  }, [open, contact]);

  async function submit() {
    if (c.name.trim().length < 2 || !PHONE_RE.test(c.phone.trim())) return toast.error("Enter a name and a valid phone number");
    const row = { name: c.name.trim(), relationship: n(c.relationship), phone: c.phone.trim(), alt_phone: n(c.alt_phone) };
    const { error } = contact
      ? await supabase.from("resident_emergency_contacts").update(row).eq("id", contact.id)
      : await supabase.from("resident_emergency_contacts").insert({ ...row, organization_id: resident.organization_id, resident_id: resident.id });
    if (error) return toast.error(errorMessage(error));
    toast.success(contact ? "Contact updated" : "Contact added");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{contact ? "Edit emergency contact" : "Add emergency contact"}</DialogTitle><DialogDescription>{resident.full_name}</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
          <Field label="Relationship"><Input value={c.relationship} onChange={(e) => setC({ ...c, relationship: e.target.value })} /></Field>
          <Field label="Phone"><Input value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></Field>
          <Field label="Alternate phone"><Input value={c.alt_phone} onChange={(e) => setC({ ...c, alt_phone: e.target.value })} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Guardians
// ---------------------------------------------------------------------
export interface GuardianLink {
  relationship: string; is_primary: boolean; can_approve_leave: boolean; receives_alerts: boolean; guardian: Guardian;
}

/** Add a guardian (new or existing) to a resident, or edit an existing link. */
export function GuardianDialog({ open, onOpenChange, resident, link }: {
  open: boolean; onOpenChange: (o: boolean) => void; resident: Resident; link?: GuardianLink | null;
}) {
  const refresh = useRefresh(resident.organization_id);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [existingId, setExistingId] = useState("");
  const [g, setG] = useState({ full_name: "", phone: "", email: "", address: "", occupation: "" });
  const [rel, setRel] = useState({ relationship: "", is_primary: false, can_approve_leave: true, receives_alerts: true });
  const [busy, setBusy] = useState(false);

  const others = useQuery({
    queryKey: ["org", resident.organization_id, "guardians", "pick"],
    enabled: open && !link,
    queryFn: async () => unwrap(await supabase.from("guardians").select("id, full_name, phone").eq("organization_id", resident.organization_id).order("full_name")),
  });

  useEffect(() => {
    if (!open) return;
    setMode("new"); setExistingId("");
    const x = link?.guardian;
    setG({ full_name: x?.full_name ?? "", phone: x?.phone ?? "", email: x?.email ?? "", address: x?.address ?? "", occupation: x?.occupation ?? "" });
    setRel(link ? { relationship: link.relationship, is_primary: link.is_primary, can_approve_leave: link.can_approve_leave, receives_alerts: link.receives_alerts }
      : { relationship: "", is_primary: false, can_approve_leave: true, receives_alerts: true });
  }, [open, link]);

  const contactChanged = !!link && (g.phone.trim() !== link.guardian.phone || (n(g.email)?.toLowerCase() ?? null) !== link.guardian.email);

  async function submit() {
    if (!rel.relationship) return toast.error("Choose the relationship");
    let guardianId = link?.guardian.id ?? (mode === "existing" ? existingId : "");
    if (mode === "existing" && !link && !guardianId) return toast.error("Choose a guardian");
    setBusy(true);
    if (link || mode === "new") {
      if (g.full_name.trim().length < 2 || !PHONE_RE.test(g.phone.trim())) { setBusy(false); return toast.error("Enter the guardian's name and a valid phone"); }
      const { data, error } = await supabase.rpc("save_guardian", {
        p_org: resident.organization_id, p_guardian_id: link?.guardian.id ?? (null as unknown as string), p_full_name: g.full_name, p_phone: g.phone,
        p_email: g.email || undefined, p_address: g.address || undefined, p_occupation: g.occupation || undefined,
      });
      if (error) { setBusy(false); return toast.error(errorMessage(error)); }
      guardianId = data as string;
    }
    const { error } = await supabase.rpc("link_guardian", {
      p_resident_id: resident.id, p_guardian_id: guardianId, p_relationship: rel.relationship,
      p_is_primary: rel.is_primary, p_can_approve_leave: rel.can_approve_leave, p_receives_alerts: rel.receives_alerts,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(link ? "Guardian updated" : "Guardian linked");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{link ? "Edit guardian" : "Add guardian"}</DialogTitle><DialogDescription>{resident.full_name}</DialogDescription></DialogHeader>
        <div className="space-y-4">
          {!link && (
            <Tabs value={mode} onValueChange={(m) => setMode(m as "new" | "existing")}>
              <TabsList className="grid w-full grid-cols-2"><TabsTrigger value="new">New guardian</TabsTrigger><TabsTrigger value="existing">Already on file</TabsTrigger></TabsList>
            </Tabs>
          )}
          {mode === "existing" && !link ? (
            <Field label="Guardian" hint="For example, a sibling's parent. Their verification carries over.">
              <Select value={existingId} onValueChange={setExistingId}>
                <SelectTrigger className="w-full"><SelectValue placeholder={(others.data ?? []).length ? "Choose a guardian" : "No guardians you can see yet"} /></SelectTrigger>
                <SelectContent className="max-h-72">{others.data?.map((o) => <SelectItem key={o.id} value={o.id}>{o.full_name} · {o.phone}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name"><Input value={g.full_name} onChange={(e) => setG({ ...g, full_name: e.target.value })} /></Field>
              <Field label="Phone"><Input value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} /></Field>
              <Field label="Email"><Input type="email" value={g.email} onChange={(e) => setG({ ...g, email: e.target.value })} /></Field>
              <Field label="Occupation"><Input value={g.occupation} onChange={(e) => setG({ ...g, occupation: e.target.value })} /></Field>
              <div className="sm:col-span-2"><Field label="Address"><Input value={g.address} onChange={(e) => setG({ ...g, address: e.target.value })} /></Field></div>
              {contactChanged && link?.guardian.verification_status === "verified" && (
                <p className="flex gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800 sm:col-span-2"><Info className="mt-0.5 size-4 shrink-0" />Changing the phone or email removes the verification until it's checked again.</p>
              )}
            </div>
          )}
          <Field label="Relationship">
            <Select value={rel.relationship} onValueChange={(r) => setRel({ ...rel, relationship: r })}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{[...new Set([...RELATIONSHIPS, ...(rel.relationship ? [rel.relationship] : [])])].map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {([
            ["is_primary", "Primary guardian", "First contact for this resident."],
            ["receives_alerts", "Receives alerts", "Notifications about this resident (from phase 8)."],
            ["can_approve_leave", "Can approve leave", "Only applies once the guardian is verified (phase 5)."],
          ] as const).map(([k, label, hint]) => (
            <label key={k} className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <span><span className="block text-sm font-medium">{label}</span><span className="text-xs text-muted-foreground">{hint}</span></span>
              <Switch checked={rel[k]} onCheckedChange={(c) => setRel({ ...rel, [k]: c })} />
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{link ? "Save" : "Link guardian"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VerifyGuardianDialog({ open, onOpenChange, orgId, guardian }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; guardian: Guardian | null;
}) {
  const refresh = useRefresh(orgId);
  const [status, setStatus] = useState<VerificationStatus>("verified");
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { if (open) { setStatus("verified"); setMethod(""); setNote(""); } }, [open]);
  if (!guardian) return null;

  async function submit() {
    const { error } = await supabase.rpc("set_guardian_verification", {
      p_guardian_id: guardian!.id, p_status: status, p_method: method || undefined, p_note: note || undefined,
    });
    if (error) return toast.error(errorMessage(error));
    toast.success(status === "verified" ? `${guardian!.full_name} verified` : "Verification updated");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Verify {guardian.full_name}</DialogTitle>
          <DialogDescription>Verified guardians see the resident's room, contact details and photo in their portal, and can approve leave from phase 5.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Result">
            <Select value={status} onValueChange={(s) => setStatus(s as VerificationStatus)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="verified">Verified</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
                <SelectItem value="unverified">Not verified (reset)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {status === "verified" && <Field label="How was this checked?" hint="For example: Aadhaar seen at the front desk; called on the registered phone."><Input value={method} onChange={(e) => setMethod(e.target.value)} /></Field>}
          {status !== "unverified" && <Field label={status === "rejected" ? "Reason" : "Note"}><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Portal invitation link
// ---------------------------------------------------------------------
export function PortalInviteDialog({ open, onOpenChange, orgId, target }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string;
  target: { kind: "resident" | "guardian"; id: string; name: string; email: string | null } | null;
}) {
  const refresh = useRefresh(orgId);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setEmail(target?.email ?? ""); setLink(null); } }, [open, target]);
  if (!target) return null;

  async function create() {
    setBusy(true);
    const { data, error } = target!.kind === "resident"
      ? await supabase.rpc("invite_resident_portal", { p_resident_id: target!.id, p_email: email || undefined })
      : await supabase.rpc("invite_guardian_portal", { p_guardian_id: target!.id, p_email: email || undefined });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    setLink(inviteUrl((data as { token: string }).token));
    refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite {target.name} to the {target.kind} portal</DialogTitle>
          <DialogDescription>
            They sign up or sign in with this email and open the link. It works once and expires in 7 days.
            {target.kind === "guardian" && " They'll see only names until you verify them."}
          </DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="space-y-2">
            <Label htmlFor="invite-link">Send this link to {email}</Label>
            <div className="flex gap-2">
              <Input id="invite-link" readOnly value={link} onFocus={(e) => e.target.select()} />
              <Button variant="outline" size="icon" aria-label="Copy link" onClick={() => { navigator.clipboard.writeText(link); toast.success("Link copied"); }}><Copy className="size-4" /></Button>
            </div>
            <p className="text-xs text-muted-foreground">Email delivery isn't set up yet, so share the link yourself (WhatsApp, SMS or email).</p>
          </div>
        ) : (
          <Field label="Email" hint="Changing a guardian's email resets their verification."><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        )}
        <DialogFooter>
          {link ? <Button onClick={() => onOpenChange(false)}>Done</Button> : <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={create} disabled={busy || !email.trim()}>Create invite link</Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------
export function DocumentUploadDialog({ open, onOpenChange, resident }: { open: boolean; onOpenChange: (o: boolean) => void; resident: Resident }) {
  const refresh = useRefresh(resident.organization_id);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<DocType>("id_proof");
  const [title, setTitle] = useState("");
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setFile(null); setDocType("id_proof"); setTitle(""); setExpires(""); } }, [open]);

  function pick(f?: File) {
    if (!f) return;
    const err = checkFile(f, "document");
    if (err) return toast.error(err);
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }
  async function submit() {
    if (!file) return toast.error("Choose a file");
    setBusy(true);
    try {
      await uploadResidentDocument(resident.organization_id, resident.id, file, { doc_type: docType, title, expires_on: expires || null });
      toast.success("Document uploaded");
      refresh();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Upload document</DialogTitle><DialogDescription>PDF or image, up to 10 MB. Stored privately.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
          <Button variant="outline" className="w-full" onClick={() => input.current?.click()}><FileUp className="size-4" />{file ? file.name : "Choose file"}</Button>
          <Field label="Type">
            <Select value={docType} onValueChange={(t) => setDocType(t as DocType)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{DOC_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Expires on" hint="Optional. For IDs and verifications that lapse."><Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !file}>{busy ? "Uploading…" : "Upload"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Agreements
// ---------------------------------------------------------------------
const agreementSchema = z.object({
  start_date: z.string().min(1, "Required"),
  end_date: z.string(),
  monthly_rent: z.string().min(1, "Required").refine(optionalNumberString({ min: 0 }), "Enter an amount"),
  security_deposit: z.string().refine(optionalNumberString({ min: 0 }), "Enter an amount"),
  notice_period_days: z.string().refine(optionalNumberString({ min: 0, max: 365, integer: true }), "0–365"),
  lock_in_months: z.string().refine(optionalNumberString({ min: 0, max: 60, integer: true }), "0–60"),
  terms: z.string().max(10000),
  signed: z.boolean(),
  signed_on: z.string(),
}).refine((v) => !v.end_date || v.end_date >= v.start_date, { path: ["end_date"], message: "After the start date" })
  .refine((v) => !v.signed || (v.signed_on && v.signed_on <= today()), { path: ["signed_on"], message: "Enter the signing date" });
type AgreementValues = z.infer<typeof agreementSchema>;

/** Create a new agreement, or edit / sign a draft. */
export function AgreementDialog({ open, onOpenChange, resident, agreement, defaults }: {
  open: boolean; onOpenChange: (o: boolean) => void; resident: Resident; agreement?: Agreement | null;
  defaults: { allocation_id: string | null; hostel_id: string; monthly_rent: number | null; security_deposit: number | null };
}) {
  const refresh = useRefresh(resident.organization_id);
  const form = useForm<AgreementValues>({ resolver: zodResolver(agreementSchema) });
  useEffect(() => {
    if (!open) return;
    const a = agreement;
    form.reset({
      start_date: a?.start_date ?? today(), end_date: a?.end_date ?? "",
      monthly_rent: String(a?.monthly_rent ?? defaults.monthly_rent ?? ""), security_deposit: String(a?.security_deposit ?? defaults.security_deposit ?? 0),
      notice_period_days: String(a?.notice_period_days ?? 30), lock_in_months: String(a?.lock_in_months ?? 0),
      terms: a?.terms ?? DEFAULT_TERMS, signed: false, signed_on: today(),
    });
  }, [open, agreement, defaults.monthly_rent, defaults.security_deposit, form]);
  const signed = form.watch("signed");

  async function submit(v: AgreementValues) {
    const row = {
      start_date: v.start_date, end_date: v.end_date || null, monthly_rent: Number(v.monthly_rent),
      security_deposit: toNumberOrNull(v.security_deposit) ?? 0, notice_period_days: toNumberOrNull(v.notice_period_days) ?? 30,
      lock_in_months: toNumberOrNull(v.lock_in_months) ?? 0, terms: v.terms,
      ...(v.signed ? { status: "active" as const, signed_on: v.signed_on } : {}),
    };
    const { error } = agreement
      ? await supabase.from("resident_agreements").update(row).eq("id", agreement.id)
      : await supabase.from("resident_agreements").insert({
        ...row, organization_id: resident.organization_id, resident_id: resident.id,
        hostel_id: defaults.hostel_id, allocation_id: defaults.allocation_id, status: row.status ?? "draft",
      });
    if (error) {
      return toast.error(/resident_agreements_one_active/.test(error.message)
        ? "This resident already has an active agreement. End it before activating another." : errorMessage(error));
    }
    toast.success(v.signed ? "Agreement is now active" : agreement ? "Draft saved" : "Draft agreement created");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{agreement ? `Edit draft ${agreement.agreement_number}` : "New agreement"}</DialogTitle>
          <DialogDescription>Only drafts can be edited. Once signed, an agreement's terms are locked; create a new one to change them.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form id="agreement-form" onSubmit={form.handleSubmit(submit)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="start_date" label="Start date" type="date" />
              <TextField control={form.control} name="end_date" label="End date" type="date" description="Empty for open-ended." />
              <TextField control={form.control} name="monthly_rent" label="Monthly rent (₹)" inputMode="decimal" />
              <TextField control={form.control} name="security_deposit" label="Security deposit (₹)" inputMode="decimal" />
              <TextField control={form.control} name="notice_period_days" label="Notice period (days)" inputMode="numeric" />
              <TextField control={form.control} name="lock_in_months" label="Lock-in (months)" inputMode="numeric" />
            </div>
            <TextareaField control={form.control} name="terms" label="Terms" rows={7} />
            <SwitchField control={form.control} name="signed" label="Signed by both parties" description="Makes the agreement active. Upload the signed copy under Documents." />
            {signed && <TextField control={form.control} name="signed_on" label="Signed on" type="date" className="max-w-xs" />}
          </form>
        </Form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="agreement-form" disabled={form.formState.isSubmitting}>{signed ? "Save and activate" : "Save draft"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const agreementPeriod = (a: Pick<Agreement, "start_date" | "end_date">) => `${fmtDate(a.start_date)} – ${a.end_date ? fmtDate(a.end_date) : "open-ended"}`;
