import { useMemo, useState } from "react";
import { addDays, format, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Plus, Soup, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useFoodMenus } from "@/hooks/use-operations-data";
import { useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { MEAL_SLOTS, mealSlotLabel, type FoodMenu, type MealSlot } from "@/lib/operations-types";

export default function FoodMenuPage() {
  const { can } = useWorkspace();
  const { working } = useWorkingBranch();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const startStr = format(days[0], "yyyy-MM-dd");
  const endStr = format(days[6], "yyyy-MM-dd");

  const menus = useFoodMenus(working?.id ?? null, startStr, endStr);
  const canManage = can("kitchen.manage");
  const [editing, setEditing] = useState<{ date: string; slot: MealSlot; existing?: FoodMenu } | null>(null);

  const byKey = useMemo(() => {
    const m = new Map<string, FoodMenu>();
    for (const row of menus.data ?? []) m.set(`${row.menu_date}|${row.meal_slot}`, row);
    return m;
  }, [menus.data]);

  return (
    <>
      <PageHeader
        title="Weekly Food Menu"
        description={`${working ? working.name : "Select a branch"} · daily breakfast, lunch, snacks and dinner`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Previous week" onClick={() => setWeekStart((d) => addDays(d, -7))}>
              <ChevronLeft className="size-4" />
            </Button>
            <span className="text-sm font-medium">{format(days[0], "dd MMM")} – {format(days[6], "dd MMM yyyy")}</span>
            <Button variant="outline" size="icon" aria-label="Next week" onClick={() => setWeekStart((d) => addDays(d, 7))}>
              <ChevronRight className="size-4" />
            </Button>
            {canManage && working && (
              <Button onClick={() => setEditing({ date: format(new Date(), "yyyy-MM-dd"), slot: "lunch" })}>
                <Plus className="size-4" />Set meal
              </Button>
            )}
          </div>
        }
      />

      {!working ? (
        <EmptyState icon={Soup} title="No hostel branch yet" description="Create a hostel branch before configuring daily menus." />
      ) : menus.isLoading ? (
        <LoadingRows rows={5} />
      ) : menus.error ? (
        <QueryError error={menus.error} />
      ) : (
        <div className="grid gap-4">
          {days.map((day) => {
            const iso = format(day, "yyyy-MM-dd");
            return (
              <Card key={iso}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">{format(day, "EEEE, dd MMM")}</CardTitle>
                  <CardDescription>Click any meal slot to set or update menu items</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {MEAL_SLOTS.map((slot) => {
                    const entry = byKey.get(`${iso}|${slot.value}`);
                    return (
                      <button
                        key={slot.value}
                        type="button"
                        disabled={!canManage}
                        onClick={() => setEditing({ date: iso, slot: slot.value, existing: entry })}
                        className="flex flex-col items-start rounded-lg border bg-slate-50/70 p-3 text-left transition hover:border-primary/40 hover:bg-white disabled:cursor-default"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">{slot.label}</span>
                          {entry?.is_special && <Badge variant="secondary" className="gap-1 text-[10px]"><Sparkles className="size-3" />Special</Badge>}
                        </div>
                        {entry ? (
                          <div className="mt-1.5 space-y-1 text-xs">
                            <p className="font-medium text-slate-900">{entry.items}</p>
                            {entry.veg_items && <p className="text-green-700">Veg: {entry.veg_items}</p>}
                            {entry.non_veg_items && <p className="text-orange-700">Non-veg: {entry.non_veg_items}</p>}
                          </div>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">Not set</p>
                        )}
                      </button>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {editing && working && (
        <MenuEntryDialog
          hostelId={working.id}
          initial={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function MenuEntryDialog({
  hostelId,
  initial,
  onClose,
}: {
  hostelId: string;
  initial: { date: string; slot: MealSlot; existing?: FoodMenu };
  onClose: () => void;
}) {
  const { org } = useWorkspace();
  const [date, setDate] = useState(initial.date);
  const [slot, setSlot] = useState<MealSlot>(initial.slot);
  const [items, setItems] = useState(initial.existing?.items ?? "");
  const [veg, setVeg] = useState(initial.existing?.veg_items ?? "");
  const [nonVeg, setNonVeg] = useState(initial.existing?.non_veg_items ?? "");
  const [isSpecial, setIsSpecial] = useState(initial.existing?.is_special ?? false);

  const mut = useActionMutation(
    () =>
      supabase.from("food_menus").upsert(
        {
          organization_id: org!.id,
          hostel_id: hostelId,
          menu_date: date,
          meal_slot: slot,
          items: items.trim(),
          veg_items: veg.trim() || null,
          non_veg_items: nonVeg.trim() || null,
          is_special: isSpecial,
        },
        { onConflict: "hostel_id,menu_date,meal_slot" },
      ),
    { invalidate: [["org", org?.id, "kitchen", "menus"]], success: `${mealSlotLabel(slot)} menu saved`, onSuccess: onClose },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit menu · {mealSlotLabel(slot)}</DialogTitle>
          <DialogDescription>Residents see upcoming menus on their portal.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mn-date">Date</Label>
              <Input id="mn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Meal slot</Label>
              <Select value={slot} onValueChange={(v) => setSlot(v as MealSlot)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MEAL_SLOTS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mn-items">Main menu items</Label>
            <Textarea id="mn-items" value={items} onChange={(e) => setItems(e.target.value)} placeholder="e.g. Dal Tadka, Jeera Rice, Roti, Salad" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mn-veg">Veg special (optional)</Label>
              <Input id="mn-veg" value={veg} onChange={(e) => setVeg(e.target.value)} placeholder="Paneer Tikka" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mn-nv">Non-veg option (optional)</Label>
              <Input id="mn-nv" value={nonVeg} onChange={(e) => setNonVeg(e.target.value)} placeholder="Chicken Curry" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={isSpecial} onCheckedChange={(v) => setIsSpecial(!!v)} />
            Highlight as festival / special meal
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={items.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>Save menu</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
