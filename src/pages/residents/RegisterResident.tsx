import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, FileUp, ImagePlus, Loader2, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/PageHeader";
import { SelectField, SwitchField, TextField, TextareaField, optionalNumberString, toNumberOrNull } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { fmtDate, fmtMoney, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BLOOD_GROUPS, DEFAULT_TERMS, DOC_TYPES, GENDERS, ID_TYPES, OCCUPATIONS, PHONE_RE, RELATIONSHIPS,
  docTypeLabel, genderLabel, idTypeLabel, maskIdNumber, occupationLabel, type DocType,
} from "@/lib/resident-types";
import { checkFile, uploadResidentDocument, uploadResidentPhoto } from "@/hooks/use-resident-data";
import { bedName, useAvailableBeds } from "@/hooks/use-allocation-data";
import { useWorkingBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";

const opt = z.string().trim().max(200).optional();
const phone = z.string().trim().regex(PHONE_RE, "Enter a valid phone number");
const optPhone = phone.or(z.literal("")).optional();
const today = new Date().toISOString().slice(0, 10);

const schema = z.object({
  full_name: z.string().trim().min(2, "At least 2 characters").max(120),
  phone,
  email: z.string().trim().email("Enter a valid email").or(z.literal("")).optional(),
  gender: z.string().optional(),
  date_of_birth: z.string().optional().refine((s) => !s || (s >= "1900-01-01" && s < today), "Enter a past date"),
  blood_group: z.string().optional(),
  address_line: opt, city: opt, state: opt,
  pin_code: z.string().trim().regex(/^\d{6}$/, "PIN code has 6 digits").or(z.literal("")).optional(),
  id_type: z.string().optional(),
  id_number: z.string().trim().max(30).optional().refine((s) => !s || s.replace(/[^A-Za-z0-9]/g, "").length >= 4, "Too short"),
  occupation: z.string().optional(),
  institution_name: opt,
  course_or_designation: opt,
  medical_notes: z.string().trim().max(1000).optional(),
  add_guardian: z.boolean(),
  guardian_name: z.string().trim().max(120).optional(),
  guardian_phone: optPhone,
  guardian_email: z.string().trim().email("Enter a valid email").or(z.literal("")).optional(),
  guardian_relationship: z.string().optional(),
  guardian_alerts: z.boolean(),
  ec_name: z.string().trim().max(120).optional(),
  ec_relationship: opt,
  ec_phone: optPhone,
  hostel_id: z.string().min(1, "Choose a branch"),
  bed_id: z.string().optional(),
  start_date: z.string().min(1, "Choose a date"),
  monthly_rent: z.string().optional().refine(optionalNumberString({ min: 0, max: 10_000_000 }), "Enter an amount"),
  security_deposit: z.string().optional().refine(optionalNumberString({ min: 0, max: 10_000_000 }), "Enter an amount"),
  make_agreement: z.boolean(),
  notice_period_days: z.string().refine(optionalNumberString({ min: 0, max: 365, integer: true }), "0–365 days"),
  lock_in_months: z.string().refine(optionalNumberString({ min: 0, max: 60, integer: true }), "0–60 months"),
  end_date: z.string().optional(),
  terms: z.string().max(10000).optional(),
  signed: z.boolean(),
  signed_on: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.add_guardian) {
    if (!v.guardian_name || v.guardian_name.length < 2) ctx.addIssue({ code: "custom", path: ["guardian_name"], message: "Enter the guardian's name" });
    if (!v.guardian_phone) ctx.addIssue({ code: "custom", path: ["guardian_phone"], message: "Enter the guardian's phone" });
    if (!v.guardian_relationship) ctx.addIssue({ code: "custom", path: ["guardian_relationship"], message: "Choose a relationship" });
  }
  if ((v.ec_name && !v.ec_phone) || (!v.ec_name && v.ec_phone)) {
    ctx.addIssue({ code: "custom", path: [v.ec_name ? "ec_phone" : "ec_name"], message: "Enter both name and phone" });
  }
  if (v.id_number && !v.id_type) ctx.addIssue({ code: "custom", path: ["id_type"], message: "Choose the ID type" });
  if (v.make_agreement) {
    if (!v.bed_id && !v.monthly_rent) ctx.addIssue({ code: "custom", path: ["monthly_rent"], message: "Enter the rent for the agreement" });
    if (v.end_date && v.end_date < v.start_date) ctx.addIssue({ code: "custom", path: ["end_date"], message: "After the start date" });
    if (v.signed && (!v.signed_on || v.signed_on > today)) ctx.addIssue({ code: "custom", path: ["signed_on"], message: "Enter the signing date (not in the future)" });
  }
});
type Values = z.infer<typeof schema>;

