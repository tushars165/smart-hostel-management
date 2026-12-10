import { useMemo } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, CheckCircle2, Clock, DoorOpen, LogIn, LogOut, QrCode, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QrScannerBox } from "@/components/common/QrScannerBox";
import { QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import {
  useAttendanceExceptions, useAttendanceRealtime, useAttendanceResidents, useAttendanceSummary,
  useLeaveRequests, useOutpasses, usePresenceList,
} from "@/hooks/use-attendance-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import { exceptionTypeLabel, leaveTypeLabel } from "@/lib/attendance-types";

export function AttendanceTrendsCard({ hostelId, className }: { hostelId: string | null; className?: string }) {
  const summary = useAttendanceSummary(hostelId);
  const data = (summary.data?.daily_trend ?? []).map((d) => ({
    label: format(new Date(`${d.day}T00:00:00`), "dd MMM"),
    check_ins: d.check_ins,
    check_outs: d.check_outs,
  }));

  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>Attendance trends</CardTitle>
          <CardDescription>Daily gate check-ins vs check-outs (last 14 days)</CardDescription>
        </div>
        {summary.data && (
          <div className="flex items-center gap-3 text-xs">
            <span className="font-medium text-green-700">{summary.data.inside} inside</span>
            <span className="font-medium text-orange-700">{summary.data.outside} outside</span>
          </div>
        )}
      </CardHeader>
      <CardContent className="h-64">
        {!summary.data ? <Skeleton className="h-full" /> : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ left: 0, right: 8 }}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#94a3b8" />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" width={30} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="check_ins" name="Check-ins" fill="#16a34a" radius={[4, 4, 0, 0]} />
              <Bar dataKey="check_outs" name="Check-outs" fill="#2563eb" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function WardenDashboardSection({ hostelId }: { hostelId: string | null }) {
  const { org } = useWorkspace();
  useAttendanceRealtime(org?.id);
  const summary = useAttendanceSummary(hostelId);
  const requests = useLeaveRequests(hostelId);
  const exceptions = useAttendanceExceptions(hostelId);
  const residents = useAttendanceResidents(hostelId);

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const s = summary.data;
  const pendingWarden = (requests.data ?? []).filter((r) => r.status === "pending_warden").slice(0, 6);
  const openEx = (exceptions.data ?? []).filter((e) => e.status !== "resolved").slice(0, 6);

  const quickApprove = useActionMutation(
    (id: string) => supabase.rpc("decide_leave_warden", { p_leave_request_id: id, p_decision: "approved" }),
    {
      invalidate: [
        ["org", org?.id, "leave"],
        ["org", org?.id, "outpasses"],
        ["org", org?.id, "attendance-summary"],
      ],
      success: "Leave approved & outpass issued",
    },
  );

  if (summary.error) return <QueryError error={summary.error} />;

  return (
    <div className="mt-6 space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Residents inside" icon={Users} tone="success" value={s?.inside ?? "—"}
          hint={s ? `${s.today_check_ins} check-in(s) today` : undefined} />
        <StatCard label="Residents outside" icon={LogOut} tone="warning" value={s?.outside ?? "—"}
          hint={s ? `${s.today_check_outs} check-out(s) today` : undefined} />
        <StatCard label="Pending approvals" icon={DoorOpen} tone={s?.pending_warden ? "warning" : "default"}
          value={s ? `${s.pending_warden} warden` : "—"}
          hint={s ? `${s.pending_guardian} awaiting guardian` : undefined} />
        <StatCard label="Late / open alerts" icon={AlertTriangle}
          tone={(s?.overdue_returns ?? 0) + (s?.open_exceptions ?? 0) > 0 ? "danger" : "default"}
          value={s ? s.overdue_returns + s.open_exceptions : "—"}
          hint={s ? `${s.overdue_returns} overdue · ${s.open_exceptions} open exceptions` : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Pending warden approvals</CardTitle>
              <CardDescription>Guardian-approved leave requests ready for final sign-off</CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild><Link to="/leave">View all</Link></Button>
          </CardHeader>
          <CardContent>
            {pendingWarden.length === 0 ? (
              <p className="text-sm text-muted-foreground">No requests awaiting warden approval.</p>
            ) : (
              <ul className="divide-y">
                {pendingWarden.map((lr) => {
                  const res = residentMap.get(lr.resident_id);
                  return (
                    <li key={lr.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">{res?.full_name ?? "Resident"} <span className="font-mono text-xs text-muted-foreground">· {lr.request_number}</span></p>
                        <p className="truncate text-xs text-muted-foreground">{leaveTypeLabel(lr.leave_type)} · {lr.destination} · back {fmtDateTime(lr.expected_return)}</p>
                      </div>
                      <Button size="sm" disabled={quickApprove.isPending} onClick={() => quickApprove.mutate(lr.id)}>
                        <CheckCircle2 className="size-3.5" />Approve
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Late returns & exceptions</CardTitle>
              <CardDescription>Unresolved attendance alerts for your branches</CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild><Link to="/attendance">Open register</Link></Button>
          </CardHeader>
          <CardContent>
            {openEx.length === 0 ? (
              <p className="text-sm text-muted-foreground">No open exceptions right now.</p>
            ) : (
              <ul className="divide-y">
                {openEx.map((ex) => {
                  const res = residentMap.get(ex.resident_id);
                  return (
                    <li key={ex.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">{res?.full_name ?? "Resident"} · {exceptionTypeLabel(ex.exception_type)}</p>
                        <p className="truncate text-xs text-muted-foreground">{ex.details ?? fmtDateTime(ex.detected_at)}</p>
                      </div>
                      <StatusBadge status={ex.severity} />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function SecurityDashboardSection({ hostelId }: { hostelId: string | null }) {
  const { org } = useWorkspace();
  useAttendanceRealtime(org?.id);
  const summary = useAttendanceSummary(hostelId);
  const outpasses = useOutpasses(hostelId);
  const presence = usePresenceList(hostelId);
  const residents = useAttendanceResidents(hostelId);

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const s = summary.data;

  const activeOps = (outpasses.data ?? []).filter((o) => o.status === "active").slice(0, 6);
  const outsideWithReturn = (presence.data ?? [])
    .filter((p) => p.status === "outside" && p.expected_return_at)
    .sort((a, b) => new Date(a.expected_return_at!).getTime() - new Date(b.expected_return_at!).getTime())
    .slice(0, 6);

  return (
    <div className="mt-6 space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Inside hostel" icon={Activity} tone="success" value={s?.inside ?? "—"} />
        <StatCard label="Outside hostel" icon={LogOut} tone="warning" value={s?.outside ?? "—"} />
        <StatCard label="Active outpasses" icon={QrCode} value={s?.active_outpasses ?? "—"} />
        <StatCard label="Late-return alerts" icon={AlertTriangle} tone={s?.overdue_returns ? "danger" : "default"} value={s?.overdue_returns ?? "—"} />
      </div>

      <QrScannerBox hostelId={hostelId} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Approved outpasses (ready for exit)</CardTitle>
              <CardDescription>Outpasses awaiting gate verification</CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild><Link to="/leave">All outpasses</Link></Button>
          </CardHeader>
          <CardContent>
            {activeOps.length === 0 ? (
              <p className="text-sm text-muted-foreground">No unused active outpasses.</p>
            ) : (
              <ul className="divide-y">
                {activeOps.map((op) => {
                  const res = residentMap.get(op.resident_id);
                  return (
                    <li key={op.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div>
                        <p className="font-medium">{res?.full_name ?? "Resident"} <span className="font-mono text-xs text-muted-foreground">· {op.outpass_code}</span></p>
                        <p className="text-xs text-muted-foreground">Valid {fmtDateTime(op.valid_from)} → {fmtDateTime(op.valid_until)}</p>
                      </div>
                      <StatusBadge status={op.status} />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Expected returns</CardTitle>
              <CardDescription>Residents currently outside on an outpass</CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild><Link to="/presence">Live board</Link></Button>
          </CardHeader>
          <CardContent>
            {outsideWithReturn.length === 0 ? (
              <p className="text-sm text-muted-foreground">No residents currently out on an outpass.</p>
            ) : (
              <ul className="divide-y">
                {outsideWithReturn.map((p) => {
                  const res = residentMap.get(p.resident_id);
                  const overdue = new Date(p.expected_return_at!).getTime() < Date.now();
                  return (
                    <li key={p.resident_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div>
                        <p className="font-medium">{res?.full_name ?? "Resident"}{res?.room && <span className="text-xs text-muted-foreground"> · {res.room}</span>}</p>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="size-3" />Expected {fmtDateTime(p.expected_return_at)}
                        </p>
                      </div>
                      <StatusBadge status={overdue ? "overdue_return" : "outside"} />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export { LogIn };
