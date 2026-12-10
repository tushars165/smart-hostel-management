import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { SelectField, SwitchField, TextField, optionalNumberString, toNumberOrNull } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { fmtMoney } from "@/lib/format";
import { SHARING, WASHROOMS, sharingLabel, type RoomType } from "@/lib/hostel-types";
import { useRoomTypes } from "@/hooks/use-hostel-data";

const schema = z.object({
  name: z.string().trim().min(1, "Required").max(60),
  sharing: z.enum(["single", "double", "triple", "four", "dormitory", "private"]),
  capacity: z.string().refine(optionalNumberString({ min: 1, max: 50, integer: true }), "1 to 50"),
  washroom_type: z.enum(["attached", "common", "shared"]),
  is_ac: z.boolean(),
  default_rent: z.string().optional().refine(optionalNumberString({ min: 0 }), "Not negative"),
  default_deposit: z.string().optional().refine(optionalNumberString({ min: 0 }), "Not negative"),
  is_active: z.boolean(),
});
type Values = z.infer<typeof schema>;

export function RoomTypesDialog({ open, onOpenChange, orgId }: { open: boolean; onOpenChange: (o: boolean) => void; orgId: string }) {
  const qc = useQueryClient();
  const types = useRoomTypes(orgId);
  const [editing, setEditing] = useState<RoomType | null | undefined>(undefined);
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  const sharing = useWatch({ control: form.control, name: "sharing" });
  const fixed = SHARING.find((s) => s.value === sharing)?.capacity ?? null;
  useEffect(() => { if (fixed) form.setValue("capacity", String(fixed)); }, [fixed, form]);
  useEffect(() => {
    if (editing === undefined) return;
    form.reset({
      name: editing?.name ?? "", sharing: editing?.sharing ?? "double", capacity: String(editing?.capacity ?? 2),
      washroom_type: editing?.washroom_type ?? "common", is_ac: editing?.is_ac ?? false,
      default_rent: editing?.default_rent?.toString() ?? "", default_deposit: editing?.default_deposit?.toString() ?? "",
      is_active: editing?.is_active ?? true,
    });
  }, [editing, form]);

  async function save(v: Values) {
    const row = {
      name: v.name, sharing: v.sharing, capacity: Number(v.capacity), washroom_type: v.washroom_type, is_ac: v.is_ac,
      default_rent: toNumberOrNull(v.default_rent), default_deposit: toNumberOrNull(v.default_deposit), is_active: v.is_active,
    };
    const { error } = editing
      ? await supabase.from("room_types").update(row).eq("id", editing.id)
      : await supabase.from("room_types").insert({ ...row, organization_id: orgId });
    if (error) return toast.error(errorMessage(error));
    toast.success("Room type saved");
    setEditing(undefined);
    qc.invalidateQueries({ queryKey: ["org", orgId, "room-types"] });
  }
  async function remove(t: RoomType) {
    const { error } = await supabase.from("room_types").delete().eq("id", t.id);
    if (error) return toast.error(error.code === "23503" ? `${t.name} is used by rooms. Mark it inactive instead.` : errorMessage(error));
    qc.invalidateQueries({ queryKey: ["org", orgId, "room-types"] });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setEditing(undefined); onOpenChange(o); }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Room types</DialogTitle>
          <DialogDescription>Templates that pre-fill sharing, washroom, AC, rent and deposit when you add rooms. Prices are yours to set.</DialogDescription>
        </DialogHeader>

        {editing !== undefined ? (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(save)} className="grid gap-4 rounded-lg border p-4 sm:grid-cols-6">
              <TextField control={form.control} name="name" label="Name" className="sm:col-span-3" placeholder="Double sharing AC" />
              <SelectField control={form.control} name="sharing" label="Sharing" className="sm:col-span-2" options={SHARING.map((s) => ({ value: s.value, label: s.label }))} />
              <TextField control={form.control} name="capacity" label="Beds" className="sm:col-span-1" disabled={!!fixed} />
              <SelectField control={form.control} name="washroom_type" label="Washroom" className="sm:col-span-2" options={WASHROOMS} />
              <TextField control={form.control} name="default_rent" label="Default rent" className="sm:col-span-2" inputMode="decimal" />
              <TextField control={form.control} name="default_deposit" label="Default deposit" className="sm:col-span-2" inputMode="decimal" />
              <SwitchField control={form.control} name="is_ac" label="Air-conditioned" className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-3" />
              <SwitchField control={form.control} name="is_active" label="Available for new rooms" className="flex items-center justify-between gap-4 rounded-lg border p-3 sm:col-span-3" />
              <div className="flex justify-end gap-2 sm:col-span-6">
                <Button type="button" variant="outline" onClick={() => setEditing(undefined)}>Cancel</Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>Save</Button>
              </div>
            </form>
          </Form>
        ) : (
          <div className="flex justify-end"><Button size="sm" onClick={() => setEditing(null)}><Plus className="size-4" />Add room type</Button></div>
        )}

        {(types.data ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No room types yet.</p>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Sharing</TableHead><TableHead>Rent</TableHead><TableHead>Deposit</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {types.data!.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.name} {!t.is_active && <Badge variant="outline" className="ml-1">Inactive</Badge>}
                    <div className="text-xs font-normal text-muted-foreground">{t.is_ac ? "AC" : "Non-AC"} · {t.washroom_type} washroom</div></TableCell>
                  <TableCell className="text-sm">{sharingLabel(t.sharing)} ({t.capacity})</TableCell>
                  <TableCell className="text-sm">{t.default_rent != null ? fmtMoney(t.default_rent) : "—"}</TableCell>
                  <TableCell className="text-sm">{t.default_deposit != null ? fmtMoney(t.default_deposit) : "—"}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setEditing(t)}><Pencil className="size-4" /></Button>
                    <ConfirmDialog title={`Delete ${t.name}?`} destructive confirmLabel="Delete" description="Rooms already created keep their settings."
                      onConfirm={() => remove(t)} trigger={<Button variant="ghost" size="icon" aria-label="Delete"><Trash2 className="size-4" /></Button>} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
    </Dialog>
  );
}
