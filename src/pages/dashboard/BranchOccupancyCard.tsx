import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BedDouble } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/States";
import { occupancyPct } from "@/lib/hostel-types";
import { useOccupancy } from "@/hooks/use-hostel-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";

const SERIES = [
  { key: "occupied", name: "Occupied", color: "#2563eb" },
  { key: "reserved", name: "Reserved", color: "#fb923c" },
  { key: "available", name: "Available", color: "#22c55e" },
  { key: "unavailable", name: "Out of use", color: "#cbd5e1" },
] as const;

/** Branch-wise bed occupancy from live bed records. */
export function BranchOccupancyCard({ orgId, className }: { orgId: string; className?: string }) {
  const { can } = useWorkspace();
  const occ = useOccupancy(orgId);
  const rows = (occ.data ?? []).filter((o) => o.beds > 0);
  const tall = Math.max(220, rows.length * 44 + 70);

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Branch-wise occupancy</CardTitle>
        <CardDescription>Beds by status in each branch.</CardDescription>
      </CardHeader>
      <CardContent>
        {occ.isLoading ? <Skeleton className="h-56" /> : rows.length === 0 ? (
          <EmptyState icon={BedDouble} title="No beds set up yet"
            description="Add branches, floors and rooms; beds are created automatically and appear here."
            action={can("rooms.manage") && <Button variant="outline" asChild><Link to="/rooms">Set up rooms</Link></Button>} />
        ) : (
          <div style={{ height: tall }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows.map((r) => ({ ...r, label: `${r.name} (${occupancyPct(r)}%)` }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                <YAxis type="category" dataKey="label" width={170} tick={{ fontSize: 12 }} stroke="#94a3b8" />
                <Tooltip cursor={{ fill: "#f1f5f9" }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                {SERIES.map((s, i) => (
                  <Bar key={s.key} dataKey={s.key} name={s.name} stackId="beds" fill={s.color} barSize={20}
                    radius={i === SERIES.length - 1 ? [0, 4, 4, 0] : undefined} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
