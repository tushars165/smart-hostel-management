import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SelectField, SwitchField, TextField, TextareaField, optionalNumberString, toNumberOrNull } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { SHARING, WASHROOMS, type Hostel, type Room } from "@/lib/hostel-types";
import { useFloors, useRoomTypes } from "@/hooks/use-hostel-data";

const money = z.string().refine((s) => s.trim() !== "" && Number(s) >= 0 && Number.isFinite(Number(s)), "Enter an amount");
const schema = z.object({
  floor_id: z.string().min(1, "Choose a floor"),
  room_number: z.string().trim().min(1, "Required").max(20),
  count: z.string().refine(optionalNumberString({ min: 1, max: 50, integer: true }), "1 to 50"),
  room_type_id: z.string().optional(),
  sharing: z.enum(["single", "double", "triple", "four", "dormitory", "private"]),
  capacity: z.string().refine(optionalNumberString({ min: 1, max: 50, integer: true }), "1 to 50 beds"),
  area_sqft: z.string().optional().refine(optionalNumberString({ min: 1 }), "A positive number"),
  washroom_type: z.enum(["attached", "common", "shared"]),
  is_ac: z.boolean(),
  monthly_rent: money,
  security_deposit: money,
  status: z.enum(["active", "maintenance", "inactive"]),
  notes: z.string().max(1000).optional(),
}).superRefine((v, ctx) => {
  const fixed = SHARING.find((s) => s.value === v.sharing)?.capacity;
  if (fixed && Number(v.capacity) !== fixed) ctx.addIssue({ code: "custom", path: ["capacity"], message: `${fixed} bed${fixed > 1 ? "s" : ""} for this sharing type` });
  if (v.sharing === "dormitory" && Number(v.capacity) < 2) ctx.addIssue({ code: "custom", path: ["capacity"], message: "A dormitory has at least 2 beds" });
  if (Number(v.count) > 1 && !/^\d+$/.test(v.room_number)) ctx.addIssue({ code: "custom", path: ["room_number"], message: "Use a number to create several rooms in sequence" });
});
type Values = z.infer<typeof schema>;