interface PendingDoc { key: string; file: File; doc_type: DocType; title: string; expires_on: string }

const STEPS: { title: string; description: string; fields: FieldPath<Values>[] }[] = [
  { title: "Personal", description: "Name, contact and address", fields: ["full_name", "phone", "email", "gender", "date_of_birth", "blood_group", "address_line", "city", "state", "pin_code"] },
  { title: "Identity & work", description: "ID, college or company", fields: ["id_type", "id_number", "occupation", "institution_name", "course_or_designation", "medical_notes"] },
  { title: "Guardian", description: "Guardian and emergency contact", fields: ["guardian_name", "guardian_phone", "guardian_email", "guardian_relationship", "ec_name", "ec_relationship", "ec_phone"] },
  { title: "Room & rent", description: "Branch, bed, rent and deposit", fields: ["hostel_id", "bed_id", "start_date", "monthly_rent", "security_deposit"] },
  { title: "Documents & agreement", description: "Uploads and rental agreement", fields: ["notice_period_days", "lock_in_months", "end_date", "terms", "signed_on"] },
  { title: "Review", description: "Check and register", fields: [] },
];

export default function RegisterResident() {
  const org = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hostels, working } = useWorkingBranch();
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [docs, setDocs] = useState<PendingDoc[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    // Validate when "Next" is pressed, not on blur: a message appearing on
    // blur shifts the layout and the "Next" click would miss the button.
    reValidateMode: "onChange",
    defaultValues: {
      full_name: "", phone: "", email: "", gender: "", date_of_birth: "", blood_group: "", address_line: "", city: "", state: "", pin_code: "",
      id_type: "", id_number: "", occupation: "", institution_name: "", course_or_designation: "", medical_notes: "",
      add_guardian: true, guardian_name: "", guardian_phone: "", guardian_email: "", guardian_relationship: "", guardian_alerts: true,
      ec_name: "", ec_relationship: "", ec_phone: "",
      hostel_id: working?.id ?? "", bed_id: "", start_date: today, monthly_rent: "", security_deposit: "",
      make_agreement: true, notice_period_days: "30", lock_in_months: "0", end_date: "", terms: DEFAULT_TERMS, signed: false, signed_on: today,
    },
  });
  const v = useWatch({ control: form.control }) as Values;
  // Reading errors here subscribes this component to them, so every
  // invalid field on the step is shown after the first "Next".
  const stepHasErrors = STEPS[step].fields.some((f) => f in form.formState.errors);
  const beds = useAvailableBeds(org.id, v.hostel_id || null, !!v.hostel_id);
  const bed = beds.data?.find((b) => b.id === v.bed_id);

  useEffect(() => {
    if (!form.getValues("hostel_id") && working) form.setValue("hostel_id", working.id);
  }, [working, form]);

  // A chosen bed brings its room's rent and deposit as the starting point.
  useEffect(() => {
    if (!bed?.room) return;
    form.setValue("monthly_rent", String(bed.room.monthly_rent));
    form.setValue("security_deposit", String(bed.room.security_deposit));
  }, [bed, form]);

  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  function pickPhoto(f: File | undefined) {
    if (!f) return;
    const err = checkFile(f, "photo");
    if (err) return toast.error(err);
    setPhoto(f);
    setPhotoPreview(URL.createObjectURL(f));
  }
  function addDocs(files: FileList | null) {
    for (const f of Array.from(files ?? [])) {
      const err = checkFile(f, "document");
      if (err) { toast.error(`${f.name}: ${err}`); continue; }
      setDocs((d) => [...d, { key: crypto.randomUUID(), file: f, doc_type: d.length === 0 ? "id_proof" : "other", title: f.name.replace(/\.[^.]+$/, ""), expires_on: "" }]);
    }
    if (docInput.current) docInput.current.value = "";
  }

  async function next() {
    if (await form.trigger(STEPS[step].fields)) setStep((s) => s + 1);
  }

  async function submit(values: Values) {
    const n = (s?: string) => (s && s.trim() ? s.trim() : undefined);
    setSaving("Registering resident…");
    const { data, error } = await supabase.rpc("register_resident", {
      p_org: org.id,
      p_hostel_id: values.hostel_id,
      p_profile: {
        full_name: values.full_name, phone: values.phone, email: n(values.email), gender: n(values.gender),
        date_of_birth: n(values.date_of_birth), blood_group: n(values.blood_group), address_line: n(values.address_line),
        city: n(values.city), state: n(values.state), pin_code: n(values.pin_code), id_type: n(values.id_type),
        // Masked in the browser too; the full number never leaves this form.
        id_number: values.id_number ? maskIdNumber(values.id_number) : undefined,
        occupation: n(values.occupation), institution_name: n(values.institution_name),
        course_or_designation: n(values.course_or_designation), medical_notes: n(values.medical_notes),
        joined_on: values.start_date,
      },
      p_guardian: values.add_guardian ? {
        full_name: values.guardian_name, phone: values.guardian_phone, email: n(values.guardian_email),
        relationship: values.guardian_relationship, receives_alerts: values.guardian_alerts,
      } : undefined,
      p_emergency_contacts: values.ec_name ? [{ name: values.ec_name, relationship: n(values.ec_relationship), phone: values.ec_phone }] : [],
      p_bed_id: values.bed_id || undefined,
      p_start_date: values.start_date,
      p_monthly_rent: toNumberOrNull(values.monthly_rent) ?? undefined,
      p_security_deposit: toNumberOrNull(values.security_deposit) ?? undefined,
      p_agreement: values.make_agreement ? {
        notice_period_days: toNumberOrNull(values.notice_period_days) ?? 30,
        lock_in_months: toNumberOrNull(values.lock_in_months) ?? 0,
        end_date: n(values.end_date), terms: values.terms ?? "",
        signed_on: values.signed ? values.signed_on : undefined,
      } : undefined,
    });
    if (error) {
      setSaving(null);
      return toast.error(errorMessage(error));
    }
    const r = data as { resident_id: string; resident_code: string };

    // Files need the resident's id for their private folder, so they go up after registration.
    const failed: string[] = [];
    if (photo) {
      setSaving("Uploading photo…");
      try { await uploadResidentPhoto(org.id, r.resident_id, photo); } catch { failed.push("photo"); }
    }
    for (const [i, d] of docs.entries()) {
      setSaving(`Uploading document ${i + 1} of ${docs.length}…`);
      try { await uploadResidentDocument(org.id, r.resident_id, d.file, d); } catch { failed.push(d.title); }
    }
    await qc.invalidateQueries({ queryKey: ["org", org.id] });
    setSaving(null);
    toast.success(`${values.full_name} registered as ${r.resident_code}`);
    if (failed.length) toast.warning(`Couldn't upload: ${failed.join(", ")}. Add them from the profile.`);
    navigate(`/residents/${r.resident_id}`, { replace: true });
  }

  const hostelOptions = hostels.map((h) => ({ value: h.id, label: h.name }));
  const relOptions = RELATIONSHIPS.map((r) => ({ value: r, label: r }));
  const last = step === STEPS.length - 1;

  return (
    <>
      <PageHeader title="Register resident" description="Everything is saved together when you finish; nothing is stored until then."
        actions={<Button variant="outline" asChild><Link to="/residents"><ArrowLeft className="size-4" />Residents</Link></Button>} />

      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <ol className="flex gap-2 overflow-x-auto lg:flex-col">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button type="button" disabled={i > step} onClick={() => setStep(i)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  i === step ? "bg-primary/10 text-primary" : i < step ? "hover:bg-muted" : "text-muted-foreground")}>
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium",
                  i < step ? "border-primary bg-primary text-primary-foreground" : i === step ? "border-primary" : "")}>
                  {i < step ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className="whitespace-nowrap lg:whitespace-normal">
                  <span className="block font-medium">{s.title}</span>
                  <span className="hidden text-xs text-muted-foreground lg:block">{s.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} onKeyDown={(e) => { if (e.key === "Enter" && !last && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }}>
            <Card>
              <CardHeader>
                <CardTitle>{STEPS[step].title}</CardTitle>
                <CardDescription>{STEPS[step].description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {step === 0 && (
                  <>
                    <div className="flex items-center gap-4">
                      <Avatar className="size-16">
                        {photoPreview && <AvatarImage src={photoPreview} alt="" className="object-cover" />}
                        <AvatarFallback>{initials(v.full_name, "+")}</AvatarFallback>
                      </Avatar>
                      <div className="space-y-1">
                        <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
                        <div className="flex gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => photoInput.current?.click()}><ImagePlus className="size-4" />{photo ? "Change photo" : "Add photo"}</Button>
                          {photo && <Button type="button" size="sm" variant="ghost" onClick={() => { setPhoto(null); setPhotoPreview(null); }}>Remove</Button>}
                        </div>
                        <p className="text-xs text-muted-foreground">JPEG, PNG or WebP up to 5 MB. Stored privately.</p>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField control={form.control} name="full_name" label="Full name *" autoFocus />
                      <TextField control={form.control} name="phone" label="Phone *" inputMode="tel" />
                      <TextField control={form.control} name="email" label="Email" type="email" description="Needed for the resident portal invite." />
                      <SelectField control={form.control} name="gender" label="Gender" options={GENDERS} />
                      <TextField control={form.control} name="date_of_birth" label="Date of birth" type="date" max={today} />
                      <SelectField control={form.control} name="blood_group" label="Blood group" options={BLOOD_GROUPS} />
                    </div>
                    <TextField control={form.control} name="address_line" label="Permanent address" />
                    <div className="grid gap-4 sm:grid-cols-3">
                      <TextField control={form.control} name="city" label="City" />
                      <TextField control={form.control} name="state" label="State" />
                      <TextField control={form.control} name="pin_code" label="PIN code" inputMode="numeric" />
                    </div>
                  </>
                )}

                {step === 1 && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <SelectField control={form.control} name="id_type" label="ID type" options={ID_TYPES} />
                      <TextField control={form.control} name="id_number" label="ID number" autoComplete="off"
                        description={v.id_number ? <>Stored as <span className="font-mono">{maskIdNumber(v.id_number)}</span>. Upload the ID itself in documents.</> : "Only the last 4 characters are stored."} />
                      <SelectField control={form.control} name="occupation" label="Occupation" options={OCCUPATIONS} />
                      <TextField control={form.control} name="institution_name" label={v.occupation === "working" ? "Company" : "College / institution"} />
                      <TextField control={form.control} name="course_or_designation" label={v.occupation === "working" ? "Designation" : "Course / year"} />
                    </div>
                    <TextareaField control={form.control} name="medical_notes" label="Medical notes" rows={3}
                      description="Allergies or conditions staff should know in an emergency." />
                  </>
                )}

                {step === 2 && (
                  <>
                    <SwitchField control={form.control} name="add_guardian" label="Add a guardian"
                      description="A guardian already on file with the same phone is linked instead of duplicated." />
                    {v.add_guardian && (
                      <div className="grid gap-4 sm:grid-cols-2">
                        <TextField control={form.control} name="guardian_name" label="Guardian name *" />
                        <SelectField control={form.control} name="guardian_relationship" label="Relationship *" options={relOptions} />
                        <TextField control={form.control} name="guardian_phone" label="Guardian phone *" inputMode="tel" />
                        <TextField control={form.control} name="guardian_email" label="Guardian email" type="email" />
                        <SwitchField control={form.control} name="guardian_alerts" label="Send alerts to this guardian" className="sm:col-span-2 flex items-center justify-between gap-4 rounded-lg border p-3"
                          description="Guardians see room and contact details only after staff verify them." />
                      </div>
                    )}
                    <div className="border-t pt-4">
                      <p className="mb-3 text-sm font-medium">Emergency contact</p>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <TextField control={form.control} name="ec_name" label="Name" />
                        <TextField control={form.control} name="ec_relationship" label="Relationship" />
                        <TextField control={form.control} name="ec_phone" label="Phone" inputMode="tel" />
                      </div>
                    </div>
                  </>
                )}

                {step === 3 && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <SelectField control={form.control} name="hostel_id" label="Branch *" options={hostelOptions} />
                      <TextField control={form.control} name="start_date" label="Move-in date *" type="date" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="bed">Bed</Label>
                      <Select value={v.bed_id || "none"} onValueChange={(x) => form.setValue("bed_id", x === "none" ? "" : x)}>
                        <SelectTrigger id="bed" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No bed yet (allocate later)</SelectItem>
                          {(beds.data ?? []).map((b) => (
                            <SelectItem key={b.id} value={b.id}>{bedName(b)} · {b.room?.floor?.name} · {fmtMoney(b.room?.monthly_rent)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        {beds.isLoading ? "Loading free beds…" : `${beds.data?.length ?? 0} free beds in this branch. The bed is locked when you register, so two people can't take it.`}
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <TextField control={form.control} name="monthly_rent" label="Monthly rent (₹)" inputMode="decimal"
                        description={bed ? "From the room; change it for this resident if needed." : undefined} />
                      <TextField control={form.control} name="security_deposit" label="Security deposit (₹)" inputMode="decimal" />
                    </div>
                  </>
                )}

                {step === 4 && (
                  <>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium">Documents</p>
                          <p className="text-xs text-muted-foreground">PDF or images up to 10 MB each. Private; opened only through short-lived links.</p>
                        </div>
                        <input ref={docInput} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => addDocs(e.target.files)} />
                        <Button type="button" size="sm" variant="outline" onClick={() => docInput.current?.click()}><FileUp className="size-4" />Add files</Button>
                      </div>
                      {docs.map((d) => (
                        <div key={d.key} className="grid items-end gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_180px_150px_auto]">
                          <div className="space-y-1">
                            <Label htmlFor={`t-${d.key}`} className="text-xs">Title · <span className="text-muted-foreground">{d.file.name}</span></Label>
                            <Input id={`t-${d.key}`} value={d.title} onChange={(e) => setDocs((all) => all.map((x) => x.key === d.key ? { ...x, title: e.target.value } : x))} />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Type</Label>
                            <Select value={d.doc_type} onValueChange={(t) => setDocs((all) => all.map((x) => x.key === d.key ? { ...x, doc_type: t as DocType } : x))}>
                              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                              <SelectContent>{DOC_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`e-${d.key}`} className="text-xs">Expires</Label>
                            <Input id={`e-${d.key}`} type="date" value={d.expires_on} onChange={(e) => setDocs((all) => all.map((x) => x.key === d.key ? { ...x, expires_on: e.target.value } : x))} />
                          </div>
                          <Button type="button" size="icon" variant="ghost" aria-label="Remove file" onClick={() => setDocs((all) => all.filter((x) => x.key !== d.key))}><Trash2 className="size-4" /></Button>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-4 border-t pt-4">
                      <SwitchField control={form.control} name="make_agreement" label="Create a rental agreement"
                        description="Uses the rent and deposit from the previous step. Print it from the profile." />
                      {v.make_agreement && (
                        <>
                          <div className="grid gap-4 sm:grid-cols-3">
                            <TextField control={form.control} name="notice_period_days" label="Notice period (days)" inputMode="numeric" />
                            <TextField control={form.control} name="lock_in_months" label="Lock-in (months)" inputMode="numeric" />
                            <TextField control={form.control} name="end_date" label="End date" type="date" description="Leave empty for open-ended." />
                          </div>
                          <TextareaField control={form.control} name="terms" label="Terms" rows={6} />
                          <SwitchField control={form.control} name="signed" label="Already signed"
                            description="Signed agreements become active. Unsigned ones are saved as drafts." />
                          {v.signed && <TextField control={form.control} name="signed_on" label="Signed on" type="date" max={today} className="max-w-xs" />}
                        </>
                      )}
                    </div>
                  </>
                )}

                {step === 5 && <Review v={v} bedLabel={bed ? bedName(bed) : null} hostel={hostels.find((h) => h.id === v.hostel_id)?.name} photo={!!photo} docs={docs} />}
              </CardContent>
            </Card>

            <div className="mt-4 flex justify-between gap-2">
              <Button type="button" variant="outline" disabled={step === 0 || !!saving} onClick={() => setStep((s) => s - 1)}><ArrowLeft className="size-4" />Back</Button>
              {last ? (
                <Button type="submit" disabled={!!saving}>
                  {saving ? <><Loader2 className="size-4 animate-spin" />{saving}</> : <><UserPlus className="size-4" />Register resident</>}
                </Button>
              ) : (
                <div className="flex items-center gap-3">
                  {stepHasErrors && <p className="text-sm text-destructive">Check the highlighted fields</p>}
                  <Button type="button" onClick={next}>Next<ArrowRight className="size-4" /></Button>
                </div>
              )}
            </div>
          </form>
        </Form>
      </div>
    </>
  );
}

function Review({ v, bedLabel, hostel, photo, docs }: { v: Values; bedLabel: string | null; hostel?: string; photo: boolean; docs: PendingDoc[] }) {
  const rows: [string, [string, React.ReactNode][]][] = [
    ["Personal", [
      ["Name", v.full_name], ["Phone", v.phone], ["Email", v.email || "—"], ["Gender", v.gender ? genderLabel(v.gender) : "—"],
      ["Date of birth", v.date_of_birth ? fmtDate(v.date_of_birth) : "—"], ["Blood group", v.blood_group || "—"],
      ["Address", [v.address_line, v.city, v.state, v.pin_code].filter(Boolean).join(", ") || "—"], ["Photo", photo ? "Added" : "None"],
    ]],
    ["Identity & work", [
      ["ID", v.id_type ? `${idTypeLabel(v.id_type)}${v.id_number ? ` · ${maskIdNumber(v.id_number)}` : ""}` : "—"],
      ["Occupation", v.occupation ? occupationLabel(v.occupation) : "—"],
      ["College / company", [v.institution_name, v.course_or_designation].filter(Boolean).join(" · ") || "—"],
    ]],
    ["Guardian & emergency", [
      ["Guardian", v.add_guardian ? `${v.guardian_name} (${v.guardian_relationship}) · ${v.guardian_phone}` : "None"],
      ["Emergency contact", v.ec_name ? `${v.ec_name}${v.ec_relationship ? ` (${v.ec_relationship})` : ""} · ${v.ec_phone}` : "None"],
    ]],
    ["Stay", [
      ["Branch", hostel ?? "—"], ["Bed", bedLabel ?? "No bed yet"], ["Move-in", fmtDate(v.start_date)],
      ["Rent", v.monthly_rent ? fmtMoney(Number(v.monthly_rent)) : "—"], ["Deposit", v.security_deposit ? fmtMoney(Number(v.security_deposit)) : "—"],
    ]],
    ["Documents & agreement", [
      ["Documents", docs.length ? docs.map((d) => `${d.title} (${docTypeLabel(d.doc_type)})`).join(", ") : "None"],
      ["Agreement", v.make_agreement ? (v.signed ? `Active, signed ${fmtDate(v.signed_on)}` : "Draft (unsigned)") : "None"],
    ]],
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rows.map(([title, items]) => (
        <div key={title} className="rounded-lg border p-4">
          <p className="mb-2 text-sm font-semibold">{title}</p>
          <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1.5 text-sm">
            {items.map(([k, val]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{val}</dd></div>)}
          </dl>
        </div>
      ))}
    </div>
  );
}
