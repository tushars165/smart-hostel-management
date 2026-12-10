import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Building2, Layers, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Form } from "@/components/ui/form";
import { PageHeader } from "@/components/common/PageHeader";
import { BranchPicker } from "@/components/common/BranchPicker";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { TextField, TextareaField } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import type { Floor } from "@/lib/hostel-types";
import { useBranchCan, useFloors } from "@/hooks/use-hostel-data";
import { useWorkingBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";

const schema = z.object({
  floor_number: z.string().regex(/^-?\d{1,3}$/, "A whole number (0 = ground floor)"),
  name: z.string().trim().min(1, "Required").max(60),
  notes: z.string().trim().max(500).optional(),
});
type Values = z.infer<typeof schema>;

export default function Floors() {
  const org = useOrg();
  const qc = useQueryClient();
  const { working, loading } = useWorkingBranch();
  const floors = useFloors(org.id, working?.id);
  const canManage = useBranchCan(working?.id)("rooms.manage");
  const [editing, setEditing] = useState<Floor | null | undefined>(undefined);

  const stats = useQuery({
    queryKey: ["org", org.id, "floor-stats", working?.id],
    enabled: !!working,
    queryFn: async () => unwrap(await supabase.from("rooms").select("floor_id, beds(status)").eq("hostel_id", working!.id)),
  });
  const byFloor = new Map<string, { rooms: number; beds: number; occupied: number; available: number }>();
  for (const r of stats.data ?? []) {
    const s = byFloor.get(r.floor_id) ?? { rooms: 0, beds: 0, occupied: 0, available: 0 };
    s.rooms += 1;
    s.beds += r.beds.length;
    s.occupied += r.beds.filter((b) => b.status === "occupied").length;
    s.available += r.beds.filter((b) => b.status === "available").length;
    byFloor.set(r.floor_id, s);
  }

  const form = useForm<Values>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (editing === undefined) return;
    const next = Math.max(-1, ...(floors.data ?? []).map((f) => f.floor_number)) + 1;
    form.reset({
      floor_number: String(editing?.floor_number ?? next),
      name: editing?.name ?? (next === 0 ? "Ground floor" : `Floor ${next}`),
      notes: editing?.notes ?? "",
    });
  }, [editing, floors.data, form]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["org", org.id] });
  async function save(v: Values) {
    const row = { floor_number: Number(v.floor_number), name: v.name, notes: v.notes || null };
    const { error } = editing
      ? await supabase.from("floors").update(row).eq("id", editing.id)
      : await supabase.from("floors").insert({ ...row, organization_id: org.id, hostel_id: working!.id });
    if (error) return toast.error(errorMessage(error));
    toast.success("Floor saved");
    setEditing(undefined);
    invalidate();
  }
  async function remove(f: Floor) {
    const { error } = await supabase.from("floors").delete().eq("id", f.id);
    if (error) return toast.error(error.code === "23503" ? `${f.name} still has rooms. Move or delete them first.` : errorMessage(error));
    toast.success(`${f.name} removed`);
    invalidate();
  }

  return (
    <>
      <PageHeader title="Floors" description={working ? `Floors of ${working.name}` : "Floors of each branch"}
        actions={<>
          <BranchPicker />
          {canManage && <Button onClick={() => setEditing(null)}><Plus className="size-4" />Add floor</Button>}
        </>} />

      {loading ? <LoadingRows /> : !working ? (
        <EmptyState icon={Building2} title="No branches yet" description="Create a hostel branch first."
          action={<Button variant="outline" asChild><Link to="/hostels">Go to branches</Link></Button>} />
      ) : (
        <Card className="py-0">
          <CardContent className="p-0">
            {floors.error ? <div className="p-4"><QueryError error={floors.error} /></div> : floors.isLoading ? <div className="p-4"><LoadingRows /></div> :
              (floors.data ?? []).length === 0 ? (
              <div className="p-4"><EmptyState icon={Layers} title="No floors yet"
                action={canManage && <Button onClick={() => setEditing(null)}><Plus className="size-4" />Add floor</Button>} /></div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20 pl-4">Level</TableHead><TableHead>Name</TableHead>
                    <TableHead className="text-right">Rooms</TableHead><TableHead className="text-right">Beds</TableHead>
                    <TableHead className="w-56">Occupancy</TableHead><TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {floors.data!.map((f) => {
                    const s = byFloor.get(f.id);
                    const pct = s?.beds ? Math.round((s.occupied / s.beds) * 100) : 0;
                    return (
                      <TableRow key={f.id}>
                        <TableCell className="pl-4 font-mono tabular-nums">{f.floor_number === 0 ? "G" : f.floor_number}</TableCell>
                        <TableCell>
                          <div className="font-medium">{f.name}</div>
                          {f.notes && <div className="text-xs text-muted-foreground">{f.notes}</div>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{s?.rooms ?? 0}</TableCell>
                        <TableCell className="text-right tabular-nums">{s?.beds ?? 0}</TableCell>
                        <TableCell>
                          {s?.beds ? (
                            <div className="flex items-center gap-3">
                              <Progress value={pct} className="h-1.5" />
                              <span className="w-24 shrink-0 text-xs text-muted-foreground tabular-nums">{s.occupied}/{s.beds} · {s.available} free</span>
                            </div>
                          ) : <span className="text-xs text-muted-foreground">No beds</span>}
                        </TableCell>
                        <TableCell>
                          {canManage && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Floor actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => setEditing(f)}>Edit</DropdownMenuItem>
                                <ConfirmDialog title={`Delete ${f.name}?`} destructive confirmLabel="Delete"
                                  description="Only a floor without rooms can be deleted." onConfirm={() => remove(f)}
                                  trigger={<DropdownMenuItem className="text-destructive" onSelect={(e) => e.preventDefault()}>Delete</DropdownMenuItem>} />
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.name}` : "Add floor"}</DialogTitle>
            <DialogDescription>{working?.name}</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form id="floor-form" onSubmit={form.handleSubmit(save)} className="grid gap-4 sm:grid-cols-3">
              <TextField control={form.control} name="floor_number" label="Level" inputMode="numeric" description="0 = ground, -1 = basement" />
              <TextField control={form.control} name="name" label="Name" className="sm:col-span-2" />
              <TextareaField control={form.control} name="notes" label="Notes" className="sm:col-span-3" rows={2} />
            </form>
          </Form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(undefined)}>Cancel</Button>
            <Button type="submit" form="floor-form" disabled={form.formState.isSubmitting}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
