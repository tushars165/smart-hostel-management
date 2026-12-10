import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgeCheck, BedDouble, Building2, FileText, Phone, ShieldQuestion, UserRound, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate, fmtMoney, initials } from "@/lib/format";
import { docTypeLabel, VERIFICATION, type VerificationStatus } from "@/lib/resident-types";
import { openSignedFile, useSignedUrl } from "@/hooks/use-resident-data";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { GuardianFinanceAlertsSection, GuardianRentLine, ResidentRentCard, useGuardianFinance } from "./PortalFinance";
import { GuardianAttendanceLeaveSection, ResidentAttendanceLeaveSection } from "./PortalAttendanceLeave";
import { GuardianComplianceSection, ResidentComplianceSection } from "./PortalCompliance";
import { ResidentOperationsSection } from "./PortalOperations";

interface Placement { room_number: string; bed_label: string; floor_name: string | null; start_date: string; monthly_rent: number; security_deposit: number }
interface ResidentPortalEntry {
  organization: { id: string; name: string };
  resident: { id: string; resident_code: string; full_name: string; phone: string | null; email: string | null; status: string; photo_path: string | null; joined_on: string; blood_group: string | null; institution_name: string | null };
  hostel: { name: string; address_line: string | null; city: string | null; contact_phone: string | null; contact_email: string | null };
  placement: Placement | null;
  agreement: { agreement_number: string; status: string; start_date: string; end_date: string | null; monthly_rent: number; security_deposit: number; notice_period_days: number; signed_on: string | null } | null;
  guardians: { full_name: string; relationship: string; phone: string; is_primary: boolean; verification_status: VerificationStatus }[];
  emergency_contacts: { name: string; relationship: string | null; phone: string }[];
  documents: { id: string; title: string; doc_type: string; storage_path: string; expires_on: string | null; verified: boolean }[];
}
interface GuardianPortalEntry {
  guardian_id: string;
  organization: { id: string; name: string };
  full_name: string;
  verification_status: VerificationStatus;
  residents: ({ id: string; full_name: string; relationship: string } & Partial<{
    resident_code: string; status: string; phone: string | null; photo_path: string | null; joined_on: string; institution_name: string | null;
    hostel: { name: string; city: string | null; contact_phone: string | null }; placement: Placement | null;
  }>)[];
}

/** Home for resident and guardian accounts. */
export default function PortalHome() {
  const org = useOrg();
  const { hasRole, context } = useWorkspace();
  const firstName = context?.profile?.full_name?.split(" ")[0];
  return (
    <>
      <PageHeader title={firstName ? `Welcome, ${firstName}` : "Welcome"} description={org.name} />
      <div className="space-y-8">
        {hasRole("resident") && <ResidentPortal orgId={org.id} />}
        {hasRole("guardian") && <GuardianPortal orgId={org.id} />}
      </div>
    </>
  );
}

