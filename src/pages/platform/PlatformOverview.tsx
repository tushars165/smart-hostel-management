import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Ban, Building, FlaskConical, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import type { PlatformOverview as Overview } from "@/lib/app-types";

export default function PlatformOverview() {
  const q = useQuery({
    queryKey: ["platform", "overview"],
    queryFn: async () => unwrap(await supabase.rpc("platform_overview")) as unknown as Overview,
  });
  const d = q.data;
  return (
    <>
      <PageHeader title="Platform overview" description="All HostelHub organizations and subscriptions." />
      {q.error && <QueryError error={q.error} />}
      {!d ? <LoadingRows rows={6} /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Organizations" value={d.organizations} icon={Building} hint="Excluding demo tenants" />
            <StatCard label="Suspended" value={d.organizations_by_status.suspended ?? 0} icon={Ban} tone="danger" />
            <StatCard label="Users" value={d.users} icon={Users} />
            <StatCard label="Demo organizations" value={d.demo_organizations} icon={FlaskConical} tone="warning" />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>New organizations</CardTitle><CardDescription>Last 12 months</CardDescription></CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={d.signups_by_month}>
                    <CartesianGrid vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} stroke="#94a3b8" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                    <Tooltip />
                    <Area dataKey="count" name="Organizations" stroke="#2563eb" fill="#2563eb" fillOpacity={0.12} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Open subscriptions</CardTitle><CardDescription>By plan and status</CardDescription></CardHeader>
              <CardContent>
                <Table>
                  <TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Organizations</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {d.subscriptions_by_plan.map((s) => (
                      <TableRow key={`${s.plan}-${s.status}`}>
                        <TableCell>{s.plan}</TableCell><TableCell><StatusBadge status={s.status} /></TableCell>
                        <TableCell className="text-right tabular-nums">{s.count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
