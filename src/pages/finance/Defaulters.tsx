import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BellRing, CreditCard, Phone, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate, fromNow, initials } from "@/lib/format";
import type { Defaulter, Escalation } from "@/lib/finance-types";
import { useMoney } from "@/hooks/use-finance-data";
import { RESIDENT_BUCKET } from "@/hooks/use-resident-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { RecordPaymentDialog, ReminderDialog } from "./FinanceDialogs";

const ESCALATION_STYLE: Record<Escalation, string> = {
  none: "border-slate-200 bg-slate-50 text-slate-600",
  accountant: "border-orange-200 bg-orange-50 text-orange-700",
  admin: "border-red-200 bg-red-50 text-red-700",
};
const ESCALATION_SHORT: Record<Escalation, string> = { none: "Not escalated", accountant: "Accountant", admin: "Admin" };

export default function Defaulters() {
  const org = useOrg();
  const { can } = useWorkspace();
  const money = useMoney();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const [level, setLevel] = useState<"all" | Escalation>("all");
  const [search, setSearch] = useState("");
  const [paying, setPaying] = useState<Defaulter | null>(null);
  const [reminding, setReminding] = useState<Defaulter | null>(null);
  const branchOk = (h: string) => org.roles.some((r) => r.scope === "organization" || r.hostel_id === h);

  const q = useQuery({
    queryKey: ["org", org.id, "finance", "defaulters", scope],
    queryFn: async () => unwrap(await supabase.rpc("get_defaulters", { p_org: org.id, ...(scope ? { p_hostel_id: scope } : {}) })) as unknown as Defaulter[],
  });
  const all = q.data ?? [];
  const photoPaths = useMemo(() => all.map((d) => d.photo_path).filter((p): p is string => !!p), [all]);
  const photos = useQuery({
    queryKey: ["signed-list", RESIDENT_BUCKET, photoPaths],
    enabled: photoPaths.length > 0,
    staleTime: 30 * 60 * 1000,
    retry: false,
    // Staff without access to resident files just see initials.
    queryFn: async () => {
      const signed = unwrap(await supabase.storage.from(RESIDENT_BUCKET).createSignedUrls(photoPaths, 3600));
      return new Map(signed.filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
    },
  });
  const s = search.trim().toLowerCase();
  const rows = all.filter((d) => (level === "all" || d.escalation === level)
    && (!s || [d.full_name, d.resident_code, d.phone, d.oldest_invoice_number, d.room].some((x) => x?.toLowerCase().includes(s))));
  const showBranch = !scope && hostels.length > 1;

  return (
    <>
      <PageHeader title="Defaulter Management" description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · residents with overdue invoices, oldest first`} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Defaulters" icon={AlertTriangle} tone={all.length ? "danger" : "default"} value={all.length} />
        <StatCard label="Overdue amount" icon={AlertTriangle} tone="warning" value={money(all.reduce((t, d) => t + Number(d.pending), 0))} />
        <StatCard label="Escalated to admin" icon={AlertTriangle} tone="danger" value={all.filter((d) => d.escalation === "admin").length} hint="15+ days overdue" />
        <StatCard label="Never reminded" icon={BellRing} value={all.filter((d) => !d.reminders).length} />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={level} onValueChange={(v) => setLevel(v as typeof level)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="admin">Escalated to admin</TabsTrigger>
            <TabsTrigger value="accountant">Escalated to accountant</TabsTrigger>
            <TabsTrigger value="none">Under 7 days</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-64">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input placeholder="Name, phone, room, invoice" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <Card className="py-0"><CardContent className="p-0">
        {q.error ? <div className="p-4"><QueryError error={q.error} /></div> : q.isLoading ? <div className="p-4"><LoadingRows /></div> :
          rows.length === 0 ? <div className="p-4"><EmptyState icon={AlertTriangle} title={all.length ? "No defaulters match" : "No defaulters"} description={all.length ? "Try another filter." : "Every issued invoice is paid or not yet due."} /></div> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}<TableHead>Room</TableHead>
                <TableHead className="text-right">Pending</TableHead><TableHead>Oldest invoice</TableHead><TableHead>Overdue</TableHead>
                <TableHead>Guardian</TableHead><TableHead>Last payment</TableHead><TableHead>Last reminder</TableHead><TableHead>Escalation</TableHead>
                <TableHead className="pr-4" />
              </TableRow></TableHeader>
              <TableBody>
                {rows.map((d) => (
                  <TableRow key={d.resident_id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9">
                          {d.photo_path && photos.data?.get(d.photo_path) && <AvatarImage src={photos.data.get(d.photo_path)!} alt="" className="object-cover" />}
                          <AvatarFallback className="text-xs">{initials(d.full_name)}</AvatarFallback>
                        </Avatar>
                        <div>
                          <Link to={`/residents/${d.resident_id}`} className="font-medium hover:underline">{d.full_name}</Link>
                          <div className="text-xs text-muted-foreground">{d.phone ? <a href={`tel:${d.phone}`} className="inline-flex items-center gap-1 hover:underline"><Phone className="size-3" />{d.phone}</a> : d.resident_code}</div>
                        </div>
                      </div>
                    </TableCell>
                    {showBranch && <TableCell className="text-sm">{d.hostel_name}</TableCell>}
                    <TableCell className="text-sm">{d.room ?? <span className="text-muted-foreground">No bed</span>}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{money(d.pending)}{d.overdue_invoices > 1 && <div className="text-xs font-normal text-muted-foreground">{d.overdue_invoices} invoices</div>}</TableCell>
                    <TableCell className="text-sm"><Link to={`/invoices/${d.oldest_invoice_id}`} className="font-mono text-xs hover:underline">{d.oldest_invoice_number}</Link><div className="text-xs text-muted-foreground">due {fmtDate(d.due_date)}</div></TableCell>
                    <TableCell className="text-sm font-medium text-destructive">{d.days_overdue} days</TableCell>
                    <TableCell className="text-sm">
                      {d.guardian ? <>
                        {d.guardian.full_name}{d.guardian.relationship ? <span className="text-muted-foreground"> · {d.guardian.relationship}</span> : null}
                        {d.guardian.phone && <div className="text-xs"><a href={`tel:${d.guardian.phone}`} className="hover:underline">{d.guardian.phone}</a>{!d.guardian.verified && <span className="ml-1 text-orange-700">(unverified)</span>}</div>}
                      </> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-sm">{d.last_payment ? <>{money(d.last_payment.amount)}<div className="text-xs text-muted-foreground">{fmtDate(d.last_payment.paid_on)}</div></> : <span className="text-muted-foreground">None</span>}</TableCell>
                    <TableCell className="text-sm">{d.last_reminder_at ? <>{fromNow(d.last_reminder_at)}<div className="text-xs text-muted-foreground">{d.reminders} total</div></> : <span className="text-muted-foreground">Never</span>}</TableCell>
                    <TableCell><Badge variant="outline" className={ESCALATION_STYLE[d.escalation]}>{ESCALATION_SHORT[d.escalation]}</Badge></TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1">
                        {can("payments.record") && branchOk(d.hostel_id) && <>
                          <Button size="icon" variant="ghost" aria-label={`Log reminder for ${d.full_name}`} title="Log reminder" onClick={() => setReminding(d)}><BellRing className="size-4" /></Button>
                          <Button size="icon" variant="ghost" aria-label={`Record payment from ${d.full_name}`} title="Record payment" onClick={() => setPaying(d)}><CreditCard className="size-4" /></Button>
                        </>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </CardContent></Card>
      <p className="mt-2 text-xs text-muted-foreground">Overdue status, late fees and escalation are updated every night. Automatic SMS, WhatsApp and email reminders arrive with notifications in phase 8; log reminders you send yourself here.</p>

      <RecordPaymentDialog open={!!paying} onOpenChange={(o) => !o && setPaying(null)} residentId={paying?.resident_id} />
      <ReminderDialog open={!!reminding} onOpenChange={(o) => !o && setReminding(null)}
        invoice={reminding ? { id: reminding.oldest_invoice_id, invoice_number: reminding.oldest_invoice_number } : null} />
    </>
  );
}
