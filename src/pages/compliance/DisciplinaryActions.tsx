import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, FilePlus2, Gavel, Receipt, Scale, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAttendanceResidents } from "@/hooks/use-attendance-data";
import { useComplianceRealtime, useDisciplinaryActions } from "@/hooks/use-compliance-data";
import { useMoney } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import { actionTypeLabel, type DisciplinaryAction } from "@/lib/compliance-types";

export default function DisciplinaryActions() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const money = useMoney();
  useComplianceRealtime(org?.id);

  const actions = useDisciplinaryActions(scope);
  const residents = useAttendanceResidents(scope);

  const canManage = can("discipline.manage");
  const canBill = can("invoices.manage");

  const [search, setSearch] = useState("");
  const [appealTarget, setAppealTarget] = useState<{ act: DisciplinaryAction; decision: "upheld" | "overturned" } | null>(null);
  const [appealNotes, setAppealNotes] = useState("");

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);

  const invalidate = [
    ["org", org?.id, "discipline"],
    ["org", org?.id, "violations"],
    ["org", org?.id, "compliance"],
    ["org", org?.id, "invoices"],
  ];

  const billFine = useActionMutation(
    (actionId: string) => supabase.rpc("bill_disciplinary_fine", { p_action_id: actionId }),
    { invalidate, success: "Fine billed to resident invoice" },
  );

  const completeAct = useActionMutation(
    (args: { id: string; status: "completed" | "waived" }) =>
      supabase.rpc("complete_disciplinary_action", { p_action_id: args.id, p_status: args.status }),
    { invalidate, success: "Disciplinary action updated" },
  );

  const decideAppeal = useActionMutation(
    () =>
      supabase.rpc("decide_disciplinary_appeal", {
        p_action_id: appealTarget!.act.id,
        p_decision: appealTarget!.decision,
        p_notes: appealNotes.trim() || undefined,
      }),
    {
      invalidate,
      success: "Appeal decision recorded",
      onSuccess: () => {
        setAppealTarget(null);
        setAppealNotes("");
      },
    },
  );

  const list = actions.data ?? [];
  const appeals = list.filter((a) => a.status === "appealed");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((a) => {
      if (!q) return true;
      const res = residentMap.get(a.resident_id);
      return `${a.action_number} ${a.summary} ${res?.full_name ?? ""} ${res?.resident_code ?? ""}`.toLowerCase().includes(q);
    });
  }, [list, search, residentMap]);

  const pendingFineTotal = list
    .filter((a) => a.fine_status === "pending" || a.fine_status === "billed")
    .reduce((acc, a) => acc + Number(a.fine_amount), 0);

  return (
    <>
      <PageHeader
        title="Disciplinary Actions"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · warnings, fines, appeals and fine billing`}
        actions={<Button variant="outline" asChild><Link to="/violations">Rule violations</Link></Button>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active actions" icon={Gavel} value={list.filter((a) => a.status === "active" || a.status === "upheld").length} />
        <StatCard label="Pending appeals" icon={Scale} tone={appeals.length ? "warning" : "default"} value={appeals.length} />
        <StatCard label="Outstanding fines" icon={Receipt} value={money(pendingFineTotal)} />
      </div>

      <Tabs defaultValue="all" className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="all">All actions ({list.length})</TabsTrigger>
            <TabsTrigger value="appeals">Appeals ({appeals.length})</TabsTrigger>
          </TabsList>
          <Input className="max-w-xs bg-white" placeholder="Search resident, ACT # or summary…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <TabsContent value="all" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {actions.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
                actions.error ? <div className="p-6"><QueryError error={actions.error} /></div> :
                filtered.length === 0 ? <EmptyState icon={Gavel} title="No disciplinary actions yet" description="Issue warnings, fines or restrictions from the Rule Violations page." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Type & Summary</TableHead>
                      <TableHead>Fine</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((a) => {
                      const res = residentMap.get(a.resident_id);
                      return (
                        <TableRow key={a.id}>
                          <TableCell>
                            <p className="font-mono text-xs font-medium">{a.action_number}</p>
                            <p className="text-xs text-muted-foreground">{fmtDateTime(a.issued_at)}</p>
                          </TableCell>
                          <TableCell>
                            <Link to={`/residents/${a.resident_id}`} className="font-medium hover:underline">{res?.full_name ?? "Resident"}</Link>
                          </TableCell>
                          <TableCell className="max-w-sm">
                            <p className="text-sm font-medium">{actionTypeLabel(a.action_type)}</p>
                            <p className="line-clamp-2 text-xs text-muted-foreground">{a.summary}</p>
                          </TableCell>
                          <TableCell className="text-sm">
                            {Number(a.fine_amount) > 0 ? (
                              <div className="space-y-1">
                                <p className="font-medium tabular-nums">{money(Number(a.fine_amount))}</p>
                                <StatusBadge status={a.fine_status} />
                                {a.invoice_id && (
                                  <Link to={`/invoices/${a.invoice_id}`} className="block text-xs text-primary hover:underline">View invoice</Link>
                                )}
                              </div>
                            ) : "—"}
                          </TableCell>
                          <TableCell><StatusBadge status={a.status} /></TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {canBill && a.fine_status === "pending" && a.status !== "overturned" && a.status !== "waived" && (
                                <Button size="sm" variant="outline" disabled={billFine.isPending} onClick={() => billFine.mutate(a.id)}>
                                  <FilePlus2 className="size-3.5" />Bill fine
                                </Button>
                              )}
                              {canManage && a.status === "appealed" && (
                                <>
                                  <Button size="sm" variant="outline" onClick={() => setAppealTarget({ act: a, decision: "upheld" })}>Uphold</Button>
                                  <Button size="sm" onClick={() => setAppealTarget({ act: a, decision: "overturned" })}>Overturn</Button>
                                </>
                              )}
                              {canManage && (a.status === "active" || a.status === "upheld") && (
                                <>
                                  <Button size="sm" variant="ghost" disabled={completeAct.isPending} onClick={() => completeAct.mutate({ id: a.id, status: "completed" })}>
                                    Complete
                                  </Button>
                                  <Button size="sm" variant="ghost" disabled={completeAct.isPending} onClick={() => completeAct.mutate({ id: a.id, status: "waived" })}>
                                    Waive
                                  </Button>
                                </>
                              )}
                            </div>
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

        <TabsContent value="appeals" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {appeals.length === 0 ? <EmptyState icon={Scale} title="No pending appeals" description="Appeals submitted by residents or verified guardians appear here." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Appeal notes</TableHead>
                      <TableHead className="text-right">Decision</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {appeals.map((a) => {
                      const res = residentMap.get(a.resident_id);
                      return (
                        <TableRow key={a.id}>
                          <TableCell>
                            <p className="font-mono text-xs font-medium">{a.action_number}</p>
                            <p className="text-xs text-muted-foreground">{actionTypeLabel(a.action_type)}</p>
                          </TableCell>
                          <TableCell className="font-medium">{res?.full_name ?? "Resident"}</TableCell>
                          <TableCell className="max-w-md text-sm">
                            <p>{a.appeal_notes}</p>
                            <p className="text-xs text-muted-foreground">Submitted {fmtDateTime(a.appealed_at)}</p>
                          </TableCell>
                          <TableCell className="text-right">
                            {canManage && (
                              <div className="inline-flex gap-1.5">
                                <Button size="sm" variant="outline" onClick={() => setAppealTarget({ act: a, decision: "upheld" })}>
                                  <CheckCircle2 className="size-3.5" />Uphold
                                </Button>
                                <Button size="sm" onClick={() => setAppealTarget({ act: a, decision: "overturned" })}>
                                  <XCircle className="size-3.5" />Overturn
                                </Button>
                              </div>
                            )}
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
      </Tabs>

      <Dialog open={!!appealTarget} onOpenChange={(o) => !o && setAppealTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{appealTarget?.decision === "overturned" ? "Overturn disciplinary action" : "Uphold disciplinary action"}</DialogTitle>
            <DialogDescription>
              {appealTarget?.act.action_number} · {residentMap.get(appealTarget?.act.resident_id ?? "")?.full_name}
              {appealTarget?.decision === "overturned" ? " — Any unbilled pending fine will be waived." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="appeal-dec-notes">Decision notes (optional)</Label>
            <Textarea id="appeal-dec-notes" value={appealNotes} onChange={(e) => setAppealNotes(e.target.value)} placeholder="Explain the appeal decision" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppealTarget(null)}>Cancel</Button>
            <Button disabled={decideAppeal.isPending} onClick={() => decideAppeal.mutate(undefined)}>
              {decideAppeal.isPending ? "Saving…" : appealTarget?.decision === "overturned" ? "Confirm overturn" : "Confirm uphold"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
