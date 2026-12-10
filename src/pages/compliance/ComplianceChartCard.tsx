import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useComplianceSummary } from "@/hooks/use-compliance-data";

export function ComplianceChartCard({ hostelId, className }: { hostelId: string | null; className?: string }) {
  const summary = useComplianceSummary(hostelId);
  const s = summary.data;
  const order = ["minor", "moderate", "major", "critical"];
  const map = new Map((s?.by_severity ?? []).map((x) => [x.severity, x.count]));
  const data = order.map((sev) => ({ label: sev[0].toUpperCase() + sev.slice(1), count: map.get(sev as never) ?? 0 }));

  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>Rule violations</CardTitle>
          <CardDescription>
            {s ? `${s.open_violations} open · ${s.repeat_offenders} repeat offender(s) · ${s.pending_appeals} appeal(s)` : "Compliance overview"}
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" asChild><Link to="/violations">Open compliance</Link></Button>
      </CardHeader>
      <CardContent className="h-56">
        {!s ? <Skeleton className="h-full" /> : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} stroke="#94a3b8" />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" width={30} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} />
              <Bar dataKey="count" name="Violations" fill="#f97316" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