export function ResidentPortal({ orgId, onlyOverview = false }: { orgId: string; onlyOverview?: boolean }) {
  const q = useQuery({
    queryKey: ["portal", "resident"],
    queryFn: async () => unwrap(await supabase.rpc("get_resident_portal")) as unknown as ResidentPortalEntry[],
  });
  if (q.isLoading) return <LoadingRows rows={3} />;
  if (q.error) return <QueryError error={q.error} />;
  const e = q.data?.find((x) => x.organization.id === orgId);
  if (!e) return <EmptyState icon={UserRound} title="Your resident record isn't active here" description="If you've moved out, your access to the resident portal has ended. Contact the hostel office if this looks wrong." />;
  const { resident: r, placement: p, agreement: a } = e;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <PortalAvatar path={r.photo_path} name={r.full_name} />
          <div className="flex-1">
            <div className="flex items-center gap-2"><h2 className="text-xl font-semibold">{r.full_name}</h2><StatusBadge status={r.status} /></div>
            <p className="font-mono text-xs text-muted-foreground">{r.resident_code}</p>
            <p className="mt-2 text-sm text-muted-foreground">{e.hostel.name}{e.hostel.city && `, ${e.hostel.city}`} · since {fmtDate(r.joined_on)}</p>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><BedDouble className="size-4" />Your room</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {p ? <>
            <p className="text-2xl font-semibold">Room {p.room_number} · Bed {p.bed_label}</p>
            <p className="text-muted-foreground">{p.floor_name} · since {fmtDate(p.start_date)}</p>
            <p className="mt-3">Rent {fmtMoney(p.monthly_rent)}/month · Deposit {fmtMoney(p.security_deposit)}</p>
          </> : <p className="text-muted-foreground">No bed is allocated yet.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Agreement</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm">
          {a ? <>
            <p className="flex items-center gap-2"><span className="font-mono">{a.agreement_number}</span><StatusBadge status={a.status} /></p>
            <p>{fmtDate(a.start_date)} – {a.end_date ? fmtDate(a.end_date) : "open-ended"}</p>
            <p className="text-muted-foreground">Notice period {a.notice_period_days} days{a.signed_on && ` · signed ${fmtDate(a.signed_on)}`}</p>
          </> : <p className="text-muted-foreground">No agreement on file.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Guardians & emergency contacts</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {e.guardians.map((g) => (
            <p key={g.phone}><span className="font-medium">{g.full_name}</span> <span className="text-muted-foreground">· {g.relationship}{g.is_primary && " · primary"}</span><br /><span className="text-muted-foreground">{g.phone}</span></p>
          ))}
          {e.emergency_contacts.map((c) => (
            <p key={c.phone}><span className="font-medium">{c.name}</span> <span className="text-muted-foreground">· {c.relationship ?? "Emergency"}</span><br /><span className="text-muted-foreground">{c.phone}</span></p>
          ))}
          {!e.guardians.length && !e.emergency_contacts.length && <p className="text-muted-foreground">None on file.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Hostel office</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p className="font-medium">{e.hostel.name}</p>
          <p className="text-muted-foreground">{[e.hostel.address_line, e.hostel.city].filter(Boolean).join(", ")}</p>
          {e.hostel.contact_phone && <a href={`tel:${e.hostel.contact_phone}`} className="flex items-center gap-1.5 hover:underline"><Phone className="size-4" />{e.hostel.contact_phone}</a>}
        </CardContent>
      </Card>

      {!onlyOverview && (
        <>
          <ResidentRentCard orgId={orgId} />
          <ResidentAttendanceLeaveSection orgId={orgId} />
          <ResidentOperationsSection orgId={orgId} />
          <ResidentComplianceSection orgId={orgId} />
        </>
      )}

      <Card className="lg:col-span-3">
        <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="size-4" />Your documents</CardTitle><CardDescription>Uploaded by the hostel office. Ask them to add or replace a document.</CardDescription></CardHeader>
        <CardContent>
          {e.documents.length === 0 ? <p className="text-sm text-muted-foreground">No documents yet.</p> : (
            <ul className="divide-y">
              {e.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <button type="button" className="text-left font-medium hover:underline" onClick={() => openSignedFile(d.storage_path).catch((err) => toast.error(errorMessage(err)))}>{d.title}</button>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {docTypeLabel(d.doc_type)}{d.expires_on && ` · expires ${fmtDate(d.expires_on)}`}
                    {d.verified && <BadgeCheck className="size-4 text-green-600" aria-label="Verified" />}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function GuardianPortal({ orgId, onlyResidents = false }: { orgId: string; onlyResidents?: boolean }) {
  const q = useQuery({
    queryKey: ["portal", "guardian"],
    queryFn: async () => unwrap(await supabase.rpc("get_guardian_portal")) as unknown as GuardianPortalEntry[],
  });
  if (q.isLoading) return <LoadingRows rows={3} />;
  if (q.error) return <QueryError error={q.error} />;
  const g = q.data?.find((x) => x.organization.id === orgId);
  if (!g) return <EmptyState icon={UsersRound} title="No guardian record here" />;
  return <GuardianResidents g={g} onlyResidents={onlyResidents} />;
}

function GuardianResidents({ g, onlyResidents = false }: { g: GuardianPortalEntry; onlyResidents?: boolean }) {
  const finance = useGuardianFinance();
  const v = VERIFICATION[g.verification_status];
  const verified = g.verification_status === "verified";

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Your residents</h2>
        <Badge variant="outline" className={v.className}>{v.label}</Badge>
      </div>
      {!verified && (
        <div className="flex gap-3 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900">
          <ShieldQuestion className="mt-0.5 size-5 shrink-0" />
          <p>{g.verification_status === "rejected"
            ? "The hostel couldn't verify your account. Contact the hostel office."
            : "The hostel office hasn't verified you yet. Once they do, you'll see room details, contact numbers and photos here. Bring an ID to the office or ask them to call you."}</p>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {g.residents.map((r) => (
          <Card key={r.id}>
            <CardContent className="flex gap-4">
              {verified ? <PortalAvatar path={r.photo_path ?? null} name={r.full_name} small /> : <Avatar className="size-12"><AvatarFallback>{initials(r.full_name)}</AvatarFallback></Avatar>}
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="flex flex-wrap items-center gap-2 text-base font-semibold">{r.full_name}{r.status && <StatusBadge status={r.status} />}</p>
                <p className="text-muted-foreground">Your {r.relationship.toLowerCase()}{r.resident_code && <> · <span className="font-mono text-xs">{r.resident_code}</span></>}</p>
                {verified && (
                  <>
                    {r.hostel && <p className="flex items-center gap-1.5"><Building2 className="size-4 text-muted-foreground" />{r.hostel.name}{r.hostel.city && `, ${r.hostel.city}`}</p>}
                    <p className="flex items-center gap-1.5"><BedDouble className="size-4 text-muted-foreground" />{r.placement ? `Room ${r.placement.room_number} · Bed ${r.placement.bed_label}` : r.status === "left" ? "Moved out" : "No bed allocated"}</p>
                    {r.phone && <a href={`tel:${r.phone}`} className="flex items-center gap-1.5 hover:underline"><Phone className="size-4 text-muted-foreground" />{r.phone}</a>}
                    {r.hostel?.contact_phone && <p className="text-xs text-muted-foreground">Hostel office: {r.hostel.contact_phone}</p>}
                    <GuardianRentLine f={finance.data?.find((x) => x.resident_id === r.id)} />
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      {!onlyResidents && verified && <GuardianFinanceAlertsSection orgId={g.organization.id} />}
      {!onlyResidents && verified && <GuardianAttendanceLeaveSection orgId={g.organization.id} />}
      {!onlyResidents && verified && <GuardianComplianceSection orgId={g.organization.id} />}
    </section>
  );
}

function PortalAvatar({ path, name, small }: { path: string | null; name: string; small?: boolean }) {
  const url = useSignedUrl(path);
  return (
    <Avatar className={small ? "size-12" : "size-20"}>
      {url.data && <AvatarImage src={url.data} alt="" className="object-cover" />}
      <AvatarFallback className={small ? undefined : "text-lg"}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}
