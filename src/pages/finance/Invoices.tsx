import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FilePlus2, FileText, Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import type { InvoiceStatus } from "@/lib/finance-types";
import { useMoney, useResidentDirectory } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { CreateInvoiceDialog, GenerateInvoicesDialog } from "./FinanceDialogs";

type Filter = "open" | "overdue" | "draft" | "paid" | "cancelled" | "all";
const FILTERS: Record<Filter, InvoiceStatus[] | null> = {
  open: ["issued", "partially_paid", "overdue"], overdue: ["overdue"], draft: ["draft"], paid: ["paid"], cancelled: ["cancelled"], all: null,
};

export default function Invoices() {
  const org = useOrg();
  const { can } = useWorkspace();
  const navigate = useNavigate();
  const money = useMoney();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const [filter, setFilter] = useState<Filter>("open");
  const [search, setSearch] = useState("");
  const [create, setCreate] = useState(false);
  const [generate, setGenerate] = useState(false);

  const list = useQuery({
    queryKey: ["org", org.id, "finance", "invoices", scope, filter],
    queryFn: async () => {
      let q = supabase.from("invoices")
        .select("id, invoice_number, kind, status, period_start, issue_date, due_date, total, amount_paid, balance, hostel_id, escalation, resident_id")
        .eq("organization_id", org.id);
      if (scope) q = q.eq("hostel_id", scope);
      const statuses = FILTERS[filter];
      if (statuses) q = q.in("status", statuses);
      return unwrap(await q.order("due_date", { ascending: false }).order("created_at", { ascending: false }).limit(500));
    },
  });
  const dir = useResidentDirectory((list.data ?? []).map((r) => r.resident_id));
  const hostelName = new Map(hostels.map((h) => [h.id, h.name]));
  const s = search.trim().toLowerCase();
  const rows = (list.data ?? []).filter((r) => !s || [r.invoice_number, dir.get(r.resident_id)?.full_name, dir.get(r.resident_id)?.resident_code].some((x) => x?.toLowerCase().includes(s)));
  const showBranch = !scope && hostels.length > 1;
  const totalDue = rows.reduce((t, r) => t + (["issued", "partially_paid", "overdue"].includes(r.status) ? Number(r.balance) : 0), 0);

  return (
    <>
      <PageHeader title="Invoices" description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · rent and other charges`}
        actions={can("invoices.manage") && <>
          <Button variant="outline" onClick={() => setGenerate(true)}><Sparkles className="size-4" />Generate monthly</Button>
          <Button onClick={() => setCreate(true)}><FilePlus2 className="size-4" />New invoice</Button>
        </>} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="open">Unpaid</TabsTrigger>
            <TabsTrigger value="overdue">Overdue</TabsTrigger>
            <TabsTrigger value="draft">Drafts</TabsTrigger>
            <TabsTrigger value="paid">Paid</TabsTrigger>
            <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-3">
          {rows.length > 0 && totalDue > 0 && <span className="text-sm text-muted-foreground">Due: <span className="font-medium text-foreground">{money(totalDue)}</span></span>}
          <div className="relative w-64">
            <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Invoice number or resident" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
      </div>

      <Card className="py-0"><CardContent className="p-0">
        {list.error ? <div className="p-4"><QueryError error={list.error} /></div> : list.isLoading ? <div className="p-4"><LoadingRows /></div> :
          rows.length === 0 ? (
            <div className="p-4"><EmptyState icon={FileText} title="No invoices here" description={filter === "open" ? "Nothing unpaid. Generate this month's invoices or create one." : "Try another filter."} /></div>
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Invoice</TableHead><TableHead>Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}
                <TableHead>Period / issued</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Balance</TableHead><TableHead>Status</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(`/invoices/${r.id}`)}>
                    <TableCell className="pl-4">
                      <Link to={`/invoices/${r.id}`} className="font-mono text-sm font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.invoice_number}</Link>
                      <div className="text-xs text-muted-foreground">{r.kind === "monthly" ? "Monthly" : "One-time"}</div>
                    </TableCell>
                    <TableCell className="text-sm">{dir.get(r.resident_id)?.full_name ?? "…"}<div className="font-mono text-xs text-muted-foreground">{dir.get(r.resident_id)?.resident_code}</div></TableCell>
                    {showBranch && <TableCell className="text-sm">{hostelName.get(r.hostel_id)}</TableCell>}
                    <TableCell className="text-sm text-muted-foreground">{r.period_start ? fmtDate(r.period_start).slice(3) : fmtDate(r.issue_date)}</TableCell>
                    <TableCell className="text-sm">{fmtDate(r.due_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number(r.balance) > 0 && r.status !== "cancelled" ? money(r.balance) : "—"}</TableCell>
                    <TableCell><StatusBadge status={r.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </CardContent></Card>
      {(list.data?.length ?? 0) >= 500 && <p className="mt-2 text-xs text-muted-foreground">Showing the latest 500 invoices. Pick a branch or a filter to narrow the list.</p>}

      <CreateInvoiceDialog open={create} onOpenChange={setCreate} onCreated={(id) => navigate(`/invoices/${id}`)} />
      <GenerateInvoicesDialog open={generate} onOpenChange={setGenerate} />
    </>
  );
}
