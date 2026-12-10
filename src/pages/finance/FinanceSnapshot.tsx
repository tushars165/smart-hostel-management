import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CalendarClock, FileText, Landmark, TrendingUp, Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/common/StatCard";
import { QueryError } from "@/components/common/States";
import { fmtDate } from "@/lib/format";
import { useFinanceSummary, useMoney } from "@/hooks/use-finance-data";

/** Finance cards shared by Rent Management and the owner and accountant dashboards. */
export function FinanceStats({ hostelId }: { hostelId: string | null }) {
  const summary = useFinanceSummary(hostelId);
  const money = useMoney();
  const s = summary.data;
  if (summary.error) return <QueryError error={summary.error} />;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {!s ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-xl" />) : (
        <>
          <StatCard label="Billed this month" icon={FileText} value={money(s.month_billed)}
            hint={s.draft_invoices ? `${s.draft_invoices} draft invoice(s) not issued` : undefined} />
          <StatCard label="Collected this month" icon={TrendingUp} tone="success" value={money(s.month_collected)} />
          <StatCard label="Outstanding" icon={Wallet} tone="warning" value={money(s.outstanding)}
            hint={`${money(s.overdue_amount)} overdue across ${s.overdue_invoices} invoice(s)`} />
          <StatCard label="Defaulters" icon={AlertTriangle} tone={s.defaulters ? "danger" : "default"} value={s.defaulters}
            hint={`Deposits held ${money(s.deposits_held)}${s.deposits_pending ? ` · ${money(s.deposits_pending)} to collect` : ""}`} />
        </>
      )}
    </div>
  );
}

export function RevenueChart({ hostelId, className }: { hostelId: string | null; className?: string }) {
  const summary = useFinanceSummary(hostelId);
  const money = useMoney();
  const data = (summary.data?.monthly ?? []).map((m) => ({
    ...m, label: format(new Date(`${m.month}-01T00:00:00`), "MMM yy"),
    billed: Number(m.billed), collected: Number(m.collected), expenses: m.expenses === null ? undefined : Number(m.expenses),
  }));
  const showExpenses = (summary.data?.monthly ?? []).some((m) => m.expenses !== null);
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Billing, collections{showExpenses ? " and expenses" : ""}</CardTitle>
        <CardDescription>Last 12 months</CardDescription>
      </CardHeader>
      <CardContent className="h-72">
        {!summary.data ? <Skeleton className="h-full" /> : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ left: 8, right: 8 }}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} stroke="#94a3b8" />
              <YAxis tick={{ fontSize: 12 }} stroke="#94a3b8" width={70} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} formatter={(v) => money(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="billed" name="Billed" fill="#93c5fd" radius={[4, 4, 0, 0]} />
              <Bar dataKey="collected" name="Collected" fill="#2563eb" radius={[4, 4, 0, 0]} />
              {showExpenses && <Bar dataKey="expenses" name="Expenses" fill="#f97316" radius={[4, 4, 0, 0]} />}
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function LatePayersChart({ hostelId, className }: { hostelId: string | null; className?: string }) {
  const summary = useFinanceSummary(hostelId);
  const data = (summary.data?.monthly ?? []).map((m) => ({ label: format(new Date(`${m.month}-01T00:00:00`), "MMM yy"), late: m.late_payers }));
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Late payers</CardTitle>
        <CardDescription>Residents who paid after the due date, or haven't paid</CardDescription>
      </CardHeader>
      <CardContent className="h-72">
        {!summary.data ? <Skeleton className="h-full" /> : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} stroke="#94a3b8" />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#94a3b8" width={30} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} />
              <Bar dataKey="late" name="Residents" fill="#ef4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function UpcomingDues({ hostelId, className }: { hostelId: string | null; className?: string }) {
  const summary = useFinanceSummary(hostelId);
  const money = useMoney();
  const rows = summary.data?.upcoming_dues ?? [];
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="size-4" />Due in the next 7 days</CardTitle>
        <CardDescription>Issued invoices not yet paid</CardDescription>
      </CardHeader>
      <CardContent>
        {!summary.data ? <Skeleton className="h-32" /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing due this week.</p> : (
          <ul className="divide-y">
            {rows.map((d) => (
              <li key={d.invoice_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <Link to={`/invoices/${d.invoice_id}`} className="font-medium hover:underline">{d.resident_name}</Link>
                  <p className="font-mono text-xs text-muted-foreground">{d.invoice_number}</p>
                </div>
                <div className="text-right">
                  <p className="tabular-nums">{money(d.balance)}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(d.due_date)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Compact block for dashboards: the stats, the chart and links into finance. */
export function FinanceDashboardSection({ hostelId }: { hostelId: string | null }) {
  return (
    <section className="mt-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Landmark className="size-5" />Finance</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild><Link to="/defaulters">Defaulters</Link></Button>
          <Button variant="outline" size="sm" asChild><Link to="/finance">Rent management</Link></Button>
        </div>
      </div>
      <FinanceStats hostelId={hostelId} />
      <div className="grid gap-6 lg:grid-cols-3">
        <RevenueChart hostelId={hostelId} className="lg:col-span-2" />
        <UpcomingDues hostelId={hostelId} />
      </div>
    </section>
  );
}
