import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { getSectorTheme, SECTOR_THEMES, type SectorThemeKey } from "@/lib/themes";
import type { Database } from "@/integrations/supabase/types";

type SubStatus = Database["public"]["Enums"]["subscription_status"];
type Org = { id: string; name: string; slug: string; status: string };

export default function PlatformOrganizations() {
  const [search, setSearch] = useState("");
  const [suspendOrg, setSuspendOrg] = useState<Org | null>(null);
  const [reason, setReason] = useState("");
  const [planOrg, setPlanOrg] = useState<Org | null>(null);
  const [plan, setPlan] = useState({ code: "", status: "active" as SubStatus, end: "" });
  const [themeOrg, setThemeOrg] = useState<(Org & { theme_key?: string | null }) | null>(null);
  const [selectedTheme, setSelectedTheme] = useState<SectorThemeKey>("corporate_pg");

  const orgs = useQuery({
    queryKey: ["platform", "organizations"],
    queryFn: async () => unwrap(await supabase.from("organizations")
      .select("id, name, slug, status, status_reason, theme_key, created_at, subscriptions(status, trial_ends_at, current_period_end, plan:plans(name))")
      .order("created_at", { ascending: false })),
  });
  const plans = useQuery({
    queryKey: ["platform", "plans"],
    queryFn: async () => unwrap(await supabase.from("plans").select("code, name").order("sort_order")),
  });

  const keys = [["platform"], ["my-context"]];
  const setStatus = useActionMutation(
    (a: { org: string; status: "active" | "suspended"; reason?: string }) =>
      supabase.rpc("platform_set_organization_status", { p_org: a.org, p_status: a.status, p_reason: a.reason ?? "" }),
    { success: "Organization updated", invalidate: keys, onSuccess: () => { setSuspendOrg(null); setReason(""); } },
  );
  const assign = useActionMutation(
    () => supabase.rpc("platform_assign_subscription", {
      p_org: planOrg!.id, p_plan_code: plan.code, p_status: plan.status,
      ...(plan.end ? { p_period_end: new Date(plan.end).toISOString() } : {}),
    }),
    { success: "Subscription assigned", invalidate: keys, onSuccess: () => setPlanOrg(null) },
  );
  const assignTheme = useActionMutation(
    () => supabase.rpc("platform_set_organization_theme", { p_org: themeOrg!.id, p_theme_key: selectedTheme }),
    { success: "Sector theme updated", invalidate: keys, onSuccess: () => setThemeOrg(null) },
  );

  const q = search.trim().toLowerCase();
  const rows = (orgs.data ?? []).filter((o) => !q || o.name.toLowerCase().includes(q) || o.slug.includes(q));

  return (
    <>
      <PageHeader title="Organizations" description="Every tenant on the platform. Tenant operational data is not visible here by design." />
      <div className="relative mb-4 max-w-xs">
        <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search organizations" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <Card>
        <CardContent>
          {orgs.error ? <QueryError error={orgs.error} /> : orgs.isLoading ? <LoadingRows /> : (
            <Table>
              <TableHeader><TableRow><TableHead>Organization</TableHead><TableHead>Sector Theme</TableHead><TableHead>Status</TableHead><TableHead>Plan</TableHead><TableHead>Renews / ends</TableHead><TableHead>Created</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {rows.map((o) => {
                  const sub = o.subscriptions.find((s) => ["trialing", "active", "past_due"].includes(s.status));
                  const th = getSectorTheme(o.theme_key);
                  return (
                    <TableRow key={o.id}>
                      <TableCell>
                        <div className="font-medium">{o.name}</div>
                        <div className="text-xs text-muted-foreground">{o.slug}</div>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <span className="size-2.5 rounded-full" style={{ backgroundColor: th.swatches.primary }} />
                          {th.shortLabel}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={o.status} />
                        {o.status_reason && <div className="mt-1 text-xs text-muted-foreground">{o.status_reason}</div>}
                      </TableCell>
                      <TableCell>{sub ? <div className="flex items-center gap-2">{sub.plan?.name}<StatusBadge status={sub.status} /></div> : <span className="text-muted-foreground">None</span>}</TableCell>
                      <TableCell className="text-sm">{fmtDate(sub?.trial_ends_at ?? sub?.current_period_end)}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{fmtDate(o.created_at)}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Organization actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => { setPlanOrg(o); setPlan({ code: "", status: "active", end: "" }); }}>Assign plan…</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => { setThemeOrg(o); setSelectedTheme(getSectorTheme(o.theme_key).key); }}>Change theme…</DropdownMenuItem>
                            {o.status === "active" ? (
                              <DropdownMenuItem className="text-destructive" onClick={() => setSuspendOrg(o)}>Suspend…</DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onClick={() => setStatus.mutate({ org: o.id, status: "active" })}>Reactivate</DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!suspendOrg} onOpenChange={(o) => !o && setSuspendOrg(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend {suspendOrg?.name}?</DialogTitle>
            <DialogDescription>Staff lose access to the organization's data until it is reactivated. Nothing is deleted.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2"><Label htmlFor="reason">Reason (shown to the organization)</Label><Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSuspendOrg(null)}>Cancel</Button>
            <Button variant="destructive" disabled={!reason.trim() || setStatus.isPending}
              onClick={() => setStatus.mutate({ org: suspendOrg!.id, status: "suspended", reason })}>Suspend</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!planOrg} onOpenChange={(o) => !o && setPlanOrg(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign a plan to {planOrg?.name}</DialogTitle>
            <DialogDescription>Ends the current subscription and starts this one. Use for offline payments and custom deals.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="space-y-2">
              <Label>Plan</Label>
              <Select value={plan.code} onValueChange={(code) => setPlan((p) => ({ ...p, code }))}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Choose a plan" /></SelectTrigger>
                <SelectContent>{plans.data?.map((p) => <SelectItem key={p.code} value={p.code}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={plan.status} onValueChange={(status) => setPlan((p) => ({ ...p, status: status as SubStatus }))}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{(["active", "trialing", "past_due"] as const).map((s) => <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="end">Period end {plan.status === "trialing" ? "(required)" : "(optional)"}</Label>
              <Input id="end" type="date" value={plan.end} onChange={(e) => setPlan((p) => ({ ...p, end: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanOrg(null)}>Cancel</Button>
            <Button disabled={!plan.code || assign.isPending} onClick={() => assign.mutate(undefined)}>Assign plan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!themeOrg} onOpenChange={(o) => !o && setThemeOrg(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sector theme for {themeOrg?.name}</DialogTitle>
            <DialogDescription>Select the institutional or hospitality theme for this hostel organization.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Sector Theme</Label>
            <Select value={selectedTheme} onValueChange={(v) => setSelectedTheme(v as SectorThemeKey)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SECTOR_THEMES.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.name} ({t.category})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setThemeOrg(null)}>Cancel</Button>
            <Button disabled={assignTheme.isPending} onClick={() => assignTheme.mutate(undefined)}>Save theme</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
