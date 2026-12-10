import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft, BadgeCheck, BedDouble, CalendarDays, Camera, FileText, History, Mail, MoreHorizontal, Pencil, Phone, Plus,
  Printer, Repeat, Send, ShieldAlert, Trash2, Upload, UserRound, UsersRound, LogOut, Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, QueryError } from "@/components/common/States";
import { AllocateDialog, EndAllocationDialog, TransferDialog, type AllocationRef } from "@/components/allocation/AllocationDialogs";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { daysUntil, fmtDate, fmtDateTime, fmtMoney, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  VERIFICATION, docTypeLabel, genderLabel, idTypeLabel, occupationLabel, type Agreement, type Guardian,
} from "@/lib/resident-types";
import { checkFile, openSignedFile, RESIDENT_BUCKET, uploadResidentPhoto, useSignedUrl } from "@/hooks/use-resident-data";
import { useRefreshAllocations } from "@/hooks/use-allocation-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { ResidentFinanceTab } from "@/pages/finance/ResidentFinanceTab";
import { ResidentAttendanceTab } from "./ResidentAttendanceTab";
import { ResidentComplianceTab } from "./ResidentComplianceTab";
import {
  AgreementDialog, DocumentUploadDialog, EditResidentDialog, EmergencyContactDialog, GuardianDialog, PortalInviteDialog,
  StatusDialog, VerifyGuardianDialog, agreementPeriod, type EmergencyContact, type GuardianLink,
} from "./ResidentDialogs";

