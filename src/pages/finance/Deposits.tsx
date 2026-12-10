import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { HandCoins, Landmark, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { round2 } from "@/lib/finance-types";
import { useMoney, useResidentDirectory } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { CollectDepositDialog, Field, ResidentSelect, SettleDepositDialog, useRefreshOrg, type DepositRow } from "./FinanceDialogs";

type Filter = "open" | "pending" | "held" | "settled" | "all";

export default function Deposits() {
  const org = useOrg();
  const { can } = useWorkspace();
  const money = useMoney();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const [filter, setFilter] = useState<Filter>("open");
  const [search, setSearch] = useState("");
  const [collect, setCollect] = useState<DepositRow | null>(null);
  const [settle, setSettle] = useState<DepositRow | null>(null);
  const [opening, setOpening] = useState(false);
  const branchOk = (h: string) => org.roles.some((r) => r.scope === "organization" || r.hostel_id === h);

  const list = useQuery({
    queryKey: ["org", org.id, "finance", "deposits", scope],
    queryFn: async () => {
      let q = supabase.from("security_deposits")
        .select("*")
        .eq("organization_id", org.id);
      if (scope) q = q.eq("hostel_id", scope);
      return unwrap(await q.order("created_at", { ascending: false }));
    },
  });
  const dir = useResidentDirectory((list.data ?? []).map((d) => d.resident_id));
  const all = (list.data ?? []).map((d) => ({ ...d, resident: dir.get(d.resident_id) ?? null }));
  const held = (d: (typeof all)[number]) => round2(Number(d.amount_collected) - Number(d.amount_deducted) - Number(d.amount_adjusted) - Number(d.amount_refunded));
  const s = search.trim().toLowerCase();
  const rows = all.filter((d) => (filter === "all" || (filter === "open" ? d.status !== "settled" : d.status === filter))
    && (!s || [d.resident?.full_name, d.resident?.resident_code].some((x) => x?.toLowerCase().includes(s))));
  const open = all.filter((d) => d.status !== "settled");
  const hostelName = new Map(hostels.map((h) => [h.id, h.name]));
  const showBranch = !scope && hostels.length > 1;

  return (
    <>
      <PageHeader title="Security Deposits" description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · opened automatically when a resident is given a bed`}
        actions={can("deposits.manage") && <Button variant="outline" onClick={() => setOpening(true)}><Plus className="size-4" />Open deposit</Button>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Held" icon={Landmark} value={money(open.reduce((t, d) => t + held(d), 0))} hint={`${open.filter((d) => d.status === "held").length} resident(s)`} />
        <StatCard label="Still to collect" icon={HandCoins} tone="warning" value={money(open.reduce((t, d) => t + Number(d.amount_required) - Number(d.amount_collected), 0))}
          hint={`${open.filter((d) => Number(d.amount_collected) < Number(d.amount_required)).length} resident(s)`} />
        <StatCard label="Waiting to settle" icon={Landmark} tone={open.some((d) => d.resident && !d.resident.has_active_bed) ? "danger" : "default"}
          value={open.filter((d) => d.resident && !d.resident.has_active_bed).length} hint="Moved out with the deposit not yet settled" />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="pending">Not collected</TabsTrigger>
            <TabsTrigger value="held">Held</TabsTrigger>
            <TabsTrigger value="settled">Settled</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-64">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input placeholder="Resident" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <Card className="py-0"><CardContent className="p-0">
        {list.error ? <div className="p-4"><QueryError error={list.error} /></div> : list.isLoading ? <div className="p-4"><LoadingRows /></div> :
          rows.length === 0 ? <div className="p-4"><EmptyState icon={Landmark} title="No deposits here" /></div> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}
                <TableHead className="text-right">Required</TableHead><TableHead className="text-right">Collected</TableHead>
                <TableHead className="text-right">Held</TableHead><TableHead>Status</TableHead><TableHead className="pr-4 text-right">Action</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rows.map((d) => {
                  const movedOut = !!d.resident && !d.resident.has_active_bed;
                  const canCollect = (can("deposits.manage") || can("payments.record")) && branchOk(d.hostel_id) && Number(d.amount_collected) < Number(d.amount_required);
                  const canSettle = can("deposits.manage") && branchOk(d.hostel_id) && movedOut;
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="pl-4">
                        <Link to={`/residents/${d.resident_id}`} className="font-medium hover:underline">{d.resident?.full_name}</Link>
                        <div className="text-xs text-muted-foreground"><span className="font-mono">{d.resident?.resident_code}</span>{movedOut && d.status !== "settled" ? <span className="ml-2 text-destructive">Moved out{d.resident?.left_on ? ` ${fmtDate(d.resident.left_on)}` : ""}</span> : null}</div>
                      </TableCell>
                      {showBranch && <TableCell className="text-sm">{hostelName.get(d.hostel_id)}</TableCell>}
                      <TableCell className="text-right tabular-nums">{money(d.amount_required)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(d.amount_collected)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {d.status === "settled" ? (
                          <span className="text-xs text-muted-foreground">
                            {Number(d.amount_deducted) > 0 && <div>Deducted {money(d.amount_deducted)}</div>}
                            {Number(d.amount_adjusted) > 0 && <div>To dues {money(d.amount_adjusted)}</div>}
                            <div>Refunded {money(d.amount_refunded)}</div>
                          </span>
                        ) : money(held(d))}
                      </TableCell>
                      <TableCell><StatusBadge status={d.status} /></TableCell>
                      <TableCell className="pr-4 text-right">
                        {d.status !== "settled" && (
                          <div className="flex justify-end gap-2">
                            {canCollect && <Button size="sm" variant="outline" onClick={() => setCollect(d)}>Collect</Button>}
                            {canSettle && <Button size="sm" onClick={() => setSettle(d)}>Settle</Button>}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
      </CardContent></Card>
      <p className="mt-2 text-xs text-muted-foreground">A deposit can be settled once the resident's bed allocation has ended.</p>

      <CollectDepositDialog open={!!collect} onOpenChange={(o) => !o && setCollect(null)} deposit={collect} />
      <SettleDepositDialog open={!!settle} onOpenChange={(o) => !o && setSettle(null)} deposit={settle} />
      <OpenDepositDialog open={opening} onOpenChange={setOpening} />
    </>
  );
}

function OpenDepositDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshOrg();
  const [resident, setResident] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    const { error } = await supabase.rpc("open_security_deposit", { p_resident_id: resident, p_amount: Number(amount) });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Deposit opened");
    refresh();
    onOpenChange(false);
    setResident(""); setAmount("");
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open a deposit</DialogTitle>
          <DialogDescription>Deposits open automatically when a resident gets a bed with a deposit amount. Use this for a resident whose deposit is missing or was settled.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Resident"><div><ResidentSelect value={resident} onChange={setResident} /></div></Field>
          <Field label="Deposit amount"><Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !resident || amount === "" || Number(amount) < 0} onClick={submit}>Open deposit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
