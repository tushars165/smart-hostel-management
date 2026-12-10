import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle, Ban, CheckCircle2, Clock, DoorOpen, Eye, FileText, LogIn, LogOut, QrCode, XCircle,
} from "lucide-react";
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
import { QrCodeSvg } from "@/components/common/QrCodeSvg";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import {
  useAttendanceRealtime, useAttendanceResidents, useLeaveRequests, useLeaveReturns, useOutpasses,
} from "@/hooks/use-attendance-data";
import { openSignedFile } from "@/hooks/use-resident-data";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import { leaveTypeLabel, type LeaveRequest, type Outpass } from "@/lib/attendance-types";

export default function LeaveOutpass() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  useAttendanceRealtime(org?.id);

  const requests = useLeaveRequests(scope);
  const outpasses = useOutpasses(scope);
  const returns = useLeaveReturns(scope);
  const residents = useAttendanceResidents(scope);

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [inspectReq, setInspectReq] = useState<LeaveRequest | null>(null);
  const [decision, setDecision] = useState<{ req: LeaveRequest; choice: "approved" | "rejected" } | null>(null);
  const [remarks, setRemarks] = useState("");
  const [viewOutpass, setViewOutpass] = useState<Outpass | null>(null);
  const [revoking, setRevoking] = useState<Outpass | null>(null);
  const [revokeReason, setRevokeReason] = useState("");

  const canApprove = can("leave.approve");
  const canVerify = can("outpass.verify") || can("attendance.record");

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);
  const outpassByLeave = useMemo(() => new Map((outpasses.data ?? []).map((o) => [o.leave_request_id, o])), [outpasses.data]);
  const leaveById = useMemo(() => new Map((requests.data ?? []).map((r) => [r.id, r])), [requests.data]);

  const invalidate = [
    ["org", org?.id, "leave"],
    ["org", org?.id, "outpasses"],
    ["org", org?.id, "attendance"],
    ["org", org?.id, "attendance-summary"],
    ["org", org?.id, "presence"],
    ["org", org?.id, "exceptions"],
  ];

  const decideMut = useActionMutation(
    () =>
      supabase.rpc("decide_leave_warden", {
        p_leave_request_id: decision!.req.id,
        p_decision: decision!.choice,
        p_remarks: remarks.trim() || undefined,
      }),
    {
      invalidate,
      success: (res) => {
        const r = res as { status?: string; outpass_code?: string };
        return r.status === "approved" ? `Leave approved · Outpass ${r.outpass_code} issued` : "Leave rejected";
      },
      onSuccess: () => {
        setDecision(null);
        setRemarks("");
        setInspectReq(null);
      },
    },
  );

  const scanOpMut = useActionMutation(
    (args: { token: string; action: "check_out" | "check_in" }) =>
      supabase.rpc("scan_qr_gate", {
        p_org: org!.id,
        p_qr_token: args.token,
        p_action: args.action,
      }),
    {
      invalidate,
      success: (r) => ((r as { event_type?: string } | null)?.event_type === "check_out" ? "Gate exit verified" : "Return recorded"),
    },
  );

  const revokeMut = useActionMutation(
    () =>
      supabase.rpc("revoke_outpass", {
        p_outpass_id: revoking!.id,
        p_reason: revokeReason.trim(),
      }),
    {
      invalidate,
      success: "Outpass revoked",
      onSuccess: () => {
        setRevoking(null);
        setRevokeReason("");
      },
    },
  );

  const reqs = requests.data ?? [];
  const ops = outpasses.data ?? [];

  const counts = useMemo(
    () => ({
      pendingGuardian: reqs.filter((r) => r.status === "pending_guardian").length,
      pendingWarden: reqs.filter((r) => r.status === "pending_warden").length,
      activeOutpasses: ops.filter((o) => o.status === "active" || o.status === "used_exit").length,
      overdue: reqs.filter((r) => r.status === "overdue_return").length,
    }),
    [reqs, ops],
  );

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reqs.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (q) {
        const res = residentMap.get(r.resident_id);
        const hay = `${r.request_number} ${r.destination} ${res?.full_name ?? ""} ${res?.resident_code ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reqs, statusFilter, search, residentMap]);

  return (
    <>
      <PageHeader
        title="Leave & Outpass"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · guardian-first approvals and expiring QR outpasses`}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Pending guardian" icon={Clock} tone="warning" value={counts.pendingGuardian} />
        <StatCard label="Pending warden" icon={DoorOpen} tone={counts.pendingWarden ? "warning" : "default"} value={counts.pendingWarden} />
        <StatCard label="Active outpasses" icon={QrCode} tone="success" value={counts.activeOutpasses} />
        <StatCard label="Overdue returns" icon={AlertTriangle} tone={counts.overdue ? "danger" : "default"} value={counts.overdue} />
      </div>

      <Tabs defaultValue="requests" className="mt-6">
        <TabsList className="flex-wrap">
          <TabsTrigger value="requests">Leave requests ({reqs.length})</TabsTrigger>
          <TabsTrigger value="outpasses">Outpasses ({ops.length})</TabsTrigger>
          <TabsTrigger value="returns">Return records ({returns.data?.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="requests" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs value={statusFilter} onValueChange={setStatusFilter}>
              <TabsList className="flex-wrap">
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="pending_warden">Needs warden ({counts.pendingWarden})</TabsTrigger>
                <TabsTrigger value="pending_guardian">Awaiting guardian</TabsTrigger>
                <TabsTrigger value="approved">Approved</TabsTrigger>
                <TabsTrigger value="overdue_return">Overdue</TabsTrigger>
                <TabsTrigger value="completed">Completed</TabsTrigger>
                <TabsTrigger value="rejected">Rejected</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input className="max-w-xs bg-white" placeholder="Search resident, request # or destination…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          <Card>
            <CardContent className="p-0">
              {requests.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
                requests.error ? <div className="p-6"><QueryError error={requests.error} /></div> :
                filteredRequests.length === 0 ? <EmptyState icon={DoorOpen} title="No leave requests" description="Requests submitted from the resident portal appear here." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Request</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Type & Destination</TableHead>
                      <TableHead>Schedule</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Outpass</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRequests.map((lr) => {
                      const res = residentMap.get(lr.resident_id);
                      const op = outpassByLeave.get(lr.id);
                      return (
                        <TableRow key={lr.id}>
                          <TableCell>
                            <p className="font-mono text-xs font-medium">{lr.request_number}</p>
                            <p className="text-xs text-muted-foreground">{hostelMap.get(lr.hostel_id) ?? "—"}</p>
                          </TableCell>
                          <TableCell>
                            <Link to={`/residents/${lr.resident_id}`} className="font-medium hover:underline">{res?.full_name ?? "Resident"}</Link>
                            {res?.room && <p className="text-xs text-muted-foreground">{res.room}</p>}
                          </TableCell>
                          <TableCell className="text-sm">
                            <p className="font-medium">{leaveTypeLabel(lr.leave_type)}</p>
                            <p className="text-xs text-muted-foreground">{lr.destination}</p>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <p>Out: {fmtDateTime(lr.departure_time)}</p>
                            <p>Back: {fmtDateTime(lr.expected_return)}</p>
                            {lr.outside_default_timings && (
                              <p className="mt-0.5 font-medium text-rose-600">
                                Outside default timings{lr.guardian_timing_approved ? " · Guardian OK" : ""}
                              </p>
                            )}
                          </TableCell>
                          <TableCell><StatusBadge status={lr.status} /></TableCell>
                          <TableCell>
                            {op ? (
                              <Button size="sm" variant="ghost" className="h-7 gap-1 font-mono text-xs" onClick={() => setViewOutpass(op)}>
                                <QrCode className="size-3.5" />{op.outpass_code}
                              </Button>
                            ) : "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex gap-1.5">
                              <Button size="icon" variant="ghost" aria-label="View details" onClick={() => setInspectReq(lr)}>
                                <Eye className="size-4" />
                              </Button>
                              {canApprove && lr.status === "pending_warden" && (
                                <>
                                  <Button size="sm" onClick={() => setDecision({ req: lr, choice: "approved" })}>
                                    <CheckCircle2 className="size-3.5" />Approve
                                  </Button>
                                  <Button size="sm" variant="outline" onClick={() => setDecision({ req: lr, choice: "rejected" })}>
                                    <XCircle className="size-3.5" />Reject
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

        <TabsContent value="outpasses" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {outpasses.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                ops.length === 0 ? <EmptyState icon={QrCode} title="No outpasses issued" description="An expiring QR outpass is generated when both guardian and warden approve a leave request." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Outpass</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Validity window</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Gate timestamps</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ops.map((op) => {
                      const res = residentMap.get(op.resident_id);
                      return (
                        <TableRow key={op.id}>
                          <TableCell className="font-mono text-xs font-medium">{op.outpass_code}</TableCell>
                          <TableCell className="font-medium">{res?.full_name ?? "Resident"}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <p>{fmtDateTime(op.valid_from)}</p>
                            <p>to {fmtDateTime(op.valid_until)}</p>
                          </TableCell>
                          <TableCell><StatusBadge status={op.status} /></TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <p>Exit: {fmtDateTime(op.exit_logged_at)}</p>
                            <p>Return: {fmtDateTime(op.return_logged_at)}</p>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex gap-1.5">
                              <Button size="sm" variant="outline" onClick={() => setViewOutpass(op)}>
                                <QrCode className="size-3.5" />QR
                              </Button>
                              {canVerify && op.status === "active" && (
                                <Button size="sm" disabled={scanOpMut.isPending} onClick={() => scanOpMut.mutate({ token: op.qr_token, action: "check_out" })}>
                                  <LogOut className="size-3.5" />Verify exit
                                </Button>
                              )}
                              {canVerify && op.status === "used_exit" && (
                                <Button size="sm" disabled={scanOpMut.isPending} onClick={() => scanOpMut.mutate({ token: op.qr_token, action: "check_in" })}>
                                  <LogIn className="size-3.5" />Record return
                                </Button>
                              )}
                              {(canApprove || canVerify) && op.status === "active" && (
                                <Button size="sm" variant="ghost" onClick={() => setRevoking(op)}>
                                  <Ban className="size-3.5 text-destructive" />
                                </Button>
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

        <TabsContent value="returns" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {returns.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                (returns.data ?? []).length === 0 ? <EmptyState icon={LogIn} title="No return records yet" description="Completed outpass returns appear here with late-minute tracking." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Resident</TableHead>
                      <TableHead>Request</TableHead>
                      <TableHead>Expected return</TableHead>
                      <TableHead>Actual return</TableHead>
                      <TableHead>Timeliness</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {returns.data!.map((ret) => {
                      const res = residentMap.get(ret.resident_id);
                      const lr = leaveById.get(ret.leave_request_id);
                      return (
                        <TableRow key={ret.id}>
                          <TableCell className="font-medium">{res?.full_name ?? "Resident"}</TableCell>
                          <TableCell className="font-mono text-xs">{lr?.request_number ?? "—"}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{fmtDateTime(ret.expected_return)}</TableCell>
                          <TableCell className="text-sm">{fmtDateTime(ret.actual_return)}</TableCell>
                          <TableCell>
                            {ret.was_late ? (
                              <StatusBadge status="overdue_return" />
                            ) : (
                              <StatusBadge status="completed" />
                            )}
                            {ret.was_late && <span className="ml-2 text-xs text-red-700">{ret.late_minutes} min late</span>}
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

      {inspectReq && (
        <LeaveDetailDialog
          req={inspectReq}
          residentName={residentMap.get(inspectReq.resident_id)?.full_name ?? "Resident"}
          outpass={outpassByLeave.get(inspectReq.id) ?? null}
          onClose={() => setInspectReq(null)}
          canApprove={canApprove}
          onDecide={(choice) => setDecision({ req: inspectReq, choice })}
        />
      )}

      <Dialog open={!!decision} onOpenChange={(o) => !o && setDecision(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{decision?.choice === "approved" ? "Approve leave request" : "Reject leave request"}</DialogTitle>
            <DialogDescription>
              {decision?.req.request_number} · {residentMap.get(decision?.req.resident_id ?? "")?.full_name}
              {decision?.choice === "approved" ? " — An expiring QR outpass will be issued immediately." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="warden-remarks">Remarks {decision?.choice === "rejected" ? "(recommended)" : "(optional)"}</Label>
            <Textarea id="warden-remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Add note for resident & guardian" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecision(null)}>Cancel</Button>
            <Button
              variant={decision?.choice === "rejected" ? "destructive" : "default"}
              disabled={decideMut.isPending}
              onClick={() => decideMut.mutate(undefined)}
            >
              {decideMut.isPending ? "Saving…" : decision?.choice === "approved" ? "Approve & issue outpass" : "Reject request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewOutpass} onOpenChange={(o) => !o && setViewOutpass(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Digital Outpass · {viewOutpass?.outpass_code}</DialogTitle>
            <DialogDescription>{residentMap.get(viewOutpass?.resident_id ?? "")?.full_name}</DialogDescription>
          </DialogHeader>
          {viewOutpass && (
            <div className="flex flex-col items-center gap-4 py-2">
              <QrCodeSvg value={viewOutpass.qr_token} size={190} showToken />
              <div className="w-full space-y-1.5 rounded-lg border bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Status</span>
                  <StatusBadge status={viewOutpass.status} />
                </div>
                <div className="flex justify-between"><span className="text-muted-foreground">Valid from</span><span>{fmtDateTime(viewOutpass.valid_from)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Valid until</span><span>{fmtDateTime(viewOutpass.valid_until)}</span></div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!revoking} onOpenChange={(o) => !o && setRevoking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke outpass {revoking?.outpass_code}</DialogTitle>
            <DialogDescription>The QR pass will immediately fail verification at the gate.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="revoke-reason">Reason</Label>
            <Input id="revoke-reason" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} placeholder="e.g. Curfew restriction" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevoking(null)}>Cancel</Button>
            <Button variant="destructive" disabled={revokeReason.trim().length < 3 || revokeMut.isPending} onClick={() => revokeMut.mutate(undefined)}>
              {revokeMut.isPending ? "Revoking…" : "Revoke outpass"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function LeaveDetailDialog({
  req,
  residentName,
  outpass,
  onClose,
  canApprove,
  onDecide,
}: {
  req: LeaveRequest;
  residentName: string;
  outpass: Outpass | null;
  onClose: () => void;
  canApprove: boolean;
  onDecide: (choice: "approved" | "rejected") => void;
}) {
  const approvals = useQuery({
    queryKey: ["leave-approvals", req.id],
    queryFn: async () =>
      unwrap(await supabase.from("leave_approvals").select("*").eq("leave_request_id", req.id).order("decided_at")),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{req.request_number}</span>
            <StatusBadge status={req.status} />
          </DialogTitle>
          <DialogDescription>{residentName} · {leaveTypeLabel(req.leave_type)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 rounded-lg border bg-slate-50 p-3 sm:grid-cols-2">
            <div><p className="text-xs text-muted-foreground">Destination</p><p className="font-medium">{req.destination}</p></div>
            <div><p className="text-xs text-muted-foreground">Contact during leave</p><p className="font-medium">{req.contact_during_leave}</p></div>
            <div><p className="text-xs text-muted-foreground">Departure</p><p>{fmtDateTime(req.departure_time)}</p></div>
            <div><p className="text-xs text-muted-foreground">Expected return</p><p>{fmtDateTime(req.expected_return)}</p></div>
            <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Reason</p><p>{req.reason}</p></div>
            {req.supporting_doc_path && (
              <div className="sm:col-span-2">
                <Button size="sm" variant="outline" onClick={() => openSignedFile(req.supporting_doc_path!).catch((e) => toast.error(errorMessage(e)))}>
                  <FileText className="size-3.5" />Open supporting document
                </Button>
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Approval trail</p>
            {(approvals.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">Awaiting guardian decision.</p>
            ) : (
              <ul className="space-y-2">
                {approvals.data!.map((a) => (
                  <li key={a.id} className="flex items-start justify-between rounded-lg border p-2.5 text-xs">
                    <div>
                      <p className="font-medium capitalize">{a.stage} · {a.decision}</p>
                      {a.remarks && <p className="text-muted-foreground">{a.remarks}</p>}
                    </div>
                    <span className="text-muted-foreground">{fmtDateTime(a.decided_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {outpass && (
            <div className="flex items-center justify-between rounded-lg border p-3 text-xs">
              <div>
                <p className="font-mono font-medium">{outpass.outpass_code}</p>
                <p className="text-muted-foreground">Valid until {fmtDateTime(outpass.valid_until)}</p>
              </div>
              <StatusBadge status={outpass.status} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {canApprove && req.status === "pending_warden" && (
            <>
              <Button variant="outline" onClick={() => onDecide("rejected")}>Reject</Button>
              <Button onClick={() => onDecide("approved")}>Approve</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
