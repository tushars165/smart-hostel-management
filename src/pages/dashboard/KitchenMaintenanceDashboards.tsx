import { Link } from "react-router-dom";
import { AlertTriangle, CalendarClock, Package, UtensilsCrossed, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useMaintenanceRequests, useOperationsRealtime, useOperationsSummary } from "@/hooks/use-operations-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { maintCategoryLabel } from "@/lib/operations-types";

export function OperationsOverviewStrip({ hostelId }: { hostelId: string | null }) {
  const { org } = useWorkspace();
  useOperationsRealtime(org?.id);
  const summary = useOperationsSummary(hostelId);
  const s = summary.data;
  if (!s) return null;

  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Meals served today" icon={UtensilsCrossed} value={s.today_meals_served} />
      <StatCard label="Low-stock items" icon={Package} tone={s.low_stock_items ? "danger" : "default"} value={s.low_stock_items} />
      <StatCard label="Open maintenance" icon={Wrench} tone={s.open_maintenance ? "warning" : "default"} value={s.open_maintenance}
        hint={s.resolved_maintenance ? `${s.resolved_maintenance} awaiting closure` : undefined} />
      <StatCard label="Visitors inside" icon={CalendarClock} value={s.visitors_inside}
        hint={`${s.today_visitors} today · ${s.today_shifts} staff shift(s)`} />
    </div>
  );
}

export function KitchenDashboardSection({ hostelId }: { hostelId: string | null }) {
  const summary = useOperationsSummary(hostelId);
  const s = summary.data;
  return (
    <div className="mt-6 space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Meals served today" icon={UtensilsCrossed} tone="success" value={s?.today_meals_served ?? "—"} />
        <StatCard label="Low-stock grocery items" icon={AlertTriangle} tone={s?.low_stock_items ? "danger" : "default"} value={s?.low_stock_items ?? "—"} />
        <StatCard label="Staff shifts today" icon={CalendarClock} value={s?.today_shifts ?? "—"} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link to="/kitchen">Kitchen & mess</Link></Button>
        <Button variant="outline" asChild><Link to="/menu">Weekly food menu</Link></Button>
        <Button variant="outline" asChild><Link to="/inventory">Inventory & stock</Link></Button>
      </div>
    </div>
  );
}

export function MaintenanceDashboardSection({ hostelId }: { hostelId: string | null }) {
  const { context } = useWorkspace();
  const requests = useMaintenanceRequests(hostelId);
  const mine = (requests.data ?? []).filter(
    (r) => (r.assigned_to === context?.user_id || !r.assigned_to) && r.status !== "closed" && r.status !== "cancelled",
  );

  return (
    <Card className="mt-6">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>Your maintenance queue</CardTitle>
          <CardDescription>Assigned and open tickets for your branches</CardDescription>
        </div>
        <Button variant="outline" size="sm" asChild><Link to="/maintenance">Open maintenance</Link></Button>
      </CardHeader>
      <CardContent>
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">No pending maintenance tasks assigned.</p>
        ) : (
          <ul className="divide-y">
            {mine.slice(0, 8).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">
                    <span className="font-mono text-xs text-muted-foreground">{r.request_number}</span> · {r.title}
                  </p>
                  <p className="text-xs text-muted-foreground">{maintCategoryLabel(r.category)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={r.priority} />
                  <StatusBadge status={r.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
