import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  Activity, AlertTriangle, CheckCircle2, Clock, DoorOpen, FileText, Paperclip, Plus, QrCode, RefreshCw, ShieldAlert, XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { QrCodeSvg } from "@/components/common/QrCodeSvg";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import {
  uploadLeaveDocument, useGuardianAttendancePortal, useResidentAttendancePortal,
} from "@/hooks/use-attendance-data";
import { checkFile, openSignedFile } from "@/hooks/use-resident-data";
import { fmtDateTime } from "@/lib/format";
import { exceptionTypeLabel, LEAVE_TYPES, leaveTypeLabel, methodLabel, type LeaveType, type ResidentAttendancePortal } from "@/lib/attendance-types";

export function ResidentAttendanceLeaveSection({ orgId }: { orgId: string }) {
  const q = useResidentAttendancePortal();
  const [applyOpen, setApplyOpen] = useState(false);
  const [viewPass, setViewPass] = useState<ResidentAttendancePortal["leave_requests"][number]["outpass"] | null>(null);

  const rotateQr = useActionMutation(
    (residentId: string) => supabase.rpc("rotate_resident_qr", { p_resident_id: residentId }),
    { invalidate: [["portal", "resident-attendance"]], success: "QR pass rotated" },
  );

  const cancelLeave = useActionMutation(
    (leaveId: string) => supabase.rpc("cancel_leave_request", { p_leave_request_id: leaveId }),
    { invalidate: [["portal", "resident-attendance"]], success: "Leave request cancelled" },
  );

  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const data = q.data?.find((x) => x.organization_id === orgId);
  if (!data) return null;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><QrCode className="size-4" />Gate QR pass</CardTitle>
          <CardDescription>Show this QR at the hostel gate for check-in & check-out</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3">
          {data.qr_token ? <QrCodeSvg value={data.qr_token} size={156} showToken /> : <p className="text-sm text-muted-foreground">No QR token yet.</p>}
          <div className="flex w-full items-center justify-between pt-2 text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">
              Status: <StatusBadge status={data.presence?.status ?? "inside"} />
            </span>
            <Button size="sm" variant="outline" disabled={rotateQr.isPending} onClick={() => rotateQr.mutate(data.resident_id)}>
              <RefreshCw className="size-3.5" />Rotate QR
            </Button>
          </div>
          {data.presence?.expected_return_at && (
            <p className="w-full text-xs text-muted-foreground">Expected return: {fmtDateTime(data.presence.expected_return_at)}</p>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader className="flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2"><DoorOpen className="size-4" />Leave & outpasses</CardTitle>
            <CardDescription>
              Requires guardian approval first, then warden approval to unlock your digital QR outpass.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setApplyOpen(true)}><Plus className="size-4" />Apply for leave</Button>
        </CardHeader>
        <CardContent>
          {!data.has_verified_guardian && (
            <p className="mb-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
              Your guardian must be verified by the hostel office before they can approve leave requests.
            </p>
          )}
          {data.leave_requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No leave requests submitted yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Request</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.leave_requests.map((lr) => (
                  <TableRow key={lr.id}>
                    <TableCell>
                      <p className="font-mono text-xs font-medium">{lr.request_number} · {leaveTypeLabel(lr.leave_type)}</p>
                      <p className="text-xs text-muted-foreground">{lr.destination}</p>
                      {lr.rejected_reason && <p className="text-xs text-red-700">{lr.rejected_reason}</p>}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <p>{fmtDateTime(lr.departure_time)}</p>
                      <p>to {fmtDateTime(lr.expected_return)}</p>
                    </TableCell>
                    <TableCell><StatusBadge status={lr.status} /></TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1.5">
                        {lr.outpass && (
                          <Button size="sm" variant="outline" onClick={() => setViewPass(lr.outpass)}>
                            <QrCode className="size-3.5" />{lr.outpass.outpass_code}
                          </Button>
                        )}
                        {(lr.status === "pending_guardian" || lr.status === "pending_warden" || (lr.status === "approved" && lr.outpass?.status === "active")) && (
                          <Button size="sm" variant="ghost" disabled={cancelLeave.isPending} onClick={() => cancelLeave.mutate(lr.id)}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Activity className="size-4" />Recent attendance</CardTitle>
        </CardHeader>
        <CardContent>
          {data.logs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No check-in/out logs yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Remarks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.logs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="text-sm">{fmtDateTime(l.event_time)}</TableCell>
                    <TableCell><StatusBadge status={l.event_type} /></TableCell>
                    <TableCell className="text-sm">{methodLabel(l.recording_method)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{l.remarks ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ApplyLeaveDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        orgId={orgId}
        residentId={data.resident_id}
      />

      <Dialog open={!!viewPass} onOpenChange={(o) => !o && setViewPass(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Outpass · {viewPass?.outpass_code}</DialogTitle>
            <DialogDescription>Present this QR code to the security guard at exit and return.</DialogDescription>
          </DialogHeader>
          {viewPass && (
            <div className="flex flex-col items-center gap-3 py-2">
              <QrCodeSvg value={viewPass.qr_token} size={184} showToken />
              <div className="w-full space-y-1 rounded-lg border bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between"><span className="text-muted-foreground">Status</span><StatusBadge status={viewPass.status} /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Valid from</span><span>{fmtDateTime(viewPass.valid_from)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Valid until</span><span>{fmtDateTime(viewPass.valid_until)}</span></div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ApplyLeaveDialog({
  open,
  onOpenChange,
  orgId,
  residentId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orgId: string;
  residentId: string;
}) {
  const [leaveType, setLeaveType] = useState<LeaveType>("home_visit");
  const [destination, setDestination] = useState("");
  const [departure, setDeparture] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [expectedReturn, setExpectedReturn] = useState(() => new Date(Date.now() + 25 * 3600_000).toISOString().slice(0, 16));
  const [contact, setContact] = useState("");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const mut = useActionMutation(
    async () => {
      let docPath: string | undefined;
      if (file) {
        docPath = await uploadLeaveDocument(orgId, residentId, file);
      }
      return supabase.rpc("submit_leave_request", {
        p_resident_id: residentId,
        p_leave_type: leaveType,
        p_reason: reason.trim(),
        p_destination: destination.trim(),
        p_departure_time: new Date(departure).toISOString(),
        p_expected_return: new Date(expectedReturn).toISOString(),
        p_contact_during_leave: contact.trim(),
        p_supporting_doc_path: docPath,
      });
    },
    {
      invalidate: [["portal", "resident-attendance"]],
      success: "Leave request submitted for guardian approval",
      onSuccess: () => {
        setDestination("");
        setReason("");
        setContact("");
        setFile(null);
        onOpenChange(false);
      },
    },
  );

  const pickFile = (f?: File) => {
    if (!f) return;
    const err = checkFile(f, "document");
    if (err) {
      toast.error(err);
      return;
    }
    setFile(f);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Apply for leave / outpass</DialogTitle>
          <DialogDescription>Your guardian will be asked to approve first, followed by the hostel warden.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Leave type</Label>
              <Select value={leaveType} onValueChange={(v) => setLeaveType(v as LeaveType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {LEAVE_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lv-contact">Contact phone during leave</Label>
              <Input id="lv-contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Mobile number" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lv-dest">Destination</Label>
            <Input id="lv-dest" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Home address / city" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lv-dep">Departure time</Label>
              <Input id="lv-dep" type="datetime-local" value={departure} onChange={(e) => setDeparture(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lv-ret">Expected return</Label>
              <Input id="lv-ret" type="datetime-local" value={expectedReturn} onChange={(e) => setExpectedReturn(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lv-reason">Reason</Label>
            <Textarea id="lv-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for leave" />
          </div>
          <div className="space-y-1.5">
            <Label>Supporting document (optional)</Label>
            <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                <Paperclip className="size-3.5" />{file ? file.name : "Attach PDF or image"}
              </Button>
              {file && <Button type="button" size="sm" variant="ghost" onClick={() => setFile(null)}>Clear</Button>}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={destination.trim().length < 2 || reason.trim().length < 3 || contact.trim().length < 5 || mut.isPending}
            onClick={() => mut.mutate(undefined)}
          >
            {mut.isPending ? "Submitting…" : "Submit request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Guardian Portal: linked residents' attendance, exceptions & leave/outside-timing approvals (verified guardians only). */
export function GuardianAttendanceLeaveSection({
  orgId,
  view = "all",
}: {
  orgId: string;
  view?: "all" | "attendance" | "leave";
}) {
  const q = useGuardianAttendancePortal();
  const [deciding, setDeciding] = useState<{
    id: string; num: string; name: string; choice: "approved" | "rejected";
    outsideTimings?: boolean; timingNote?: string | null;
  } | null>(null);
  const [remarks, setRemarks] = useState("");
  const [approveOutsideTimings, setApproveOutsideTimings] = useState(true);

  const decideMut = useActionMutation(
    () =>
      supabase.rpc("decide_leave_guardian", {
        p_leave_request_id: deciding!.id,
        p_decision: deciding!.choice,
        p_remarks: remarks.trim() || undefined,
        p_approve_outside_timings: deciding?.outsideTimings ? approveOutsideTimings : true,
      }),
    {
      invalidate: [["portal", "guardian-attendance"]],
      success: () => (deciding?.choice === "approved" ? "Approved and forwarded to warden" : "Leave request rejected"),
      onSuccess: () => {
        setDeciding(null);
        setRemarks("");
        setApproveOutsideTimings(true);
      },
    },
  );

  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const items = (q.data ?? []).filter((x) => x.organization_id === orgId);
  if (items.length === 0) return null;

  const pendingApprovals = items.flatMap((res) =>
    res.leave_requests
      .filter((lr) => lr.status === "pending_guardian")
      .map((lr) => ({ ...lr, resident_name: res.full_name })),
  );

  const formatTodayHours = (hours: NonNullable<typeof items[number]["operating_hours"]>) => {
    if (!hours || hours.length === 0) return "Default timings: 06:00 – 22:00";
    const today = new Date().getDay();
    const h = hours.find((x) => x.day_of_week === today) ?? hours[0];
    if (h.is_closed) return "Gate closed today";
    const open = h.opens_at?.slice(0, 5) ?? "06:00";
    const close = (h.curfew_at ?? h.closes_at)?.slice(0, 5) ?? "22:00";
    return `Default gate hours: ${open} – ${close}`;
  };

  return (
    <div className="space-y-6">
      {(view === "all" || view === "leave") && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><DoorOpen className="size-4" />Leave &amp; out-request approvals</CardTitle>
          <CardDescription>Approve or reject leave and after-hours hostel out requests from your linked residents</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {pendingApprovals.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending leave or out requests awaiting your approval.</p>
          ) : (
            <div className="space-y-3">
              {pendingApprovals.map((lr) => (
                <div
                  key={lr.id}
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
                    lr.outside_default_timings ? "border-rose-300 bg-rose-50/70" : "border-orange-200 bg-orange-50/60"
                  }`}
                >
                  <div className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">
                        {lr.resident_name} · <span className="font-mono text-xs">{lr.request_number}</span>
                      </p>
                      {lr.outside_default_timings && (
                        <Badge variant="outline" className="border-rose-300 bg-white text-rose-700">
                          <Clock className="mr-1 size-3" />Outside default timings
                        </Badge>
                      )}
                    </div>
                    <p>{leaveTypeLabel(lr.leave_type)} to <strong>{lr.destination}</strong></p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDateTime(lr.departure_time)} → {fmtDateTime(lr.expected_return)} · Contact: {lr.contact_during_leave}
                    </p>
                    {lr.timing_note && (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-rose-700">
                        <AlertTriangle className="size-3.5 shrink-0" />{lr.timing_note}
                      </p>
                    )}
                    <p className="text-xs text-slate-700">{lr.reason}</p>
                    {lr.supporting_doc_path && (
                      <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => openSignedFile(lr.supporting_doc_path!).catch((e) => toast.error(errorMessage(e)))}>
                        <FileText className="mr-1 size-3" />View attached document
                      </Button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setApproveOutsideTimings(true);
                        setDeciding({
                          id: lr.id, num: lr.request_number, name: lr.resident_name, choice: "rejected",
                          outsideTimings: lr.outside_default_timings, timingNote: lr.timing_note,
                        });
                      }}
                    >
                      <XCircle className="size-4" />Reject
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setApproveOutsideTimings(true);
                        setDeciding({
                          id: lr.id, num: lr.request_number, name: lr.resident_name, choice: "approved",
                          outsideTimings: lr.outside_default_timings, timingNote: lr.timing_note,
                        });
                      }}
                    >
                      <CheckCircle2 className="size-4" />Approve
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {(view === "all" || view === "attendance") && (
      <div className="grid gap-4 lg:grid-cols-2">
        {items.map((res) => {
          const sum = res.attendance_summary;
          const exceptions = res.attendance_exceptions ?? [];
          return (
            <Card key={res.resident_id}>
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 text-base">
                  <span>{res.full_name} · Attendance &amp; Movements</span>
                  <StatusBadge status={res.presence?.status ?? "inside"} />
                </CardTitle>
                <CardDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {res.presence?.last_event_at ? `Last movement: ${fmtDateTime(res.presence.last_event_at)}` : "No movements recorded yet"}
                    {res.presence?.status === "outside" && res.presence?.expected_return_at && ` · Expected back ${fmtDateTime(res.presence.expected_return_at)}`}
                  </span>
                  <span className="font-mono text-[11px]">{formatTodayHours(res.operating_hours ?? [])}</span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {sum && (
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg border bg-muted/30 p-2">
                      <p className="text-base font-semibold tabular-nums">{sum.check_ins_30d}</p>
                      <p className="text-[11px] text-muted-foreground">Check-ins (30d)</p>
                    </div>
                    <div className="rounded-lg border bg-muted/30 p-2">
                      <p className="text-base font-semibold tabular-nums">{sum.check_outs_30d}</p>
                      <p className="text-[11px] text-muted-foreground">Check-outs (30d)</p>
                    </div>
                    <div className={`rounded-lg border p-2 ${sum.late_returns_30d > 0 ? "border-amber-200 bg-amber-50/70" : "bg-muted/30"}`}>
                      <p className="text-base font-semibold tabular-nums">{sum.late_returns_30d}</p>
                      <p className="text-[11px] text-muted-foreground">Late / Curfew</p>
                    </div>
                    <div className={`rounded-lg border p-2 ${sum.open_exceptions > 0 ? "border-red-200 bg-red-50/70" : "bg-muted/30"}`}>
                      <p className="text-base font-semibold tabular-nums">{sum.open_exceptions}</p>
                      <p className="text-[11px] text-muted-foreground">Open alerts</p>
                    </div>
                  </div>
                )}

                {exceptions.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                      <ShieldAlert className="size-3.5" />Attendance alerts &amp; exceptions
                    </p>
                    <ul className="space-y-1 text-xs">
                      {exceptions.slice(0, 4).map((ex) => (
                        <li key={ex.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            <strong>{exceptionTypeLabel(ex.exception_type)}</strong> · {ex.details}
                          </span>
                          <StatusBadge status={ex.status} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">Gate attendance register</p>
                  {res.recent_logs.length === 0 ? (
                    <p className="text-muted-foreground">No recent check-ins or check-outs.</p>
                  ) : (
                    <ul className="divide-y">
                      {res.recent_logs.slice(0, 8).map((l) => (
                        <li key={l.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                          <div className="min-w-0">
                            <span className="flex items-center gap-2">
                              <StatusBadge status={l.event_type} />
                              <span>{methodLabel(l.recording_method)}</span>
                            </span>
                            {l.remarks && <p className="mt-0.5 truncate text-muted-foreground">{l.remarks}</p>}
                          </div>
                          <span className="shrink-0 text-muted-foreground">{fmtDateTime(l.event_time)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {res.leave_requests.length > 0 && (
                  <div className="border-t pt-2">
                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">Recent leave history</p>
                    <ul className="space-y-1.5">
                      {res.leave_requests.slice(0, 4).map((lr) => (
                        <li key={lr.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span>{lr.request_number} · {lr.destination}</span>
                            {lr.outside_default_timings && (
                              <Badge variant="outline" className="border-amber-300 text-[10px] text-amber-700">
                                {lr.guardian_timing_approved ? "After-hours OK" : "Outside hours"}
                              </Badge>
                            )}
                          </span>
                          <StatusBadge status={lr.status} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
      )}

      <Dialog open={!!deciding} onOpenChange={(o) => !o && setDeciding(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{deciding?.choice === "approved" ? "Approve leave request" : "Reject leave request"}</DialogTitle>
            <DialogDescription>{deciding?.name} · {deciding?.num}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {deciding?.outsideTimings && (
              <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Clock className="size-4 shrink-0" />Request falls outside default hostel timings
                </p>
                {deciding.timingNote && <p>{deciding.timingNote}</p>}
                {deciding.choice === "approved" && (
                  <label className="flex items-center gap-2 pt-1 font-medium text-slate-900">
                    <Checkbox checked={approveOutsideTimings} onCheckedChange={(c) => setApproveOutsideTimings(c === true)} />
                    <span>Authorize resident exit/return outside default hostel timings</span>
                  </label>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="guard-rem">Remarks (optional)</Label>
              <Textarea id="guard-rem" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Add a note for the warden" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeciding(null)}>Cancel</Button>
            <Button
              variant={deciding?.choice === "rejected" ? "destructive" : "default"}
              disabled={decideMut.isPending || (deciding?.choice === "approved" && !!deciding?.outsideTimings && !approveOutsideTimings)}
              onClick={() => decideMut.mutate(undefined)}
            >
              {decideMut.isPending ? "Saving…" : deciding?.choice === "approved" ? "Confirm approval" : "Confirm rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
