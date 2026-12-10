import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import {
  DEVICE_TYPES, EXCEPTION_TYPES,
  type AttendanceEventType, type AttendanceException, type DeviceType, type ExceptionSeverity,
  type ExceptionStatus, type ExceptionType, type PresenceStatus,
} from "@/lib/attendance-types";
import type { ResidentBasic } from "@/hooks/use-attendance-data";

export function ManualAttendanceDialog({
  open,
  onOpenChange,
  residents,
  defaultResidentId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  residents: ResidentBasic[];
  defaultResidentId?: string;
}) {
  const { org } = useWorkspace();
  const [residentId, setResidentId] = useState(defaultResidentId ?? "");
  const [eventType, setEventType] = useState<AttendanceEventType>("check_out");
  const [remarks, setRemarks] = useState("");

  const active = residents.filter((r) => r.status === "active");
  const selectedId = residentId || defaultResidentId || active[0]?.id || "";

  const mut = useActionMutation(
    () =>
      supabase.rpc("record_attendance", {
        p_org: org!.id,
        p_resident_id: selectedId,
        p_event_type: eventType,
        p_method: "manual",
        p_remarks: remarks.trim() || undefined,
      }),
    {
      invalidate: [
        ["org", org?.id, "attendance"],
        ["org", org?.id, "attendance-summary"],
        ["org", org?.id, "presence"],
        ["org", org?.id, "leave"],
        ["org", org?.id, "outpasses"],
        ["org", org?.id, "exceptions"],
      ],
      success: "Attendance recorded",
      onSuccess: () => {
        setRemarks("");
        onOpenChange(false);
      },
    },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record manual attendance</DialogTitle>
          <DialogDescription>Log a check-in or check-out event at the gate.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Resident</Label>
            <Select value={selectedId} onValueChange={setResidentId}>
              <SelectTrigger><SelectValue placeholder="Choose resident" /></SelectTrigger>
              <SelectContent>
                {active.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.full_name} ({r.resident_code}){r.room ? ` · ${r.room}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Event</Label>
            <Select value={eventType} onValueChange={(v) => setEventType(v as AttendanceEventType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="check_in">Check-in (entering hostel)</SelectItem>
                <SelectItem value="check_out">Check-out (leaving hostel)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="man-att-remarks">Remarks</Label>
            <Textarea id="man-att-remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional gate note" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!selectedId || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : "Record event"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CorrectPresenceDialog({
  open,
  onOpenChange,
  residentId,
  residentName,
  currentStatus,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  residentId: string;
  residentName: string;
  currentStatus: PresenceStatus;
}) {
  const { org } = useWorkspace();
  const nextStatus: PresenceStatus = currentStatus === "inside" ? "outside" : "inside";
  const [reason, setReason] = useState("");

  const mut = useActionMutation(
    () =>
      supabase.rpc("correct_resident_presence", {
        p_resident_id: residentId,
        p_new_status: nextStatus,
        p_reason: reason.trim(),
      }),
    {
      invalidate: [
        ["org", org?.id, "attendance"],
        ["org", org?.id, "attendance-summary"],
        ["org", org?.id, "presence"],
      ],
      success: `Presence corrected to ${nextStatus}`,
      onSuccess: () => {
        setReason("");
        onOpenChange(false);
      },
    },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Correct presence for {residentName}</DialogTitle>
          <DialogDescription>
            Appends a compensating event to the immutable log and records an audit correction. New status: <strong>{nextStatus}</strong>.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="corr-reason">Reason for correction</Label>
          <Textarea id="corr-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Missed gate scan during power outage" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={reason.trim().length < 3 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : `Mark ${nextStatus}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReportExceptionDialog({
  open,
  onOpenChange,
  residents,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  residents: ResidentBasic[];
}) {
  const { org } = useWorkspace();
  const active = residents.filter((r) => r.status === "active");
  const [residentId, setResidentId] = useState("");
  const [type, setType] = useState<ExceptionType>("curfew_breach");
  const [severity, setSeverity] = useState<ExceptionSeverity>("warning");
  const [details, setDetails] = useState("");
  const selectedId = residentId || active[0]?.id || "";

  const mut = useActionMutation(
    () =>
      supabase.rpc("report_attendance_exception", {
        p_org: org!.id,
        p_resident_id: selectedId,
        p_exception_type: type,
        p_severity: severity,
        p_details: details.trim() || undefined,
      }),
    {
      invalidate: [
        ["org", org?.id, "exceptions"],
        ["org", org?.id, "attendance-summary"],
      ],
      success: "Attendance exception logged",
      onSuccess: () => {
        setDetails("");
        onOpenChange(false);
      },
    },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Log attendance exception</DialogTitle>
          <DialogDescription>Flag a curfew breach, unapproved exit, or movement anomaly.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Resident</Label>
            <Select value={selectedId} onValueChange={setResidentId}>
              <SelectTrigger><SelectValue placeholder="Choose resident" /></SelectTrigger>
              <SelectContent>
                {active.map((r) => (
                  <SelectItem key={r.id} value={r.id}>{r.full_name} ({r.resident_code})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as ExceptionType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EXCEPTION_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={(v) => setSeverity(v as ExceptionSeverity)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="info">Info</SelectItem>
                  <SelectItem value="warning">Warning</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-details">Details</Label>
            <Textarea id="ex-details" value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Describe what happened" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!selectedId || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : "Log exception"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResolveExceptionDialog({
  exception,
  onOpenChange,
}: {
  exception: AttendanceException | null;
  onOpenChange: (o: boolean) => void;
}) {
  const { org } = useWorkspace();
  const [status, setStatus] = useState<ExceptionStatus>("resolved");
  const [notes, setNotes] = useState("");

  const mut = useActionMutation(
    () =>
      supabase.rpc("resolve_attendance_exception", {
        p_exception_id: exception!.id,
        p_status: status,
        p_notes: notes.trim() || undefined,
      }),
    {
      invalidate: [
        ["org", org?.id, "exceptions"],
        ["org", org?.id, "attendance-summary"],
      ],
      success: "Exception updated",
      onSuccess: () => {
        setNotes("");
        onOpenChange(false);
      },
    },
  );

  return (
    <Dialog open={!!exception} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Update exception</DialogTitle>
          <DialogDescription>{exception?.details ?? "Acknowledge or resolve this attendance exception."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as ExceptionStatus)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="acknowledged">Acknowledged</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="res-notes">Notes</Label>
            <Textarea id="res-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Action taken / parent notified…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AddDeviceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { org } = useWorkspace();
  const { hostels, hostel } = useBranch();
  const [hostelId, setHostelId] = useState(hostel?.id ?? hostels[0]?.id ?? "");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [location, setLocation] = useState("");
  const [type, setType] = useState<DeviceType>("qr_scanner");

  const branchId = hostelId || hostel?.id || hostels[0]?.id || "";

  const mut = useActionMutation(
    () =>
      supabase.from("entry_exit_devices").insert({
        organization_id: org!.id,
        hostel_id: branchId,
        name: name.trim(),
        device_code: code.trim().toUpperCase(),
        location_label: location.trim() || null,
        device_type: type,
      }),
    {
      invalidate: [["org", org?.id, "attendance", "devices"]],
      success: "Gate device added",
      onSuccess: () => {
        setName("");
        setCode("");
        setLocation("");
        onOpenChange(false);
      },
    },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add gate device</DialogTitle>
          <DialogDescription>Register a QR scanner, kiosk, or security desk terminal.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {hostels.length > 1 && (
            <div className="space-y-1.5">
              <Label>Hostel branch</Label>
              <Select value={branchId} onValueChange={setHostelId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="dev-name">Device name</Label>
              <Input id="dev-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Main Gate Scanner" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dev-code">Device code</Label>
              <Input id="dev-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="GATE-01" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as DeviceType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DEVICE_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dev-loc">Location</Label>
              <Input id="dev-loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="North Entrance" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!branchId || name.trim().length < 2 || code.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : "Add device"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
