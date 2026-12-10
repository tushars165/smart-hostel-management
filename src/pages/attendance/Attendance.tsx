import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, LogIn, LogOut, Plus, ShieldAlert, UserCheck, Users, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QrScannerBox } from "@/components/common/QrScannerBox";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import {
  useAttendanceCorrections, useAttendanceExceptions, useAttendanceLogs, useAttendanceRealtime,
  useAttendanceResidents, useAttendanceSummary, useGateDevices,
} from "@/hooks/use-attendance-data";
import { useProfileNames } from "@/hooks/use-profiles";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import { deviceTypeLabel, exceptionTypeLabel, methodLabel, type AttendanceException } from "@/lib/attendance-types";
import { AddDeviceDialog, ManualAttendanceDialog, ReportExceptionDialog, ResolveExceptionDialog } from "./AttendanceDialogs";

export default function Attendance() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  useAttendanceRealtime(org?.id);

  const summary = useAttendanceSummary(scope);
  const residents = useAttendanceResidents(scope);
  const logs = useAttendanceLogs(scope);
  const exceptions = useAttendanceExceptions(scope);
  const corrections = useAttendanceCorrections(scope);
  const devices = useGateDevices(scope);

  const [manualOpen, setManualOpen] = useState(false);
  const [exceptionOpen, setExceptionOpen] = useState(false);
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [resolving, setResolving] = useState<AttendanceException | null>(null);

  const [search, setSearch] = useState("");
  const [eventFilter, setEventFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");

  const canRecord = can("attendance.record");
  const canManageDevices = can("hostels.manage") || canRecord;
  const canResolve = can("leave.approve") || canRecord;

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);
  const deviceMap = useMemo(() => new Map((devices.data ?? []).map((d) => [d.id, d.name])), [devices.data]);

  const actorIds = useMemo(
    () => [
      ...(logs.data ?? []).map((l) => l.recorded_by),
      ...(corrections.data ?? []).map((c) => c.corrected_by),
      ...(exceptions.data ?? []).map((e) => e.resolved_by),
    ],
    [logs.data, corrections.data, exceptions.data],
  );
  const actorNames = useProfileNames(actorIds);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (logs.data ?? []).filter((l) => {
      if (eventFilter !== "all" && l.event_type !== eventFilter) return false;
      if (methodFilter !== "all" && l.recording_method !== methodFilter) return false;
      if (dateFilter && !l.event_time.slice(0, 10).startsWith(dateFilter)) return false;
      if (q) {
        const res = residentMap.get(l.resident_id);
        const hay = `${res?.full_name ?? ""} ${res?.resident_code ?? ""} ${l.remarks ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs.data, eventFilter, methodFilter, dateFilter, search, residentMap]);

  const toggleDevice = useActionMutation(
    (d: { id: string; active: boolean }) =>
      supabase.from("entry_exit_devices").update({ is_active: d.active }).eq("id", d.id),
    { invalidate: [["org", org?.id, "attendance", "devices"]], success: "Device updated" },
  );

  const s = summary.data;
  const openExceptions = (exceptions.data ?? []).filter((e) => e.status !== "resolved").length;

  return (
    <>
      <PageHeader
        title="Attendance & Gate Register"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · QR gate check-ins, movement log and exceptions`}
        actions={
          <>
            <Button variant="outline" asChild><Link to="/presence"><Activity className="size-4" />Live inside / outside</Link></Button>
            {canRecord && <Button variant="outline" onClick={() => setExceptionOpen(true)}><ShieldAlert className="size-4" />Log exception</Button>}
            {canRecord && <Button onClick={() => setManualOpen(true)}><UserCheck className="size-4" />Manual entry</Button>}
          </>
        }
      />

      {summary.error && <QueryError error={summary.error} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Currently inside" icon={Users} tone="success" value={s?.inside ?? "—"} />
        <StatCard label="Currently outside" icon={LogOut} tone="warning" value={s?.outside ?? "—"} />
        <StatCard label="Today's movements" icon={LogIn} value={s ? `${s.today_check_ins} in · ${s.today_check_outs} out` : "—"} />
        <StatCard label="Open exceptions" icon={AlertTriangle} tone={openExceptions ? "danger" : "default"} value={openExceptions} />
      </div>

      {canRecord && (
        <div className="mt-6">
          <QrScannerBox hostelId={scope} />
        </div>
      )}

      <Tabs defaultValue="logs" className="mt-6">
        <TabsList className="flex-wrap">
          <TabsTrigger value="logs">Movement register</TabsTrigger>
          <TabsTrigger value="exceptions">Exceptions ({openExceptions})</TabsTrigger>
          <TabsTrigger value="corrections">Corrections</TabsTrigger>
          <TabsTrigger value="devices">Gate devices</TabsTrigger>
        </TabsList>

        <TabsContent value="logs" className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-3">
            <Input
              className="max-w-xs bg-white"
              placeholder="Search resident, code or remarks…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select value={eventFilter} onValueChange={setEventFilter}>
              <SelectTrigger className="w-40 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All events</SelectItem>
                <SelectItem value="check_in">Check-in</SelectItem>
                <SelectItem value="check_out">Check-out</SelectItem>
              </SelectContent>
            </Select>
            <Select value={methodFilter} onValueChange={setMethodFilter}>
              <SelectTrigger className="w-44 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All methods</SelectItem>
                <SelectItem value="qr_scan">Resident QR</SelectItem>
                <SelectItem value="outpass_qr">Outpass QR</SelectItem>
                <SelectItem value="manual">Manual</SelectItem>
                <SelectItem value="system">System</SelectItem>
              </SelectContent>
            </Select>
            <Input type="date" className="w-44 bg-white" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
          </div>

          <Card>
            <CardContent className="p-0">
              {logs.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
                logs.error ? <div className="p-6"><QueryError error={logs.error} /></div> :
                filteredLogs.length === 0 ? <EmptyState icon={UserCheck} title="No movement logs yet" description="Scan a resident QR or record a manual entry to begin." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Event</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Recorded by</TableHead>
                      <TableHead>Remarks</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredLogs.map((l) => {
                      const res = residentMap.get(l.resident_id);
                      return (
                        <TableRow key={l.id}>
                          <TableCell className="whitespace-nowrap text-sm">{fmtDateTime(l.event_time)}</TableCell>
                          <TableCell>
                            <Link to={`/residents/${l.resident_id}`} className="font-medium hover:underline">
                              {res?.full_name ?? "Resident"}
                            </Link>
                            {res?.resident_code && <p className="font-mono text-xs text-muted-foreground">{res.resident_code}{res.room ? ` · ${res.room}` : ""}</p>}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{hostelMap.get(l.hostel_id) ?? "—"}</TableCell>
                          <TableCell><StatusBadge status={l.event_type} /></TableCell>
                          <TableCell className="text-sm">
                            {methodLabel(l.recording_method)}
                            {l.device_id && deviceMap.get(l.device_id) && <p className="text-xs text-muted-foreground">{deviceMap.get(l.device_id)}</p>}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {l.recorded_by ? actorNames.data?.get(l.recorded_by) ?? "Staff" : "System"}
                          </TableCell>
                          <TableCell className="max-w-xs truncate text-sm text-muted-foreground">{l.remarks ?? "—"}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="exceptions" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {exceptions.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                (exceptions.data ?? []).length === 0 ? <EmptyState icon={ShieldAlert} title="No attendance exceptions" description="Late returns, overdue outpasses and curfew alerts appear here." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Detected</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Severity</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Details</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {exceptions.data!.map((ex) => {
                      const res = residentMap.get(ex.resident_id);
                      return (
                        <TableRow key={ex.id}>
                          <TableCell className="whitespace-nowrap text-sm">{fmtDateTime(ex.detected_at)}</TableCell>
                          <TableCell className="font-medium">{res?.full_name ?? "Resident"}</TableCell>
                          <TableCell className="text-sm">{exceptionTypeLabel(ex.exception_type)}</TableCell>
                          <TableCell><StatusBadge status={ex.severity} /></TableCell>
                          <TableCell><StatusBadge status={ex.status} /></TableCell>
                          <TableCell className="max-w-sm text-sm text-muted-foreground">
                            {ex.details ?? "—"}
                            {ex.resolution_notes && <p className="text-xs text-slate-600">Resolution: {ex.resolution_notes}</p>}
                          </TableCell>
                          <TableCell className="text-right">
                            {canResolve && ex.status !== "resolved" && (
                              <Button size="sm" variant="outline" onClick={() => setResolving(ex)}>Update</Button>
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

        <TabsContent value="corrections" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {corrections.isLoading ? <div className="p-6"><LoadingRows rows={3} /></div> :
                (corrections.data ?? []).length === 0 ? <EmptyState icon={UserCheck} title="No presence corrections" description="Manual overrides made from Live Inside / Outside are logged here." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Change</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Corrected by</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {corrections.data!.map((c) => {
                      const res = residentMap.get(c.resident_id);
                      return (
                        <TableRow key={c.id}>
                          <TableCell className="whitespace-nowrap text-sm">{fmtDateTime(c.created_at)}</TableCell>
                          <TableCell className="font-medium">{res?.full_name ?? "Resident"}</TableCell>
                          <TableCell className="flex items-center gap-2">
                            <StatusBadge status={c.previous_status} /> → <StatusBadge status={c.new_status} />
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{c.reason}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{actorNames.data?.get(c.corrected_by) ?? "Staff"}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="devices" className="mt-4 space-y-4">
          {canManageDevices && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setDeviceOpen(true)}><Plus className="size-4" />Add gate device</Button>
            </div>
          )}
          <Card>
            <CardContent className="p-0">
              {devices.isLoading ? <div className="p-6"><LoadingRows rows={3} /></div> :
                (devices.data ?? []).length === 0 ? <EmptyState icon={QrCodeIcon} title="No gate devices configured" description="Add scanners or security desks to tag movement logs by gate." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Device</TableHead>
                      <TableHead>Code</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Last active</TableHead>
                      <TableHead>Enabled</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {devices.data!.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>
                          <p className="font-medium">{d.name}</p>
                          {d.location_label && <p className="text-xs text-muted-foreground">{d.location_label}</p>}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{d.device_code}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{hostelMap.get(d.hostel_id) ?? "—"}</TableCell>
                        <TableCell className="text-sm">{deviceTypeLabel(d.device_type)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{fmtDateTime(d.last_seen_at)}</TableCell>
                        <TableCell>
                          <Switch
                            checked={d.is_active}
                            disabled={!canManageDevices || toggleDevice.isPending}
                            onCheckedChange={(v) => toggleDevice.mutate({ id: d.id, active: v })}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ManualAttendanceDialog open={manualOpen} onOpenChange={setManualOpen} residents={residents.data ?? []} />
      <ReportExceptionDialog open={exceptionOpen} onOpenChange={setExceptionOpen} residents={residents.data ?? []} />
      <ResolveExceptionDialog exception={resolving} onOpenChange={(o) => !o && setResolving(null)} />
      <AddDeviceDialog open={deviceOpen} onOpenChange={setDeviceOpen} />
    </>
  );
}

const QrCodeIcon = UserCheck;
