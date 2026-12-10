import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Plus, Receipt, Star, UtensilsCrossed, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAttendanceResidents } from "@/hooks/use-attendance-data";
import {
  useFoodExpenses, useFoodPreferences, useMealAttendance, useMealFeedback, useMealPlans, useMealSubscriptions,
} from "@/hooks/use-operations-data";
import { useMoney } from "@/hooks/use-finance-data";
import { useBranch, useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDate } from "@/lib/format";
import {
  FOOD_EXPENSE_CATEGORIES, MEAL_SLOTS, dietTypeLabel, mealSlotLabel,
  type FoodExpenseCategory, type MealPlan, type MealSlot,
} from "@/lib/operations-types";

export default function KitchenMess() {
  const { org, can, hasRole } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const money = useMoney();
  const isOrgWide = hasRole("org_owner", "org_admin");

  const [mealDate, setMealDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");

  const plans = useMealPlans(scope);
  const subs = useMealSubscriptions(scope);
  const attendance = useMealAttendance(scope, mealDate);
  const prefs = useFoodPreferences(scope);
  const feedback = useMealFeedback(scope);
  const expenses = useFoodExpenses(scope);
  const residents = useAttendanceResidents(scope);

  const [planDialog, setPlanDialog] = useState<MealPlan | null | undefined>(undefined);
  const [subDialog, setSubDialog] = useState(false);
  const [expDialog, setExpDialog] = useState(false);

  const canManage = can("kitchen.manage");
  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const planMap = useMemo(() => new Map((plans.data ?? []).map((p) => [p.id, p])), [plans.data]);
  const prefMap = useMemo(() => new Map((prefs.data ?? []).map((p) => [p.resident_id, p])), [prefs.data]);

  const attSet = useMemo(() => {
    const s = new Set<string>();
    for (const a of attendance.data ?? []) {
      if (a.meal_slot === mealSlot && a.attended) s.add(a.resident_id);
    }
    return s;
  }, [attendance.data, mealSlot]);

  const markMeal = useActionMutation(
    (args: { residentId: string; attended: boolean }) =>
      supabase.rpc("mark_meal_attendance", {
        p_org: org!.id,
        p_resident_id: args.residentId,
        p_meal_date: mealDate,
        p_meal_slot: mealSlot,
        p_attended: args.attended,
      }),
    { invalidate: [["org", org?.id, "kitchen", "attendance"]], success: "Meal attendance updated" },
  );

  const activeSubs = (subs.data ?? []).filter((s) => s.status === "active");
  const totalExpenses = (expenses.data ?? []).reduce((acc, e) => acc + Number(e.amount), 0);
  const avgRating = (feedback.data ?? []).length
    ? (feedback.data!.reduce((a, f) => a + f.rating, 0) / feedback.data!.length).toFixed(1)
    : "—";

  return (
    <>
      <PageHeader
        title="Kitchen & Mess"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · meal plans, subscriptions, meal attendance, allergies and food expenses`}
        actions={
          <>
            <Button variant="outline" asChild><Link to="/menu">Food menu</Link></Button>
            {canManage && <Button variant="outline" onClick={() => setExpDialog(true)}><Receipt className="size-4" />Log food expense</Button>}
            {canManage && <Button onClick={() => setSubDialog(true)}><Plus className="size-4" />Assign meal plan</Button>}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active mess subscriptions" icon={Users} value={activeSubs.length} />
        <StatCard label={`${mealSlotLabel(mealSlot)} served`} icon={UtensilsCrossed} tone="success" value={attSet.size} />
        <StatCard label="Average meal rating" icon={Star} value={avgRating === "—" ? "—" : `${avgRating} / 5`} />
        <StatCard label="Logged food expenses" icon={Receipt} value={money(totalExpenses)} />
      </div>

      <Tabs defaultValue="attendance" className="mt-6">
        <TabsList className="flex-wrap">
          <TabsTrigger value="attendance">Meal attendance</TabsTrigger>
          <TabsTrigger value="subscriptions">Subscriptions ({subs.data?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="plans">Meal plans ({plans.data?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="preferences">Diet & allergies ({prefs.data?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="expenses">Food expenses ({expenses.data?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="feedback">Feedback ({feedback.data?.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="attendance" className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-3">
            <Input type="date" className="w-44 bg-white" value={mealDate} onChange={(e) => setMealDate(e.target.value)} />
            <Select value={mealSlot} onValueChange={(v) => setMealSlot(v as MealSlot)}>
              <SelectTrigger className="w-44 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MEAL_SLOTS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Card>
            <CardContent className="p-0">
              {residents.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Resident</TableHead>
                      <TableHead>Mess plan</TableHead>
                      <TableHead>Diet & allergies</TableHead>
                      <TableHead className="text-right">Marked</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(residents.data ?? []).filter((r) => r.status === "active").map((r) => {
                      const sub = activeSubs.find((s) => s.resident_id === r.id);
                      const pref = prefMap.get(r.id);
                      const attended = attSet.has(r.id);
                      return (
                        <TableRow key={r.id}>
                          <TableCell>
                            <p className="font-medium">{r.full_name}</p>
                            <p className="font-mono text-xs text-muted-foreground">{r.resident_code}{r.room ? ` · ${r.room}` : ""}</p>
                          </TableCell>
                          <TableCell className="text-sm">{sub ? planMap.get(sub.meal_plan_id)?.name ?? "Subscribed" : "No plan"}</TableCell>
                          <TableCell className="text-sm">
                            {pref ? (
                              <>
                                <span>{dietTypeLabel(pref.diet_type)}</span>
                                {pref.allergies && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">Allergy: {pref.allergies}</span>}
                              </>
                            ) : "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant={attended ? "default" : "outline"}
                              disabled={!canManage || markMeal.isPending}
                              onClick={() => markMeal.mutate({ residentId: r.id, attended: !attended })}
                            >
                              {attended ? <><Check className="size-3.5" />Served</> : "Mark served"}
                            </Button>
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

        <TabsContent value="subscriptions" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {subs.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                (subs.data ?? []).length === 0 ? <EmptyState icon={UtensilsCrossed} title="No meal subscriptions yet" description="Assign residents to a meal plan to track monthly mess charges." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Resident</TableHead><TableHead>Meal plan</TableHead><TableHead>Monthly charge</TableHead><TableHead>Start date</TableHead><TableHead>Status</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {subs.data!.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-medium">{residentMap.get(s.resident_id)?.full_name ?? "Resident"}</TableCell>
                        <TableCell>{planMap.get(s.meal_plan_id)?.name ?? "Plan"}</TableCell>
                        <TableCell className="tabular-nums">{money(Number(s.monthly_charge))}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{fmtDate(s.start_date)}</TableCell>
                        <TableCell><StatusBadge status={s.status} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plans" className="mt-4 space-y-4">
          {canManage && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setPlanDialog(null)}><Plus className="size-4" />New meal plan</Button>
            </div>
          )}
          <Card>
            <CardContent className="p-0">
              {plans.isLoading ? <div className="p-6"><LoadingRows rows={3} /></div> :
                (plans.data ?? []).length === 0 ? <EmptyState icon={UtensilsCrossed} title="No meal plans yet" description="Create monthly mess tiers such as Full Mess or Breakfast + Dinner." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Plan</TableHead><TableHead>Included meals</TableHead><TableHead>Monthly price</TableHead><TableHead>Status</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {plans.data!.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>
                          <p className="font-medium">{p.name}</p>
                          {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {[
                            p.includes_breakfast && "Breakfast",
                            p.includes_lunch && "Lunch",
                            p.includes_snacks && "Snacks",
                            p.includes_dinner && "Dinner",
                          ].filter(Boolean).join(" · ")}
                        </TableCell>
                        <TableCell className="font-medium tabular-nums">{money(Number(p.monthly_price))}</TableCell>
                        <TableCell><StatusBadge status={p.is_active ? "active" : "inactive"} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preferences" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {(prefs.data ?? []).length === 0 ? <EmptyState icon={Users} title="No diet preferences recorded" description="Residents can set their diet type and food allergies from their portal." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Resident</TableHead><TableHead>Diet</TableHead><TableHead>Allergies</TableHead><TableHead>Spice</TableHead><TableHead>Notes</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {prefs.data!.map((p) => (
                      <TableRow key={p.resident_id}>
                        <TableCell className="font-medium">{residentMap.get(p.resident_id)?.full_name ?? "Resident"}</TableCell>
                        <TableCell>{dietTypeLabel(p.diet_type)}</TableCell>
                        <TableCell className="text-sm text-red-700">{p.allergies || "None"}</TableCell>
                        <TableCell className="capitalize text-sm">{p.spice_level || "—"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{p.notes || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="expenses" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {expenses.error ? <div className="p-6"><QueryError error={expenses.error} /></div> :
                (expenses.data ?? []).length === 0 ? <EmptyState icon={Receipt} title="No food expenses yet" description="Log groceries, fuel, dairy and kitchen expenses here." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Date</TableHead><TableHead>Title</TableHead><TableHead>Category</TableHead><TableHead>Vendor</TableHead><TableHead className="text-right">Amount</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenses.data!.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="text-sm">{fmtDate(e.expense_date)}</TableCell>
                        <TableCell className="font-medium">{e.title}</TableCell>
                        <TableCell className="capitalize text-sm">{e.category.replace(/_/g, " ")}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{e.vendor || "—"}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money(Number(e.amount))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="feedback" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {(feedback.data ?? []).length === 0 ? <EmptyState icon={Star} title="No meal feedback yet" description="Ratings submitted by residents appear here." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Date & Slot</TableHead><TableHead>Resident</TableHead><TableHead>Rating</TableHead><TableHead>Comments</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {feedback.data!.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell className="text-sm">{fmtDate(f.meal_date)} · {mealSlotLabel(f.meal_slot)}</TableCell>
                        <TableCell className="font-medium">{residentMap.get(f.resident_id)?.full_name ?? "Resident"}</TableCell>
                        <TableCell className="font-semibold text-amber-600">{f.rating} / 5</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{f.comments || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {planDialog !== undefined && <MealPlanDialog isOrgWide={isOrgWide} onClose={() => setPlanDialog(undefined)} />}
      {subDialog && <AssignSubscriptionDialog open={subDialog} onOpenChange={setSubDialog} residents={(residents.data ?? []).filter((r) => r.status === "active")} plans={(plans.data ?? []).filter((p) => p.is_active)} />}
      {expDialog && <FoodExpenseDialog open={expDialog} onOpenChange={setExpDialog} />}
    </>
  );
}

function MealPlanDialog({ isOrgWide, onClose }: { isOrgWide: boolean; onClose: () => void }) {
  const { org } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const [branchId, setBranchId] = useState(isOrgWide ? "org" : hostel?.id ?? hostels[0]?.id ?? "");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("3500");
  const [desc, setDesc] = useState("");
  const [b, setB] = useState(true);
  const [l, setL] = useState(true);
  const [s, setS] = useState(true);
  const [d, setD] = useState(true);

  const mut = useActionMutation(
    () =>
      supabase.from("meal_plans").insert({
        organization_id: org!.id,
        hostel_id: branchId === "org" ? null : branchId || null,
        name: name.trim(),
        monthly_price: Math.max(0, Number(price) || 0),
        description: desc.trim() || null,
        includes_breakfast: b,
        includes_lunch: l,
        includes_snacks: s,
        includes_dinner: d,
      }),
    { invalidate: [["org", org?.id, "kitchen", "plans"]], success: "Meal plan created", onSuccess: onClose },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>New meal plan</DialogTitle><DialogDescription>Configure mess pricing and included meal slots.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Scope</Label>
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {isOrgWide && <SelectItem value="org">All branches</SelectItem>}
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mp-price">Monthly price</Label>
              <Input id="mp-price" type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp-name">Plan name</Label>
            <Input id="mp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Full Mess" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp-desc">Description</Label>
            <Input id="mp-desc" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional details" />
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={b} onCheckedChange={(v) => setB(!!v)} />Breakfast</label>
            <label className="flex items-center gap-2"><Checkbox checked={l} onCheckedChange={(v) => setL(!!v)} />Lunch</label>
            <label className="flex items-center gap-2"><Checkbox checked={s} onCheckedChange={(v) => setS(!!v)} />Snacks</label>
            <label className="flex items-center gap-2"><Checkbox checked={d} onCheckedChange={(v) => setD(!!v)} />Dinner</label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={name.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : "Create plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssignSubscriptionDialog({
  open,
  onOpenChange,
  residents,
  plans,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  residents: { id: string; hostel_id: string; full_name: string; resident_code: string }[];
  plans: MealPlan[];
}) {
  const { org } = useWorkspace();
  const [resId, setResId] = useState(residents[0]?.id ?? "");
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");

  const r = residents.find((x) => x.id === (resId || residents[0]?.id));
  const p = plans.find((x) => x.id === (planId || plans[0]?.id));

  const mut = useActionMutation(
    () =>
      supabase.from("resident_meal_subscriptions").insert({
        organization_id: org!.id,
        hostel_id: r!.hostel_id,
        resident_id: r!.id,
        meal_plan_id: p!.id,
        monthly_charge: Number(p!.monthly_price),
      }),
    { invalidate: [["org", org?.id, "kitchen", "subs"]], success: "Meal plan assigned", onSuccess: () => onOpenChange(false) },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Assign meal subscription</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Resident</Label>
            <Select value={r?.id ?? ""} onValueChange={setResId}>
              <SelectTrigger><SelectValue placeholder="Choose resident" /></SelectTrigger>
              <SelectContent>{residents.map((x) => <SelectItem key={x.id} value={x.id}>{x.full_name} ({x.resident_code})</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Meal plan</Label>
            <Select value={p?.id ?? ""} onValueChange={setPlanId}>
              <SelectTrigger><SelectValue placeholder="Choose plan" /></SelectTrigger>
              <SelectContent>{plans.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!r || !p || mut.isPending} onClick={() => mut.mutate(undefined)}>Assign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FoodExpenseDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { org } = useWorkspace();
  const { working, hostels } = useWorkingBranch();
  const [branchId, setBranchId] = useState(working?.id ?? "");
  const [title, setTitle] = useState("");
  const [cat, setCat] = useState<FoodExpenseCategory>("groceries");
  const [amount, setAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [notes, setNotes] = useState("");

  const resolvedBranch = branchId || working?.id || "";

  const mut = useActionMutation(
    () =>
      supabase.from("food_expenses").insert({
        organization_id: org!.id,
        hostel_id: resolvedBranch,
        title: title.trim(),
        category: cat,
        amount: Number(amount),
        vendor: vendor.trim() || null,
        notes: notes.trim() || null,
      }),
    {
      invalidate: [["org", org?.id, "kitchen", "expenses"]],
      success: "Food expense recorded",
      onSuccess: () => {
        setTitle("");
        setAmount("");
        setVendor("");
        setNotes("");
        onOpenChange(false);
      },
    },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Log food expense</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {hostels.length > 1 && (
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <Select value={resolvedBranch} onValueChange={setBranchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="fe-title">Description</Label>
            <Input id="fe-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fresh vegetables purchase" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={cat} onValueChange={(v) => setCat(v as FoodExpenseCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{FOOD_EXPENSE_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fe-amt">Amount</Label>
              <Input id="fe-amt" type="number" min="1" step="10" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fe-vendor">Vendor (optional)</Label>
            <Input id="fe-vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fe-notes">Notes</Label>
            <Textarea id="fe-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!resolvedBranch || title.trim().length < 2 || Number(amount) <= 0 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            Save expense
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