export function RoomFormDialog({ open, onOpenChange, hostel, room, defaultFloorId }: {
  open: boolean; onOpenChange: (o: boolean) => void; hostel: Hostel; room?: Room | null; defaultFloorId?: string;
}) {
  const qc = useQueryClient();
  const floors = useFloors(hostel.organization_id, hostel.id);
  const types = useRoomTypes(hostel.organization_id);
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  const sharing = useWatch({ control: form.control, name: "sharing" });
  const count = useWatch({ control: form.control, name: "count" });
  const roomTypeId = useWatch({ control: form.control, name: "room_type_id" });
  const fixed = SHARING.find((s) => s.value === sharing)?.capacity ?? null;

  useEffect(() => {
    if (!open) return;
    form.reset({
      floor_id: room?.floor_id ?? defaultFloorId ?? floors.data?.[0]?.id ?? "",
      room_number: room?.room_number ?? "", count: "1", room_type_id: room?.room_type_id ?? "",
      sharing: room?.sharing ?? "double", capacity: String(room?.capacity ?? 2),
      area_sqft: room?.area_sqft?.toString() ?? "", washroom_type: room?.washroom_type ?? "common", is_ac: room?.is_ac ?? false,
      monthly_rent: room?.monthly_rent?.toString() ?? "", security_deposit: room?.security_deposit?.toString() ?? "0",
      status: room?.status ?? "active", notes: room?.notes ?? "",
    });
  }, [open, room, defaultFloorId, floors.data, form]);

  useEffect(() => { if (fixed) form.setValue("capacity", String(fixed)); }, [fixed, form]);

  function applyType(id: string) {
    form.setValue("room_type_id", id);
    const t = types.data?.find((x) => x.id === id);
    if (!t) return;
    form.setValue("sharing", t.sharing);
    form.setValue("capacity", String(t.capacity));
    form.setValue("is_ac", t.is_ac);
    form.setValue("washroom_type", t.washroom_type);
    if (t.default_rent != null) form.setValue("monthly_rent", String(t.default_rent));
    if (t.default_deposit != null) form.setValue("security_deposit", String(t.default_deposit));
  }

  async function onSubmit(v: Values) {
    const base = {
      floor_id: v.floor_id, room_type_id: v.room_type_id || null, sharing: v.sharing, capacity: Number(v.capacity),
      area_sqft: toNumberOrNull(v.area_sqft), washroom_type: v.washroom_type, is_ac: v.is_ac,
      monthly_rent: Number(v.monthly_rent), security_deposit: Number(v.security_deposit), status: v.status, notes: v.notes || null,
    };
    if (room) {
      const { error } = await supabase.from("rooms").update({ ...base, room_number: v.room_number }).eq("id", room.id);
      if (error) return toast.error(errorMessage(error));
      toast.success(`Room ${v.room_number} updated`);
    } else {
      const n = Number(v.count || 1);
      const first = n > 1 ? Number(v.room_number) : 0;
      const width = v.room_number.length;
      const rows = Array.from({ length: n }, (_, i) => ({
        ...base, organization_id: hostel.organization_id, hostel_id: hostel.id,
        room_number: n > 1 ? String(first + i).padStart(width, "0") : v.room_number,
      }));
      const { error } = await supabase.from("rooms").insert(rows);
      if (error) return toast.error(errorMessage(error));
      toast.success(n > 1 ? `${n} rooms created` : `Room ${v.room_number} created`);
    }
    await qc.invalidateQueries({ queryKey: ["org", hostel.organization_id] });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{room ? `Edit room ${room.room_number}` : "Add rooms"}</DialogTitle>
          <DialogDescription>
            {room ? "Changing the capacity adds beds, or removes free beds that have never been used."
              : `${hostel.name}. Beds are created automatically from the capacity.`}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form id="room-form" onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-6">
            <SelectField control={form.control} name="floor_id" label="Floor" className="sm:col-span-2"
              options={(floors.data ?? []).map((f) => ({ value: f.id, label: f.name }))} placeholder="Choose floor" />
            <TextField control={form.control} name="room_number" label={Number(count) > 1 ? "First room number" : "Room number"} className="sm:col-span-2" placeholder="101" />
            {!room ? (
              <TextField control={form.control} name="count" label="How many rooms" className="sm:col-span-2" inputMode="numeric"
                description={Number(count) > 1 ? "Numbered in sequence" : undefined} />
            ) : (
              <SelectField control={form.control} name="status" label="Status" className="sm:col-span-2" options={[
                { value: "active", label: "Active" }, { value: "maintenance", label: "Under maintenance" }, { value: "inactive", label: "Inactive" },
              ]} />
            )}
            {(types.data ?? []).length > 0 && (
              <div className="space-y-2 sm:col-span-6">
                <Label>Room type (optional)</Label>
                <Select value={roomTypeId || undefined} onValueChange={applyType}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Fill in from a template" /></SelectTrigger>
                  <SelectContent>
                    {types.data!.filter((t) => t.is_active || t.id === roomTypeId).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <SelectField control={form.control} name="sharing" label="Sharing" className="sm:col-span-3"
              options={SHARING.map((s) => ({ value: s.value, label: s.label }))} />
            <TextField control={form.control} name="capacity" label="Beds" className="sm:col-span-3" inputMode="numeric" disabled={!!fixed} />
            <SelectField control={form.control} name="washroom_type" label="Washroom" className="sm:col-span-3" options={WASHROOMS} />
            <TextField control={form.control} name="area_sqft" label="Area (sq ft)" className="sm:col-span-3" inputMode="decimal" />
            <TextField control={form.control} name="monthly_rent" label="Monthly rent per bed" className="sm:col-span-3" inputMode="decimal" />
            <TextField control={form.control} name="security_deposit" label="Security deposit" className="sm:col-span-3" inputMode="decimal" />
            <SwitchField control={form.control} name="is_ac" label="Air-conditioned" className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-6" />
            <TextareaField control={form.control} name="notes" label="Notes" className="sm:col-span-6" rows={2} />
          </form>
        </Form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="room-form" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving…" : room ? "Save changes" : Number(count) > 1 ? `Create ${count} rooms` : "Create room"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
