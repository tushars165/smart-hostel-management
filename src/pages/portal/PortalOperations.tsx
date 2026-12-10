import { useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, Plus, Soup, Star, UtensilsCrossed, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { uploadOperationsMedia, useResidentOperationsPortal } from "@/hooks/use-operations-data";
import { checkFile } from "@/hooks/use-resident-data";
import { fmtDate, fmtDateTime } from "@/lib/format";
import {
  DIET_TYPES, MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, MEAL_SLOTS,
  dietTypeLabel, maintCategoryLabel, mealSlotLabel,
  type DietType, type MaintenanceCategory, type MaintenancePriority, type MealSlot,
} from "@/lib/operations-types";

export function ResidentOperationsSection({ orgId }: { orgId: string }) {
  const q = useResidentOperationsPortal();
  const [prefOpen, setPrefOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [complaintOpen, setComplaintOpen] = useState(false);

  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const data = q.data?.find((x) => x.organization_id === orgId);
  if (!data) return null;

  const today = new Date().toISOString().slice(0, 10);
  const todayMenus = data.menus.filter((m) => m.menu_date === today);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><UtensilsCrossed className="size-4" />Mess & diet</CardTitle>
          <CardDescription>
            {data.meal_subscription ? `${data.meal_subscription.plan_name} (${data.meal_subscription.status})` : "No active meal plan"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {data.food_preference ? (
            <div className="space-y-1">
              <p><span className="text-muted-foreground">Diet:</span> <strong>{dietTypeLabel(data.food_preference.diet_type)}</strong></p>
              {data.food_preference.allergies && <p className="text-red-700">Allergies: {data.food_preference.allergies}</p>}
              {data.food_preference.spice_level && <p className="capitalize text-muted-foreground">Spice: {data.food_preference.spice_level}</p>}
            </div>
          ) : (
            <p className="text-muted-foreground">No dietary preferences saved yet.</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="outline" onClick={() => setPrefOpen(true)}>Update diet</Button>
            <Button size="sm" variant="outline" onClick={() => setFeedbackOpen(true)}><Star className="size-3.5" />Rate meal</Button>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Soup className="size-4" />Today's food menu</CardTitle>
          <CardDescription>{fmtDate(today)}</CardDescription>
        </CardHeader>
        <CardContent>
          {todayMenus.length === 0 ? (
            <p className="text-sm text-muted-foreground">Menu for today hasn't been posted yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {todayMenus.map((m) => (
                <div key={m.id} className="rounded-lg border bg-slate-50 p-3 text-xs">
                  <p className="font-semibold uppercase tracking-wide text-slate-600">{mealSlotLabel(m.meal_slot)}</p>
                  <p className="mt-1 font-medium text-slate-900">{m.items}</p>
                  {m.veg_items && <p className="mt-0.5 text-green-700">Veg: {m.veg_items}</p>}
                  {m.non_veg_items && <p className="text-orange-700">Non-veg: {m.non_veg_items}</p>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader className="flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2"><Wrench className="size-4" />Maintenance complaints</CardTitle>
            <CardDescription>Report electrical, plumbing, Wi-Fi or room issues and track progress</CardDescription>
          </div>
          <Button size="sm" onClick={() => setComplaintOpen(true)}><Plus className="size-4" />Report issue</Button>
        </CardHeader>
        <CardContent>
          {data.maintenance.length === 0 ? (
            <p className="text-sm text-muted-foreground">No maintenance requests submitted yet.</p>
          ) : (
            <div className="space-y-3">
              {data.maintenance.map((m) => (
                <div key={m.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium">{m.request_number}</span>
                      <span className="font-semibold">{m.title}</span>
                      <StatusBadge status={m.priority} />
                      <StatusBadge status={m.status} />
                    </div>
                    <span className="text-xs text-muted-foreground">{maintCategoryLabel(m.category)} · {fmtDateTime(m.created_at)}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{m.description}</p>
                  {m.resolution_summary && <p className="mt-1 text-xs font-medium text-green-700">Resolution: {m.resolution_summary}</p>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {prefOpen && (
        <FoodPrefDialog
          residentId={data.resident_id}
          initial={data.food_preference}
          onClose={() => setPrefOpen(false)}
        />
      )}
      {feedbackOpen && <MealFeedbackDialog residentId={data.resident_id} onClose={() => setFeedbackOpen(false)} />}
      {complaintOpen && (
        <ResidentComplaintDialog
          orgId={orgId}
          hostelId={data.hostel_id}
          residentId={data.resident_id}
          roomId={data.room_id}
          onClose={() => setComplaintOpen(false)}
        />
      )}
    </>
  );
}

function FoodPrefDialog({
  residentId,
  initial,
  onClose,
}: {
  residentId: string;
  initial: { diet_type: DietType; allergies: string | null; spice_level: string | null; notes: string | null } | null;
  onClose: () => void;
}) {
  const [diet, setDiet] = useState<DietType>(initial?.diet_type ?? "veg");
  const [allergies, setAllergies] = useState(initial?.allergies ?? "");
  const [spice, setSpice] = useState(initial?.spice_level ?? "medium");

  const mut = useActionMutation(
    () =>
      supabase.rpc("save_food_preference", {
        p_resident_id: residentId,
        p_diet_type: diet,
        p_allergies: allergies.trim() || undefined,
        p_spice_level: spice,
      }),
    { invalidate: [["portal", "resident-operations"]], success: "Dietary preferences saved", onSuccess: onClose },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Food & allergy preferences</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Diet type</Label>
              <Select value={diet} onValueChange={(v) => setDiet(v as DietType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DIET_TYPES.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Spice preference</Label>
              <Select value={spice} onValueChange={setSpice}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mild">Mild</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="spicy">Spicy</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fp-all">Allergies (important)</Label>
            <Input id="fp-all" value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="e.g. Peanuts, lactose" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={mut.isPending} onClick={() => mut.mutate(undefined)}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MealFeedbackDialog({ residentId, onClose }: { residentId: string; onClose: () => void }) {
  const [slot, setSlot] = useState<MealSlot>("lunch");
  const [rating, setRating] = useState("5");
  const [comments, setComments] = useState("");

  const mut = useActionMutation(
    () =>
      supabase.rpc("submit_meal_feedback", {
        p_resident_id: residentId,
        p_meal_date: new Date().toISOString().slice(0, 10),
        p_meal_slot: slot,
        p_rating: Number(rating),
        p_comments: comments.trim() || undefined,
      }),
    { invalidate: [["portal", "resident-operations"]], success: "Thank you for your feedback", onSuccess: onClose },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Rate today's meal</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Meal</Label>
              <Select value={slot} onValueChange={(v) => setSlot(v as MealSlot)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MEAL_SLOTS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Rating</Label>
              <Select value={rating} onValueChange={setRating}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[5, 4, 3, 2, 1].map((n) => <SelectItem key={n} value={String(n)}>{n} / 5</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="fb-com">Comments (optional)</Label><Textarea id="fb-com" value={comments} onChange={(e) => setComments(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={mut.isPending} onClick={() => mut.mutate(undefined)}>Submit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResidentComplaintDialog({
  orgId,
  hostelId,
  residentId,
  roomId,
  onClose,
}: {
  orgId: string;
  hostelId: string;
  residentId: string;
  roomId: string | null;
  onClose: () => void;
}) {
  const [cat, setCat] = useState<MaintenanceCategory>("electrical");
  const [priority, setPriority] = useState<MaintenancePriority>("medium");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const mut = useActionMutation(
    async () => {
      let path: string | undefined;
      if (photo) path = await uploadOperationsMedia(orgId, hostelId, "maintenance", photo);
      return supabase.rpc("submit_maintenance_request", {
        p_org: orgId,
        p_hostel_id: hostelId,
        p_category: cat,
        p_title: title.trim(),
        p_description: desc.trim(),
        p_priority: priority,
        p_resident_id: residentId,
        p_room_id: roomId ?? undefined,
        p_photo_path: path,
      });
    },
    { invalidate: [["portal", "resident-operations"]], success: "Maintenance complaint submitted", onSuccess: onClose },
  );

  const pick = (f?: File) => {
    if (!f) return;
    const err = checkFile(f, "photo");
    if (err) { toast.error(err); return; }
    setPhoto(f);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report maintenance issue</DialogTitle>
          <DialogDescription>Our maintenance team will be assigned and keep you updated.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={cat} onValueChange={(v) => setCat(v as MaintenanceCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MAINTENANCE_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as MaintenancePriority)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MAINTENANCE_PRIORITIES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="rc-title">Issue title</Label><Input id="rc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Bathroom tap leaking" /></div>
          <div className="space-y-1.5"><Label htmlFor="rc-desc">Details</Label><Textarea id="rc-desc" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Paperclip className="size-3.5" />{photo ? photo.name : "Attach photo"}</Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={title.trim().length < 3 || desc.trim().length < 3 || mut.isPending} onClick={() => mut.mutate(undefined)}>Submit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