export default function ResidentProfile() {
  const { id } = useParams<{ id: string }>();
  const org = useOrg();
  const { can } = useWorkspace();
  const { hostels } = useBranch();
  const refresh = useRefreshAllocations(org.id);
  const photoInput = useRef<HTMLInputElement>(null);

  const canManage = can("residents.manage");
  const canGuardians = can("guardians.manage");
  const canDocs = can("documents.view");
  const canAlloc = can("allocations.manage");
  const canFinance = can("finance.view");
  const canAttendance = can("attendance.view") || can("leave.approve");
  const canCompliance = can("violations.view") || can("discipline.manage");

  const [dialog, setDialog] = useState<null | "edit" | "status" | "upload" | "allocate" | "end" | "transfer">(null);
  const [contact, setContact] = useState<EmergencyContact | null | undefined>(undefined);
  const [guardianLink, setGuardianLink] = useState<GuardianLink | null | undefined>(undefined);
  const [verify, setVerify] = useState<Guardian | null>(null);
  const [invite, setInvite] = useState<{ kind: "resident" | "guardian"; id: string; name: string; email: string | null } | null>(null);
  const [agreement, setAgreement] = useState<Agreement | null | undefined>(undefined);

  const key = ["org", org.id, "resident", id];
  const resident = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase.from("residents").select("*").eq("id", id!).maybeSingle()),
  });
  const r = resident.data;
  const rel = useQuery({
    queryKey: [...key, "related"],
    enabled: !!r,
    queryFn: async () => {
      const [allocs, links, contacts, agreements, statusHist, transfers] = await Promise.all([
        supabase.from("bed_allocations").select("id, status, start_date, end_date, end_reason, monthly_rent, security_deposit, hostel_id, bed:beds(label, room:rooms(room_number, floor:floors(name)))")
          .eq("resident_id", id!).order("start_date", { ascending: false }),
        supabase.from("resident_guardians").select("relationship, is_primary, can_approve_leave, receives_alerts, guardian:guardians(*)").eq("resident_id", id!),
        supabase.from("resident_emergency_contacts").select("id, name, relationship, phone, alt_phone").eq("resident_id", id!).order("created_at"),
        supabase.from("resident_agreements").select("*").eq("resident_id", id!).order("created_at", { ascending: false }),
        supabase.from("resident_status_history").select("id, from_status, to_status, reason, changed_at").eq("resident_id", id!).order("changed_at", { ascending: false }),
        supabase.from("resident_transfers").select("id, from_hostel_id, to_hostel_id, transfer_date, reason, created_at").eq("resident_id", id!).order("created_at", { ascending: false }),
      ]);
      return {
        allocations: unwrap(allocs), links: unwrap(links) as unknown as GuardianLink[], contacts: unwrap(contacts),
        agreements: unwrap(agreements), statusHistory: unwrap(statusHist), transfers: unwrap(transfers),
      };
    },
  });
  const docs = useQuery({
    queryKey: [...key, "documents"],
    enabled: !!r && canDocs,
    queryFn: async () => unwrap(await supabase.from("resident_documents").select("*").eq("resident_id", id!).order("created_at", { ascending: false })),
  });
  const portal = useQuery({
    queryKey: [...key, "portal"],
    enabled: !!r,
    queryFn: async () => unwrap(await supabase.rpc("get_portal_access", { p_resident_id: id! })) as unknown as {
      resident: { linked: boolean; invitation: { email: string; expires_at: string } | null };
      guardians: { guardian_id: string; linked: boolean; invitation: { email: string; expires_at: string } | null }[];
    },
  });
  const photoUrl = useSignedUrl(r?.photo_path);

  if (resident.isLoading) return <div className="space-y-4"><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (resident.error) return <QueryError error={resident.error} />;
  if (!r) return <EmptyState icon={UserRound} title="Resident not found" description="They may be in a branch you don't have access to." action={<Button variant="outline" asChild><Link to="/residents">Back to residents</Link></Button>} />;

  const d = rel.data;
  const current = d?.allocations.find((a) => a.status === "active");
  const hostelName = (hid: string) => hostels.find((h) => h.id === hid)?.name ?? "Branch";
  const allocRef: AllocationRef | null = current ? {
    id: current.id, start_date: current.start_date, resident_name: r.full_name, bed_label: current.bed?.label ?? "?", room_number: current.bed?.room?.room_number ?? "?",
  } : null;
  const guardianPortal = (gid: string) => portal.data?.guardians.find((g) => g.guardian_id === gid);
  const left = r.status === "left";

  async function changePhoto(f?: File) {
    if (!f) return;
    const err = checkFile(f, "photo");
    if (err) return toast.error(err);
    try {
      await uploadResidentPhoto(org.id, r!.id, f, r!.photo_path);
      toast.success("Photo updated");
      refresh();
    } catch (e) { toast.error(errorMessage(e)); }
  }
  async function unlink(g: Guardian) {
    const { error } = await supabase.rpc("unlink_guardian", { p_resident_id: r!.id, p_guardian_id: g.id });
    if (error) return toast.error(errorMessage(error));
    toast.success(`${g.full_name} unlinked`);
    refresh();
  }
  async function deleteContact(cid: string) {
    const { error } = await supabase.from("resident_emergency_contacts").delete().eq("id", cid);
    if (error) return toast.error(errorMessage(error));
    refresh();
  }
  async function setDocVerified(docId: string, verified: boolean) {
    const { error } = await supabase.from("resident_documents").update({ verified_at: verified ? new Date().toISOString() : null }).eq("id", docId);
    if (error) return toast.error(errorMessage(error));
    toast.success(verified ? "Marked verified" : "Verification removed");
    refresh();
  }
  async function deleteDoc(docId: string, path: string) {
    const { error } = await supabase.from("resident_documents").delete().eq("id", docId);
    if (error) return toast.error(errorMessage(error));
    await supabase.storage.from(RESIDENT_BUCKET).remove([path]);
    toast.success("Document deleted");
    refresh();
  }
  async function closeAgreement(a: Agreement, status: "ended" | "cancelled") {
    const { error } = await supabase.from("resident_agreements")
      .update({ status, ...(status === "ended" ? { end_date: a.end_date && a.end_date < new Date().toISOString().slice(0, 10) ? a.end_date : new Date().toISOString().slice(0, 10) } : {}) })
      .eq("id", a.id);
    if (error) return toast.error(errorMessage(error));
    toast.success(status === "ended" ? "Agreement ended" : "Draft cancelled");
    refresh();
  }

  const info = (label: string, value: React.ReactNode) => (
    <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 text-sm break-words">{value || "—"}</dd></div>
  );

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-3 -ml-2" asChild><Link to="/residents"><ArrowLeft className="size-4" />Residents</Link></Button>

      <Card className="mb-6">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative w-fit">
            <Avatar className="size-20">
              {photoUrl.data && <AvatarImage src={photoUrl.data} alt="" className="object-cover" />}
              <AvatarFallback className="text-lg">{initials(r.full_name)}</AvatarFallback>
            </Avatar>
            {canManage && !left && (
              <>
                <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => changePhoto(e.target.files?.[0])} />
                <Button size="icon" variant="secondary" aria-label="Change photo" className="absolute -right-1 -bottom-1 size-7 rounded-full shadow" onClick={() => photoInput.current?.click()}><Camera className="size-3.5" /></Button>
              </>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{r.full_name}</h1>
              <StatusBadge status={r.status} />
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">{r.resident_code}</p>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1.5"><BedDouble className="size-4" />{hostelName(r.hostel_id)}{current ? ` · Room ${current.bed?.room?.room_number}, bed ${current.bed?.label}` : " · no bed"}</span>
              {r.phone && <a href={`tel:${r.phone}`} className="flex items-center gap-1.5 hover:text-foreground"><Phone className="size-4" />{r.phone}</a>}
              {r.email && <a href={`mailto:${r.email}`} className="flex items-center gap-1.5 hover:text-foreground"><Mail className="size-4" />{r.email}</a>}
              <span className="flex items-center gap-1.5"><CalendarDays className="size-4" />Joined {fmtDate(r.joined_on)}{left && ` · left ${fmtDate(r.left_on)}`}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && <Button variant="outline" onClick={() => setDialog("edit")}><Pencil className="size-4" />Edit</Button>}
            {canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setDialog("status")}><History className="size-4" />Change status</DropdownMenuItem>
                  {!left && !r.user_id && <DropdownMenuItem onSelect={() => setInvite({ kind: "resident", id: r.id, name: r.full_name, email: r.email })}><Send className="size-4" />Invite to resident portal</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="overview">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="stay">Stay & agreements</TabsTrigger>
          <TabsTrigger value="guardians">Guardians <Badge variant="secondary" className="ml-1.5">{d?.links.length ?? 0}</Badge></TabsTrigger>
          {canDocs && <TabsTrigger value="documents">Documents <Badge variant="secondary" className="ml-1.5">{docs.data?.length ?? 0}</Badge></TabsTrigger>}
          {canFinance && <TabsTrigger value="finance">Finance</TabsTrigger>}
          {canAttendance && <TabsTrigger value="attendance">Attendance & Leave</TabsTrigger>}
          {canCompliance && <TabsTrigger value="compliance">Compliance</TabsTrigger>}
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Personal details</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-3">
                {info("Gender", r.gender && genderLabel(r.gender))}
                {info("Date of birth", r.date_of_birth && fmtDate(r.date_of_birth))}
                {info("Blood group", r.blood_group)}
                {info("ID", r.id_type && <>{idTypeLabel(r.id_type)} <span className="font-mono">{r.id_number_masked}</span></>)}
                {info("Occupation", r.occupation && occupationLabel(r.occupation))}
                {info(r.occupation === "working" ? "Company" : "College / institution", [r.institution_name, r.course_or_designation].filter(Boolean).join(" · "))}
                <div className="sm:col-span-3">{info("Permanent address", [r.address_line, r.city, r.state, r.pin_code].filter(Boolean).join(", "))}</div>
                {r.medical_notes && <div className="sm:col-span-3">{info("Medical notes", <span className="flex gap-1.5"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-orange-600" />{r.medical_notes}</span>)}</div>}
                {r.notes && <div className="sm:col-span-3">{info("Staff notes", r.notes)}</div>}
              </dl>
            </CardContent>
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Emergency contacts</CardTitle>
                {canManage && <Button size="sm" variant="outline" onClick={() => setContact(null)}><Plus className="size-4" />Add</Button>}
              </CardHeader>
              <CardContent className="space-y-3">
                {(d?.contacts ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None added.</p> : d!.contacts.map((c) => (
                  <div key={c.id} className="flex items-start justify-between gap-2 rounded-lg border p-3">
                    <div className="text-sm">
                      <p className="font-medium">{c.name}{c.relationship && <span className="font-normal text-muted-foreground"> · {c.relationship}</span>}</p>
                      <a href={`tel:${c.phone}`} className="text-muted-foreground hover:text-foreground">{c.phone}</a>{c.alt_phone && <span className="text-muted-foreground"> · {c.alt_phone}</span>}
                    </div>
                    {canManage && (
                      <div className="flex">
                        <Button size="icon" variant="ghost" className="size-7" aria-label="Edit contact" onClick={() => setContact(c)}><Pencil className="size-3.5" /></Button>
                        <ConfirmDialog title="Remove this contact?" description={c.name} destructive confirmLabel="Remove" onConfirm={() => deleteContact(c.id)}
                          trigger={<Button size="icon" variant="ghost" className="size-7" aria-label="Remove contact"><Trash2 className="size-3.5" /></Button>} />
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Resident portal</CardTitle></CardHeader>
              <CardContent className="text-sm">
                {r.user_id ? <p className="flex items-center gap-2 text-green-700"><BadgeCheck className="size-4" />Account linked</p>
                  : portal.data?.resident.invitation ? <p className="text-muted-foreground">Invited {portal.data.resident.invitation.email}; link expires {fmtDate(portal.data.resident.invitation.expires_at)}.</p>
                  : <p className="text-muted-foreground">Not invited yet.</p>}
                {canManage && !left && !r.user_id && (
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => setInvite({ kind: "resident", id: r.id, name: r.full_name, email: r.email })}>
                    <Send className="size-4" />{portal.data?.resident.invitation ? "New invite link" : "Invite"}
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="stay" className="space-y-6">
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-3">
              <div><CardTitle>Current bed</CardTitle><CardDescription>{current ? `Since ${fmtDate(current.start_date)}` : left ? "Moved out" : "No bed allocated"}</CardDescription></div>
              {canAlloc && !left && (current ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDialog("transfer")}><Repeat className="size-4" />Transfer</Button>
                  <Button size="sm" variant="outline" onClick={() => setDialog("end")}><LogOut className="size-4" />Move out</Button>
                </div>
              ) : r.status === "active" && <Button size="sm" onClick={() => setDialog("allocate")}><BedDouble className="size-4" />Allocate bed</Button>)}
            </CardHeader>
            {current && (
              <CardContent>
                <dl className="grid gap-4 sm:grid-cols-4">
                  {info("Branch", hostelName(current.hostel_id))}
                  {info("Room / bed", `Room ${current.bed?.room?.room_number} · Bed ${current.bed?.label}`)}
                  {info("Monthly rent", fmtMoney(current.monthly_rent))}
                  {info("Security deposit", fmtMoney(current.security_deposit))}
                </dl>
              </CardContent>
            )}
          </Card>

          <Card className="py-0">
            <CardHeader className="flex-row items-center justify-between pt-6">
              <div><CardTitle>Agreements</CardTitle><CardDescription>One active agreement at a time. Signed terms are locked.</CardDescription></div>
              {canManage && !left && <Button size="sm" variant="outline" onClick={() => setAgreement(null)}><Plus className="size-4" />New agreement</Button>}
            </CardHeader>
            <CardContent className="p-0">
              {(d?.agreements ?? []).length === 0 ? <div className="p-4"><EmptyState icon={FileText} title="No agreements" /></div> : (
                <Table>
                  <TableHeader><TableRow><TableHead className="pl-6">Number</TableHead><TableHead>Period</TableHead><TableHead className="text-right">Rent</TableHead><TableHead className="text-right">Deposit</TableHead><TableHead>Signed</TableHead><TableHead>Status</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
                  <TableBody>
                    {d!.agreements.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="pl-6 font-mono text-sm">{a.agreement_number}</TableCell>
                        <TableCell className="text-sm">{agreementPeriod(a)}</TableCell>
                        <TableCell className="text-right text-sm">{fmtMoney(a.monthly_rent)}</TableCell>
                        <TableCell className="text-right text-sm">{fmtMoney(a.security_deposit)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{a.signed_on ? fmtDate(a.signed_on) : "—"}</TableCell>
                        <TableCell><StatusBadge status={a.status} /></TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label="Agreement actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem asChild><Link to={`/residents/${r.id}/agreements/${a.id}/print`} target="_blank"><Printer className="size-4" />Print</Link></DropdownMenuItem>
                              {canManage && a.status === "draft" && <DropdownMenuItem onSelect={() => setAgreement(a)}><Pencil className="size-4" />Edit or sign</DropdownMenuItem>}
                              {canManage && a.status === "draft" && <DropdownMenuItem onSelect={() => closeAgreement(a, "cancelled")}><Trash2 className="size-4" />Cancel draft</DropdownMenuItem>}
                              {canManage && a.status === "active" && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => closeAgreement(a, "ended")} className="text-destructive"><LogOut className="size-4" />End agreement</DropdownMenuItem></>}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="guardians">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Guardians see this resident's room, contact details and photo only after staff verify them.</p>
            {canGuardians && !left && <Button size="sm" onClick={() => setGuardianLink(null)}><Plus className="size-4" />Add guardian</Button>}
          </div>
          {(d?.links ?? []).length === 0 ? <EmptyState icon={UsersRound} title="No guardians linked" /> : (
            <div className="grid gap-4 md:grid-cols-2">
              {d!.links.map((l) => {
                const g = l.guardian;
                const v = VERIFICATION[g.verification_status];
                const p = guardianPortal(g.id);
                return (
                  <Card key={g.id}>
                    <CardHeader className="flex-row items-start justify-between gap-2">
                      <div>
                        <CardTitle className="flex flex-wrap items-center gap-2">{g.full_name}
                          {l.is_primary && <Badge variant="secondary">Primary</Badge>}
                          <Badge variant="outline" className={v.className}>{v.label}</Badge>
                        </CardTitle>
                        <CardDescription>{l.relationship}{g.occupation && ` · ${g.occupation}`}</CardDescription>
                      </div>
                      {canGuardians && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label="Guardian actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setGuardianLink(l)}><Pencil className="size-4" />Edit</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setVerify(g)}><BadgeCheck className="size-4" />Verification</DropdownMenuItem>
                            {!g.user_id && g.verification_status !== "rejected" && <DropdownMenuItem onSelect={() => setInvite({ kind: "guardian", id: g.id, name: g.full_name, email: g.email })}><Send className="size-4" />Invite to guardian portal</DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive" onSelect={() => unlink(g)}><Trash2 className="size-4" />Unlink</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                      <p className="flex items-center gap-2"><Phone className="size-4 text-muted-foreground" /><a href={`tel:${g.phone}`} className="hover:underline">{g.phone}</a></p>
                      {g.email && <p className="flex items-center gap-2"><Mail className="size-4 text-muted-foreground" />{g.email}</p>}
                      {g.verification_status === "verified" && <p className="text-xs text-muted-foreground">Verified {fmtDate(g.verified_at)}{g.verification_method && ` · ${g.verification_method}`}</p>}
                      {g.verification_status === "rejected" && g.verification_note && <p className="text-xs text-destructive">Rejected: {g.verification_note}</p>}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {l.receives_alerts && <Badge variant="outline">Alerts</Badge>}
                        {l.can_approve_leave && <Badge variant="outline">Leave approval</Badge>}
                        <Badge variant="outline">{g.user_id ? "Portal linked" : p?.invitation ? "Portal invited" : "No portal"}</Badge>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {canDocs && (
          <TabsContent value="documents">
            <Card className="py-0">
              <CardHeader className="flex-row items-center justify-between pt-6">
                <div><CardTitle>Documents</CardTitle><CardDescription>Private files; each opens through a link that expires in 5 minutes.</CardDescription></div>
                {canManage && !left && <Button size="sm" onClick={() => setDialog("upload")}><Upload className="size-4" />Upload</Button>}
              </CardHeader>
              <CardContent className="p-0">
                {docs.error ? <div className="p-4"><QueryError error={docs.error} /></div> : (docs.data ?? []).length === 0 ? <div className="p-4"><EmptyState icon={FileText} title="No documents" /></div> : (
                  <Table>
                    <TableHeader><TableRow><TableHead className="pl-6">Document</TableHead><TableHead>Type</TableHead><TableHead>Expires</TableHead><TableHead>Verified</TableHead><TableHead>Uploaded</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
                    <TableBody>
                      {docs.data!.map((doc) => {
                        const days = doc.expires_on ? daysUntil(doc.expires_on) : null;
                        return (
                          <TableRow key={doc.id}>
                            <TableCell className="pl-6">
                              <button type="button" className="text-left font-medium hover:underline" onClick={() => openSignedFile(doc.storage_path).catch((e) => toast.error(errorMessage(e)))}>{doc.title}</button>
                              {doc.file_name && <div className="text-xs text-muted-foreground">{doc.file_name}</div>}
                            </TableCell>
                            <TableCell className="text-sm">{docTypeLabel(doc.doc_type)}</TableCell>
                            <TableCell className={cn("text-sm", days !== null && days < 0 ? "text-destructive" : days !== null && days <= 30 ? "text-orange-600" : "")}>
                              {doc.expires_on ? `${fmtDate(doc.expires_on)}${days !== null && days < 0 ? " (expired)" : ""}` : "—"}
                            </TableCell>
                            <TableCell className="text-sm">{doc.verified_at ? <span className="flex items-center gap-1 text-green-700"><BadgeCheck className="size-4" />{fmtDate(doc.verified_at)}</span> : <span className="text-muted-foreground">No</span>}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">{fmtDateTime(doc.created_at)}</TableCell>
                            <TableCell>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label="Document actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onSelect={() => openSignedFile(doc.storage_path).catch((e) => toast.error(errorMessage(e)))}><Eye className="size-4" />Open</DropdownMenuItem>
                                  {canManage && <DropdownMenuItem onSelect={() => setDocVerified(doc.id, !doc.verified_at)}><BadgeCheck className="size-4" />{doc.verified_at ? "Remove verification" : "Mark verified"}</DropdownMenuItem>}
                                  {canManage && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive" onSelect={() => deleteDoc(doc.id, doc.storage_path)}><Trash2 className="size-4" />Delete</DropdownMenuItem></>}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canFinance && (
          <TabsContent value="finance">
            <ResidentFinanceTab residentId={r.id} hostelId={r.hostel_id} residentLeft={r.status === "left"} />
          </TabsContent>
        )}

        {canAttendance && (
          <TabsContent value="attendance">
            <ResidentAttendanceTab residentId={r.id} residentStatus={r.status} />
          </TabsContent>
        )}

        {canCompliance && (
          <TabsContent value="compliance">
            <ResidentComplianceTab residentId={r.id} />
          </TabsContent>
        )}

        <TabsContent value="history" className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Status changes</CardTitle></CardHeader>
            <CardContent>
              <ol className="space-y-4 border-l pl-4">
                {(d?.statusHistory ?? []).map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-white bg-primary" />
                    <p className="text-sm">{h.from_status ? <><StatusBadge status={h.from_status} /> → </> : null}<StatusBadge status={h.to_status} /></p>
                    <p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(h.changed_at)}{h.reason && ` · ${h.reason}`}</p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Beds and transfers</CardTitle></CardHeader>
            <CardContent>
              {(d?.allocations ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No beds yet.</p> : (
                <ol className="space-y-4 border-l pl-4">
                  {d!.allocations.map((a) => {
                    const t = d!.transfers.find((x) => x.transfer_date === a.start_date && x.to_hostel_id === a.hostel_id);
                    return (
                      <li key={a.id} className="relative">
                        <span className={cn("absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-white", a.status === "active" ? "bg-green-500" : "bg-slate-400")} />
                        <p className="text-sm font-medium">{hostelName(a.hostel_id)} · Room {a.bed?.room?.room_number}, bed {a.bed?.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {fmtDate(a.start_date)} – {a.end_date ? fmtDate(a.end_date) : "now"} · {fmtMoney(a.monthly_rent)}/mo
                          {t && ` · transferred${t.from_hostel_id !== t.to_hostel_id ? ` from ${hostelName(t.from_hostel_id)}` : ""}${t.reason ? `: ${t.reason}` : ""}`}
                          {a.end_reason && !a.end_reason.startsWith("Transferred") && ` · ${a.end_reason}`}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <EditResidentDialog open={dialog === "edit"} onOpenChange={(o) => !o && setDialog(null)} resident={r} />
      <StatusDialog open={dialog === "status"} onOpenChange={(o) => !o && setDialog(null)} resident={r} hasBed={!!current} />
      <DocumentUploadDialog open={dialog === "upload"} onOpenChange={(o) => !o && setDialog(null)} resident={r} />
      <AllocateDialog open={dialog === "allocate"} onOpenChange={(o) => !o && setDialog(null)} orgId={org.id} hostelId={r.hostel_id} target={{ resident: { id: r.id, full_name: r.full_name } }} />
      <EndAllocationDialog open={dialog === "end"} onOpenChange={(o) => !o && setDialog(null)} orgId={org.id} allocation={allocRef} />
      <TransferDialog open={dialog === "transfer"} onOpenChange={(o) => !o && setDialog(null)} orgId={org.id} allocation={allocRef} />
      <EmergencyContactDialog open={contact !== undefined} onOpenChange={(o) => !o && setContact(undefined)} resident={r} contact={contact} />
      <GuardianDialog open={guardianLink !== undefined} onOpenChange={(o) => !o && setGuardianLink(undefined)} resident={r} link={guardianLink} />
      <VerifyGuardianDialog open={!!verify} onOpenChange={(o) => !o && setVerify(null)} orgId={org.id} guardian={verify} />
      <PortalInviteDialog open={!!invite} onOpenChange={(o) => !o && setInvite(null)} orgId={org.id} target={invite} />
      <AgreementDialog open={agreement !== undefined} onOpenChange={(o) => !o && setAgreement(undefined)} resident={r} agreement={agreement}
        defaults={{ allocation_id: current?.id ?? null, hostel_id: current?.hostel_id ?? r.hostel_id, monthly_rent: current?.monthly_rent ?? null, security_deposit: current?.security_deposit ?? null }} />
    </>
  );
}
