import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CreditCard, MoreHorizontal, Printer, Search, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { methodLabel } from "@/lib/finance-types";
import { useMoney, useResidentDirectory } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { ReasonDialog, RecordPaymentDialog, RefundCreditDialog, useRefreshOrg } from "./FinanceDialogs";

type Filter = "all" | "invoice" | "deposit" | "credit" | "voided" | "refunds";

export default function Payments() {
  const org = useOrg();
  const { can } = useWorkspace();
  const money = useMoney();
  const refresh = useRefreshOrg();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [record, setRecord] = useState(false);
  const [voiding, setVoiding] = useState<{ id: string; receipt_number: string } | null>(null);
  const [refunding, setRefunding] = useState<{ id: string; receipt_number: string; unallocated: number } | null>(null);
  const branchOk = (hostelId: string) => org.roles.some((r) => r.scope === "organization" || r.hostel_id === hostelId);

  const list = useQuery({
    queryKey: ["org", org.id, "finance", "payments", scope],
    enabled: filter !== "refunds",
    queryFn: async () => {
      let q = supabase.from("payments")
        .select("id, receipt_number, purpose, amount, unallocated, method, reference, paid_on, status, void_reason, hostel_id, resident_id, payment_allocations(amount, invoice:invoices(id, invoice_number))")
        .eq("organization_id", org.id);
      if (scope) q = q.eq("hostel_id", scope);
      return unwrap(await q.order("paid_on", { ascending: false }).order("created_at", { ascending: false }).limit(500));
    },
  });
  const refunds = useQuery({
    queryKey: ["org", org.id, "finance", "refunds", scope],
    enabled: filter === "refunds",
    queryFn: async () => {
      const rows = unwrap(await supabase.from("payment_refunds")
        .select("id, refund_number, amount, method, reference, refunded_on, reason, payment:payments(receipt_number, hostel_id), deposit:security_deposits(hostel_id), resident_id")
        .eq("organization_id", org.id).order("refunded_on", { ascending: false }).limit(500));
      return scope ? rows.filter((r) => (r.payment?.hostel_id ?? r.deposit?.hostel_id) === scope) : rows;
    },
  });

  const dir = useResidentDirectory([...(list.data ?? []).map((p) => p.resident_id), ...(refunds.data ?? []).map((r) => r.resident_id)]);
  const s = search.trim().toLowerCase();
  const rows = (list.data ?? []).filter((p) => {
    if (filter === "invoice" && (p.purpose !== "invoice" || p.status !== "completed")) return false;
    if (filter === "deposit" && p.purpose !== "deposit") return false;
    if (filter === "credit" && !(p.status === "completed" && Number(p.unallocated) > 0)) return false;
    if (filter === "voided" && p.status !== "voided") return false;
    return !s || [p.receipt_number, p.reference, dir.get(p.resident_id)?.full_name, dir.get(p.resident_id)?.resident_code].some((x) => x?.toLowerCase().includes(s));
  });
  const collected = rows.filter((p) => p.status === "completed" && p.method !== "deposit_adjustment").reduce((t, p) => t + Number(p.amount), 0);
  const hostelName = new Map(hostels.map((h) => [h.id, h.name]));
  const showBranch = !scope && hostels.length > 1;

  return (
    <>
      <PageHeader title="Payments" description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · receipts, credit and refunds`}
        actions={can("payments.record") && <Button onClick={() => setRecord(true)}><CreditCard className="size-4" />Record payment</Button>} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="invoice">Rent & charges</TabsTrigger>
            <TabsTrigger value="deposit">Deposits</TabsTrigger>
            <TabsTrigger value="credit">With credit</TabsTrigger>
            <TabsTrigger value="voided">Voided</TabsTrigger>
            <TabsTrigger value="refunds">Refunds</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-3">
          {filter !== "refunds" && rows.length > 0 && <span className="text-sm text-muted-foreground">Received: <span className="font-medium text-foreground">{money(collected)}</span></span>}
          <div className="relative w-64">
            <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Receipt, reference or resident" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
      </div>

      <Card className="py-0"><CardContent className="p-0">
        {filter === "refunds" ? (
          refunds.error ? <div className="p-4"><QueryError error={refunds.error} /></div> : refunds.isLoading ? <div className="p-4"><LoadingRows /></div> :
          (refunds.data ?? []).length === 0 ? <div className="p-4"><EmptyState icon={Undo2} title="No refunds" /></div> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Refund</TableHead><TableHead>Resident</TableHead><TableHead>From</TableHead><TableHead>Date</TableHead>
                <TableHead>Method</TableHead><TableHead>Reason</TableHead><TableHead className="pr-4 text-right">Amount</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {refunds.data!.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-4 font-mono text-sm">{r.refund_number}</TableCell>
                    <TableCell className="text-sm"><Link to={`/residents/${r.resident_id}`} className="hover:underline">{dir.get(r.resident_id)?.full_name ?? "…"}</Link></TableCell>
                    <TableCell className="text-sm">{r.payment ? <>Credit on <span className="font-mono">{r.payment.receipt_number}</span></> : "Security deposit"}</TableCell>
                    <TableCell className="text-sm">{fmtDate(r.refunded_on)}</TableCell>
                    <TableCell className="text-sm">{methodLabel(r.method)}{r.reference && <div className="font-mono text-xs text-muted-foreground">{r.reference}</div>}</TableCell>
                    <TableCell className="max-w-xs truncate text-sm text-muted-foreground">{r.reason}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{money(r.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )
        ) : list.error ? <div className="p-4"><QueryError error={list.error} /></div> : list.isLoading ? <div className="p-4"><LoadingRows /></div> :
          rows.length === 0 ? <div className="p-4"><EmptyState icon={CreditCard} title="No payments here" description="Recorded payments appear here with their receipts." /></div> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Receipt</TableHead><TableHead>Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}
                <TableHead>Date</TableHead><TableHead>Method</TableHead><TableHead>Applied to</TableHead>
                <TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead><TableHead className="w-10" />
              </TableRow></TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const refundsOk = can("refunds.manage") && branchOk(p.hostel_id);
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="pl-4"><Link to={`/payments/${p.id}/receipt`} target="_blank" className="font-mono text-sm hover:underline">{p.receipt_number}</Link></TableCell>
                      <TableCell className="text-sm"><Link to={`/residents/${p.resident_id}`} className="hover:underline">{dir.get(p.resident_id)?.full_name ?? "…"}</Link></TableCell>
                      {showBranch && <TableCell className="text-sm">{hostelName.get(p.hostel_id)}</TableCell>}
                      <TableCell className="text-sm">{fmtDate(p.paid_on)}</TableCell>
                      <TableCell className="text-sm">{methodLabel(p.method)}{p.reference && <div className="font-mono text-xs text-muted-foreground">{p.reference}</div>}</TableCell>
                      <TableCell className="text-sm">
                        {p.purpose === "deposit" ? "Security deposit" : p.payment_allocations.map((a) => (
                          <Link key={a.invoice?.id} to={`/invoices/${a.invoice?.id}`} className="mr-2 font-mono text-xs hover:underline">{a.invoice?.invoice_number}</Link>
                        ))}
                        {p.status === "completed" && Number(p.unallocated) > 0 && <div className="text-xs text-blue-700">{money(p.unallocated)} credit</div>}
                      </TableCell>
                      <TableCell className={`text-right tabular-nums ${p.status === "voided" ? "text-muted-foreground line-through" : ""}`}>{money(p.amount)}</TableCell>
                      <TableCell><StatusBadge status={p.status} />{p.status === "voided" && <div className="mt-0.5 max-w-40 truncate text-xs text-muted-foreground" title={p.void_reason ?? ""}>{p.void_reason}</div>}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Payment actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild><Link to={`/payments/${p.id}/receipt`} target="_blank"><Printer className="size-4" />Print receipt</Link></DropdownMenuItem>
                            {refundsOk && p.status === "completed" && p.purpose === "invoice" && Number(p.unallocated) > 0 && (
                              <DropdownMenuItem onClick={() => setRefunding({ id: p.id, receipt_number: p.receipt_number, unallocated: Number(p.unallocated) })}><Undo2 className="size-4" />Refund credit</DropdownMenuItem>
                            )}
                            {refundsOk && p.status === "completed" && p.method !== "deposit_adjustment" && (
                              <DropdownMenuItem className="text-destructive" onClick={() => setVoiding({ id: p.id, receipt_number: p.receipt_number })}><XCircle className="size-4" />Void payment</DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
      </CardContent></Card>

      <RecordPaymentDialog open={record} onOpenChange={setRecord} />
      <RefundCreditDialog open={!!refunding} onOpenChange={(o) => !o && setRefunding(null)} payment={refunding} />
      <ReasonDialog open={!!voiding} onOpenChange={(o) => !o && setVoiding(null)} destructive confirmLabel="Void payment"
        title={`Void ${voiding?.receipt_number}?`}
        description="Use this for a bounced cheque or a payment recorded by mistake. The receipt stays on record, marked void, and the invoices it paid become due again."
        onSubmit={async (reason) => { unwrap(await supabase.rpc("void_payment", { p_payment_id: voiding!.id, p_reason: reason })); toast.success("Payment voided"); refresh(); }} />
    </>
  );
}
