import { useQuery } from "@tanstack/react-query";
import { Check, CreditCard, Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { daysUntil, fmtDate, fmtMoney } from "@/lib/format";
import type { OrgOverview } from "@/lib/app-types";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { initiateRazorpayCheckout } from "@/lib/razorpay";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

function UsageRow({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm"><span>{label}</span><span className="tabular-nums text-muted-foreground">{used} / {limit ?? "Unlimited"}</span></div>
      <Progress value={limit ? pct : 0} className={cn("h-2", pct >= 90 && "[&>div]:bg-destructive")} />
    </div>
  );
}

export default function Subscription() {
  const org = useOrg();
  const { can, context } = useWorkspace();
  const canManage = can("subscription.manage");

  const overview = useQuery({
    queryKey: ["org", org.id, "overview"],
    queryFn: async () => unwrap(await supabase.rpc("get_org_overview", { p_org: org.id })) as unknown as OrgOverview,
  });
  const plans = useQuery({
    queryKey: ["plans", "public"],
    queryFn: async () => unwrap(await supabase.from("plans").select("*").eq("is_active", true).eq("is_public", true).order("sort_order")),
  });
  const history = useQuery({
    queryKey: ["org", org.id, "subscriptions"],
    queryFn: async () => unwrap(await supabase.from("subscriptions")
      .select("id, status, billing_cycle, price, currency, current_period_start, ended_at, end_reason, created_at, plan:plans(name)")
      .eq("organization_id", org.id).order("created_at", { ascending: false })),
  });

  const keys = [["org", org.id, "overview"], ["org", org.id, "subscriptions"], ["my-context"]];
  const change = useActionMutation(
    (code: string) => supabase.rpc("change_subscription_plan", { p_org: org.id, p_plan_code: code }),
    { success: "Plan changed", invalidate: keys },
  );
  const cancel = useActionMutation(
    (c: boolean) => supabase.rpc("set_subscription_cancel_at_period_end", { p_org: org.id, p_cancel: c }),
    { success: (_r) => "Subscription updated", invalidate: keys },
  );

  const o = overview.data;
  const sub = o?.subscription;

  return (
    <>
      <PageHeader title="Subscription" description="Your HostelHub plan, usage and billing history." />
      {overview.error && <QueryError error={overview.error} />}
      {!o ? <LoadingRows rows={5} /> : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardDescription>Current plan</CardDescription>
              <CardTitle className="flex items-center justify-between text-2xl">
                {sub?.plan.name ?? "None"} {sub && <StatusBadge status={sub.status} />}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {sub?.status === "trialing" && sub.trial_ends_at && (
                <p>Trial ends <strong>{fmtDate(sub.trial_ends_at)}</strong> ({Math.max(0, daysUntil(sub.trial_ends_at))} days left).</p>
              )}
              {sub?.current_period_end && sub.status !== "trialing" && <p>Current period ends {fmtDate(sub.current_period_end)}.</p>}
              {sub?.cancel_at_period_end && <p className="text-warning">Cancels at the end of the current period.</p>}
            </CardContent>
            {canManage && sub && (
              <CardFooter>
                {sub.cancel_at_period_end ? (
                  <Button variant="outline" onClick={() => cancel.mutate(false)}>Keep subscription</Button>
                ) : (
                  <ConfirmDialog title="Cancel subscription?" destructive confirmLabel="Cancel at period end"
                    description="Your organization keeps full access until the current period or trial ends. Data is retained."
                    onConfirm={() => cancel.mutate(true)} trigger={<Button variant="outline">Cancel subscription</Button>} />
                )}
              </CardFooter>
            )}
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Usage</CardTitle><CardDescription>Measured against your plan's limits</CardDescription></CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2">
              <UsageRow label="Hostel branches" used={o.usage.hostels} limit={sub?.plan.max_hostels ?? null} />
              <UsageRow label="Rooms" used={o.usage.rooms} limit={sub?.plan.max_rooms ?? null} />
              <UsageRow label="Residents" used={o.usage.residents} limit={sub?.plan.max_residents ?? null} />
              <UsageRow label="Staff accounts (incl. pending)" used={o.usage.staff + o.usage.pending_staff_invitations} limit={sub?.plan.max_staff ?? null} />
            </CardContent>
          </Card>
        </div>
      )}

      <h2 className="mt-8 mb-3 text-lg font-semibold">Plans</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.data?.map((p) => {
          const current = sub?.plan.code === p.code;
          return (
            <Card key={p.id} className={cn(current && "border-primary ring-2 ring-primary/15")}>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">{p.name}{current && <Badge>Current</Badge>}</CardTitle>
                <CardDescription>{p.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-xl font-semibold">
                  {p.price_monthly === null ? <span className="text-base text-muted-foreground">Contact us</span> : <>{fmtMoney(p.price_monthly, p.currency)}<span className="text-sm font-normal text-muted-foreground">/month</span></>}
                </p>
                <ul className="space-y-1.5 text-muted-foreground">
                  {[`${p.max_hostels ?? "Unlimited"} branches`, `${p.max_rooms ?? "Unlimited"} rooms`, `${p.max_residents ?? "Unlimited"} residents`,
                    `${p.max_staff ?? "Unlimited"} staff accounts`].map((t) => <li key={t} className="flex gap-2"><Check className="size-4 text-success" />{t}</li>)}
                </ul>
              </CardContent>
              {canManage && !current && (
                <CardFooter className="flex flex-col gap-2">
                  {p.price_monthly && Number(p.price_monthly) > 0 ? (
                    <Button
                      className="w-full"
                      onClick={() =>
                        initiateRazorpayCheckout({
                          organization_id: org.id,
                          purpose: "subscription",
                          plan_code: p.code,
                          billing_cycle: "monthly",
                          prefill: { name: context?.profile?.full_name, email: context?.profile?.email },
                          description: `${p.name} Monthly Subscription`,
                        })
                          .then((r) => toast.success(r.message))
                          .catch((e) => toast.error(errorMessage(e)))
                      }
                    >
                      <CreditCard className="size-4" />Pay & upgrade ({fmtMoney(p.price_monthly, p.currency)})
                    </Button>
                  ) : (
                    <ConfirmDialog title={`Switch to ${p.name}?`} confirmLabel="Switch plan"
                      description={sub?.status === "trialing" ? "Your trial continues on the new plan until its original end date." : "The plan changes immediately."}
                      onConfirm={() => change.mutate(p.code)}
                      trigger={<Button variant="outline" className="w-full" disabled={change.isPending}>Switch to {p.name}</Button>} />
                  )}
                </CardFooter>
              )}
            </Card>
          );
        })}
      </div>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Info className="size-3.5" /> Online subscription upgrades create verified Razorpay orders settled via webhook.
      </p>

      <Card className="mt-8">
        <CardHeader><CardTitle>Billing history</CardTitle><CardDescription>Every plan your organization has been on</CardDescription></CardHeader>
        <CardContent>
          {history.error ? <QueryError error={history.error} /> : (
            <Table>
              <TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Status</TableHead><TableHead>Cycle</TableHead><TableHead>Price</TableHead><TableHead>Started</TableHead><TableHead>Ended</TableHead></TableRow></TableHeader>
              <TableBody>
                {history.data?.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.plan?.name}</TableCell>
                    <TableCell><StatusBadge status={s.status} /></TableCell>
                    <TableCell className="capitalize">{s.billing_cycle}</TableCell>
                    <TableCell>{fmtMoney(s.price, s.currency)}</TableCell>
                    <TableCell>{fmtDate(s.current_period_start)}</TableCell>
                    <TableCell>{s.ended_at ? `${fmtDate(s.ended_at)}${s.end_reason ? ` · ${s.end_reason.replace(/_/g, " ")}` : ""}` : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
