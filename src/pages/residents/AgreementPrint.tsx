import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullPageLoader, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate, fmtMoney } from "@/lib/format";
import { idTypeLabel } from "@/lib/resident-types";
import { useOrg } from "@/providers/WorkspaceProvider";

/** Printable rental agreement. Opens in its own tab without the app chrome. */
export default function AgreementPrint() {
  const { id, agreementId } = useParams<{ id: string; agreementId: string }>();
  const org = useOrg();
  const q = useQuery({
    queryKey: ["org", org.id, "agreement-print", agreementId],
    queryFn: async () => {
      const a = unwrap(await supabase.from("resident_agreements")
        .select("*, resident:residents(full_name, resident_code, phone, email, address_line, city, state, pin_code, id_type, id_number_masked, date_of_birth), hostel:hostels(name, address_line, city, state, pin_code, contact_phone), allocation:bed_allocations(bed:beds(label, room:rooms(room_number)))")
        .eq("id", agreementId!).eq("resident_id", id!).single());
      const o = unwrap(await supabase.from("organizations").select("name, legal_name").eq("id", org.id).single());
      return { a, o };
    },
  });

  if (q.isLoading) return <FullPageLoader />;
  if (q.error || !q.data) return <div className="p-6"><QueryError error={q.error ?? new Error("Agreement not found")} /></div>;
  const { a, o } = q.data;
  const r = a.resident!;
  const h = a.hostel!;
  const bed = a.allocation?.bed;
  const addr = (x: { address_line: string | null; city: string | null; state: string | null; pin_code: string | null }) =>
    [x.address_line, x.city, x.state, x.pin_code].filter(Boolean).join(", ") || "—";
  const provider = o.legal_name || o.name;
  const draft = a.status !== "active" && a.status !== "ended";

  return (
    <div className="min-h-svh bg-muted/40 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl justify-between px-4 print:hidden">
        <Button variant="ghost" size="sm" asChild><Link to={`/residents/${id}`}><ArrowLeft className="size-4" />Back to profile</Link></Button>
        <Button size="sm" onClick={() => window.print()}><Printer className="size-4" />Print</Button>
      </div>
      <article className="relative mx-auto max-w-3xl bg-white px-12 py-12 text-[13.5px] leading-relaxed text-slate-900 shadow-sm print:max-w-none print:px-0 print:py-0 print:shadow-none">
        {draft && <p className="absolute top-6 right-8 rounded border border-orange-300 px-2 py-0.5 text-xs font-semibold tracking-wide text-orange-700 uppercase">{a.status}</p>}
        <header className="mb-8 text-center">
          <h1 className="text-xl font-bold tracking-tight uppercase">Hostel accommodation agreement</h1>
          <p className="mt-1 text-slate-600">Agreement no. <span className="font-mono">{a.agreement_number}</span></p>
        </header>

        <p>This agreement is made between <strong>{provider}</strong>, operating <strong>{h.name}</strong> at {addr(h)} (the "Hostel"), and the resident named below (the "Resident").</p>

        <section className="mt-6 grid grid-cols-2 gap-6">
          <div>
            <h2 className="mb-2 font-semibold">Resident</h2>
            <dl className="space-y-0.5">
              <div><dt className="inline text-slate-500">Name: </dt><dd className="inline">{r.full_name}</dd></div>
              <div><dt className="inline text-slate-500">Resident code: </dt><dd className="inline font-mono">{r.resident_code}</dd></div>
              {r.date_of_birth && <div><dt className="inline text-slate-500">Date of birth: </dt><dd className="inline">{fmtDate(r.date_of_birth)}</dd></div>}
              {r.id_type && <div><dt className="inline text-slate-500">ID: </dt><dd className="inline">{idTypeLabel(r.id_type)} <span className="font-mono">{r.id_number_masked}</span></dd></div>}
              <div><dt className="inline text-slate-500">Phone: </dt><dd className="inline">{r.phone ?? "—"}</dd></div>
              <div><dt className="inline text-slate-500">Address: </dt><dd className="inline">{addr(r)}</dd></div>
            </dl>
          </div>
          <div>
            <h2 className="mb-2 font-semibold">Accommodation</h2>
            <dl className="space-y-0.5">
              <div><dt className="inline text-slate-500">Hostel: </dt><dd className="inline">{h.name}</dd></div>
              <div><dt className="inline text-slate-500">Room / bed: </dt><dd className="inline">{bed ? `Room ${bed.room?.room_number}, bed ${bed.label}` : "To be allotted"}</dd></div>
              <div><dt className="inline text-slate-500">Period: </dt><dd className="inline">{fmtDate(a.start_date)} to {a.end_date ? fmtDate(a.end_date) : "until ended by notice"}</dd></div>
              <div><dt className="inline text-slate-500">Monthly rent: </dt><dd className="inline">{fmtMoney(a.monthly_rent)}</dd></div>
              <div><dt className="inline text-slate-500">Security deposit: </dt><dd className="inline">{fmtMoney(a.security_deposit)}</dd></div>
              <div><dt className="inline text-slate-500">Notice period: </dt><dd className="inline">{a.notice_period_days} days</dd></div>
              {a.lock_in_months > 0 && <div><dt className="inline text-slate-500">Lock-in: </dt><dd className="inline">{a.lock_in_months} months</dd></div>}
            </dl>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="mb-2 font-semibold">Terms</h2>
          <ol className="list-decimal space-y-1.5 pl-5">
            {a.terms.split("\n").map((t) => t.trim()).filter(Boolean).map((t, i) => <li key={i}>{t}</li>)}
          </ol>
        </section>

        <section className="mt-16 grid grid-cols-2 gap-12">
          {[["For the Hostel", provider], ["Resident", r.full_name]].map(([role, name]) => (
            <div key={role}>
              <div className="h-12 border-b border-slate-400" />
              <p className="mt-1 font-medium">{name}</p>
              <p className="text-slate-500">{role} · Date: {a.signed_on ? fmtDate(a.signed_on) : "____________"}</p>
            </div>
          ))}
        </section>
        <p className="mt-10 text-center text-[11px] text-slate-400">Generated by HostelHub. Review the terms against local rental rules before signing.</p>
      </article>
    </div>
  );
}
