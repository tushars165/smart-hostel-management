import { useQuery } from "@tanstack/react-query";
import { Activity, DoorOpen, QrCode, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QrCodeSvg } from "@/components/common/QrCodeSvg";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import { leaveTypeLabel, methodLabel } from "@/lib/attendance-types";

export function ResidentAttendanceTab({ residentId, residentStatus }: { residentId: string; residentStatus: string }) {
  const { org, can } = useWorkspace();
  const canRecord = can("attendance.record");
  const canRotate = can("residents.manage") || canRecord;

  const qr = useQuery({
    queryKey: ["resident", residentId, "qr"],
    queryFn: async () =>
      unwrap(await supabase.from("resident_qr_codes").select("*").eq("resident_id", residentId).eq("is_active", true).maybeSingle()),
  });

  const presence = useQuery({
    queryKey: ["resident", residentId, "presence"],
    queryFn: async () =>
      unwrap(await supabase.from("resident_presence").select("*").eq("resident_id", residentId).maybeSingle()),
  });

  const logs = useQuery({
    queryKey: ["resident", residentId, "attendance-logs"],
    queryFn: async () =>
      unwrap(await supabase.from("attendance_logs").select("*").eq("resident_id", residentId).order("event_time", { ascending: false }).limit(25)),
  });

  const leaves = useQuery({
    queryKey: ["resident", residentId, "leave-requests"],
    queryFn: async () =>
      unwrap(await supabase.from("leave_requests").select("*").eq("resident_id", residentId).order("created_at", { ascending: false }).limit(25)),
  });

  const rotate = useActionMutation(
    () => supabase.rpc("rotate_resident_qr", { p_resident_id: residentId }),
    { invalidate: [["resident", residentId, "qr"]], success: "Resident QR rotated" },
  );

  const togglePresence = useActionMutation(
    (event: "check_in" | "check_out") =>
      supabase.rpc("record_attendance", {
        p_org: org!.id,
        p_resident_id: residentId,
        p_event_type: event,
        p_method: "manual",
      }),
    {
      invalidate: [
        ["resident", residentId, "presence"],
        ["resident", residentId, "attendance-logs"],
        ["org", org?.id, "presence"],
        ["org", org?.id, "attendance"],
      ],
      success: "Attendance recorded",
    },
  );

  if (qr.isLoading || presence.isLoading) return <LoadingRows rows={3} />;
  if (qr.error) return <QueryError error={qr.error} />;

  const curStatus = presence.data?.status ?? "inside";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><QrCode className="size-4" />Resident Gate QR</CardTitle>
          <CardDescription>Used for daily entry & exit scanning</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3">
          {qr.data ? <QrCodeSvg value={qr.data.token} size={150} showToken /> : <p className="text-sm text-muted-foreground">No active QR code.</p>}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 pt-2">
            <StatusBadge status={curStatus} />
            <div className="flex gap-2">
              {canRecord && residentStatus === "active" && (
                <Button size="sm" variant="outline" disabled={togglePresence.isPending}
                  onClick={() => togglePresence.mutate(curStatus === "inside" ? "check_out" : "check_in")}>
                  {curStatus === "inside" ? "Check out" : "Check in"}
                </Button>
              )}
              {canRotate && (
                <Button size="sm" variant="ghost" disabled={rotate.isPending} onClick={() => rotate.mutate(undefined)}>
                  <RefreshCw className="size-3.5" />Rotate
                </Button>
              )}
            </div>
          </div>
          {presence.data?.last_event_at && (
            <p className="w-full text-xs text-muted-foreground">Last event: {fmtDateTime(presence.data.last_event_at)}</p>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader><CardTitle className="flex items-center gap-2"><DoorOpen className="size-4" />Leave history</CardTitle></CardHeader>
        <CardContent>
          {(leaves.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No leave requests yet.</p> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Request</TableHead><TableHead>Destination</TableHead><TableHead>Schedule</TableHead><TableHead>Status</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {leaves.data!.map((lr) => (
                  <TableRow key={lr.id}>
                    <TableCell className="font-mono text-xs">{lr.request_number}</TableCell>
                    <TableCell className="text-sm">{leaveTypeLabel(lr.leave_type)} · {lr.destination}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmtDateTime(lr.departure_time)} → {fmtDateTime(lr.expected_return)}</TableCell>
                    <TableCell><StatusBadge status={lr.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4" />Movement log</CardTitle></CardHeader>
        <CardContent>
          {(logs.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No attendance events yet.</p> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Time</TableHead><TableHead>Event</TableHead><TableHead>Method</TableHead><TableHead>Remarks</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {logs.data!.map((l) => (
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
    </div>
  );
}
