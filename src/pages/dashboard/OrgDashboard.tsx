import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BedDouble, Building2, CalendarClock, DoorOpen, LayoutDashboard, MailPlus, Users, UsersRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QueryError } from "@/components/common/States";
import { BranchOccupancyCard } from "./BranchOccupancyCard";
import { FinanceDashboardSection } from "@/pages/finance/FinanceSnapshot";
import { AttendanceTrendsCard } from "./WardenSecurityDashboards";
import { ComplianceChartCard } from "@/pages/compliance/ComplianceChartCard";
import { OperationsOverviewStrip } from "./KitchenMaintenanceDashboards";
import { useBranch } from "@/providers/BranchProvider";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { daysUntil, fmtDate, fromNow } from "@/lib/format";
import { describeAudit } from "@/lib/audit";
import type { OrgOverview } from "@/lib/app-types";
import { useProfileNames } from "@/hooks/use-profiles";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";

export default function OrgDashboard() {
  const org = useOrg();
  const { can, context } = useWorkspace();
  const { hostel } = useBranch();

  const overview = useQuery({
    queryKey: ["org", org.id, "overview"],
    queryFn: async () => unwrap(await supabase.rpc("get_org_overview", { p_org: org.id })) as unknown as OrgOverview,
  });
  const activity = useQuery({
    queryKey: ["org", org.id, "recent-activity"],
    enabled: can("audit.view"),
    queryFn: async () =>
      unwrap(await supabase.from("audit_logs").select("id, action, entity_type, actor_id, new_data, old_data, created_at")
        .eq("organization_id", org.id).order("created_at", { ascending: false }).limit(8)),
  });
  const names = useProfileNames((activity.data ?? []).map((a) => a.actor_id));

  const o = overview.data;
  const sub = o?.subscription;
  const firstName = context?.profile?.full_name?.split(" ")[0];

  return (
    <>
      <PageHeader
        icon={LayoutDashboard}
        title={firstName ? `Welcome, ${firstName}` : "Dashboard"}
        description={`Overview of ${org.name}`}
        actions={can("members.manage") && <Button asChild><Link to="/users?invite=1"><MailPlus className="size-4" />Invite staff</Link></Button>}
      />
      {overview.error && <QueryError error={overview.error} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {!o ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-xl" />) : (
          <>
            <StatCard label="Hostel branches" icon={Building2} value={o.usage.hostels} limit={sub?.plan.max_hostels} />
            <StatCard label="Rooms" icon={DoorOpen} value={o.usage.rooms} limit={sub?.plan.max_rooms} />
            <StatCard label="Beds occupied" icon={BedDouble} value={`${o.usage.occupied_beds}/${o.usage.beds}`}
              hint={o.usage.beds ? `${Math.round((o.usage.occupied_beds / o.usage.beds) * 100)}% occupancy · ${o.usage.beds - o.usage.occupied_beds} not occupied` : "No beds yet"} />
            <StatCard label="Residents" icon={UsersRound} value={o.usage.residents} limit={sub?.plan.max_residents} />
            <StatCard label="Staff accounts" icon={Users} value={o.usage.staff} limit={sub?.plan.max_staff}
              hint={o.pending_invitations ? `${o.pending_invitations} invitation(s) pending` : undefined} />
          </>
        )}
      </div>

      <OperationsOverviewStrip hostelId={hostel?.id ?? null} />

      {can("finance.view") && <FinanceDashboardSection hostelId={hostel?.id ?? null} />}

      {can("attendance.view") && <AttendanceTrendsCard hostelId={hostel?.id ?? null} className="mt-6" />}
      {(can("violations.view") || can("discipline.manage")) && <ComplianceChartCard hostelId={hostel?.id ?? null} className="mt-6" />}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <BranchOccupancyCard orgId={org.id} className="lg:col-span-2" />

        <Card>
          <CardHeader>
            <CardTitle>Subscription</CardTitle>
            <CardDescription>Your plan and its limits</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!o ? <Skeleton className="h-24" /> : !sub ? (
              <p className="text-muted-foreground">{can("subscription.view") ? "No active subscription." : "Visible to the organization owner."}</p>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-lg font-semibold">{sub.plan.name}</span>
                  <StatusBadge status={sub.status} />
                </div>
                {sub.status === "trialing" && sub.trial_ends_at && (
                  <div className="flex items-center gap-2 rounded-lg bg-blue-50 p-3 text-blue-800">
                    <CalendarClock className="size-4" />
                    Trial ends {fmtDate(sub.trial_ends_at)} ({Math.max(0, daysUntil(sub.trial_ends_at))} days left)
                  </div>
                )}
                {sub.cancel_at_period_end && <p className="text-warning">Set to cancel at the end of the period.</p>}
                {can("subscription.view") && <Button variant="outline" size="sm" asChild><Link to="/subscription">Manage subscription</Link></Button>}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Team by role</CardTitle>
            <CardDescription>Active members in each role</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {o && o.members_by_role.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={o.members_by_role} layout="vertical" margin={{ left: 24, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <YAxis type="category" dataKey="role" width={130} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <Tooltip cursor={{ fill: "#f1f5f9" }} />
                  <Bar dataKey="count" name="Members" fill="#2563eb" radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            ) : <Skeleton className="h-full" />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>Latest changes in this organization</CardDescription>
          </CardHeader>
          <CardContent>
            {!can("audit.view") ? <p className="text-sm text-muted-foreground">You don't have access to the activity log.</p> :
              activity.isLoading ? <Skeleton className="h-40" /> :
              (activity.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No activity yet.</p> : (
              <ul className="divide-y">
                {activity.data!.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate">{describeAudit(a)}</p>
                      <p className="text-xs text-muted-foreground">{a.actor_id ? names.data?.get(a.actor_id) ?? "Staff member" : "System"}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{fromNow(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
            {can("audit.view") && <Button variant="link" className="mt-2 px-0" asChild><Link to="/audit">View audit log</Link></Button>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
