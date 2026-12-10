import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardCheck, History, MoreHorizontal, Pencil, Snowflake } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows } from "@/components/common/States";
import { PhotoGallery } from "@/components/common/PhotoGallery";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { BED_STATUS, sharingLabel, type Floor } from "@/lib/hostel-types";
import { useProfileNames } from "@/hooks/use-profiles";
import type { BoardBed, BoardRoom } from "./room-board";

export interface BedActions {
  allocate: (room: BoardRoom, bed: BoardBed) => void;
  reserve: (room: BoardRoom, bed: BoardBed) => void;
  checkIn: (room: BoardRoom, bed: BoardBed) => void;
  cancelReservation: (bed: BoardBed) => void;
  setStatus: (room: BoardRoom, bed: BoardBed, status: "blocked" | "maintenance" | "available") => void;
  transfer: (room: BoardRoom, bed: BoardBed) => void;
  end: (room: BoardRoom, bed: BoardBed) => void;
  requestChange: (room: BoardRoom, bed: BoardBed) => void;
}

export function RoomSheet({ room, floor, open, onOpenChange, canManageRooms, canAllocate, actions, onEdit }: {
  room: BoardRoom | null; floor?: Floor; open: boolean; onOpenChange: (o: boolean) => void;
  canManageRooms: boolean; canAllocate: boolean; actions: BedActions; onEdit: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        {room && (
          <>
            <SheetHeader className="pr-8">
              <div className="flex items-center gap-2">
                <SheetTitle className="text-xl">Room {room.room_number}</SheetTitle>
                {room.status !== "active" && <StatusBadge status={room.status} />}
              </div>
              <SheetDescription className="flex flex-wrap items-center gap-x-2">
                {floor?.name} · {sharingLabel(room.sharing)} · {room.is_ac ? "AC" : "Non-AC"} · {room.washroom_type} washroom
                {room.area_sqft && ` · ${room.area_sqft} sq ft`}
              </SheetDescription>
              <div className="flex items-center justify-between pt-2">
                <p className="text-sm"><span className="font-semibold">{fmtMoney(room.monthly_rent)}</span><span className="text-muted-foreground"> / bed / month · deposit {fmtMoney(room.security_deposit)}</span></p>
                {canManageRooms && <Button size="sm" variant="outline" onClick={onEdit}><Pencil className="size-4" />Edit room</Button>}
              </div>
            </SheetHeader>
            <Tabs defaultValue="beds" className="px-4 pb-6">
              <TabsList className="mb-3 flex-wrap">
                <TabsTrigger value="beds">Beds</TabsTrigger>
                <TabsTrigger value="amenities">Amenities</TabsTrigger>
                <TabsTrigger value="photos">Photos</TabsTrigger>
                <TabsTrigger value="inspections">Inspections</TabsTrigger>
                <TabsTrigger value="history">History</TabsTrigger>
              </TabsList>
              <TabsContent value="beds"><BedList room={room} canManageRooms={canManageRooms} canAllocate={canAllocate} actions={actions} /></TabsContent>
              <TabsContent value="amenities"><Amenities room={room} canManage={canManageRooms} /></TabsContent>
              <TabsContent value="photos">
                <PhotoGallery orgId={room.organization_id} hostelId={room.hostel_id} kind="rooms" entityId={room.id} canManage={canManageRooms} />
              </TabsContent>
              <TabsContent value="inspections"><Inspections room={room} canManage={canManageRooms} /></TabsContent>
              <TabsContent value="history"><RoomHistory room={room} /></TabsContent>
            </Tabs>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function BedList({ room, canManageRooms, canAllocate, actions }: {
  room: BoardRoom; canManageRooms: boolean; canAllocate: boolean; actions: BedActions;
}) {
  return (
    <ul className="divide-y rounded-lg border">
      {room.beds.map((b) => {
        const s = BED_STATUS[b.status];
        const holder = b.reservation?.resident?.full_name ?? b.reservation?.guest_name;
        const items: { label: string; onClick: () => void; danger?: boolean }[] = [];
        if (b.status === "available") {
          if (canAllocate && room.status === "active") items.push({ label: "Allocate", onClick: () => actions.allocate(room, b) }, { label: "Reserve", onClick: () => actions.reserve(room, b) });
          if (canManageRooms) items.push({ label: "Block", onClick: () => actions.setStatus(room, b, "blocked") }, { label: "Mark under maintenance", onClick: () => actions.setStatus(room, b, "maintenance") });
        } else if (b.status === "reserved" && canAllocate) {
          items.push({ label: "Check in", onClick: () => actions.checkIn(room, b) }, { label: "Cancel reservation", onClick: () => actions.cancelReservation(b), danger: true });
        } else if (b.status === "occupied" && canAllocate && b.allocation) {
          items.push({ label: "Transfer", onClick: () => actions.transfer(room, b) }, { label: "Record room change request", onClick: () => actions.requestChange(room, b) },
            { label: "End allocation", onClick: () => actions.end(room, b), danger: true });
        } else if ((b.status === "blocked" || b.status === "maintenance") && canManageRooms) {
          items.push({ label: "Release bed", onClick: () => actions.setStatus(room, b, "available") });
        }
        return (
          <li key={b.id} className="flex items-center gap-3 p-3">
            <div className={`flex size-10 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold ${s.chip}`}>{b.label}</div>
            <div className="min-w-0 flex-1 text-sm">
              {b.status === "occupied" && b.allocation ? (
                <>
                  <p className="truncate font-medium">{b.allocation.resident?.full_name ?? "Resident"}</p>
                  <p className="text-xs text-muted-foreground">Since {fmtDate(b.allocation.start_date)} · {fmtMoney(b.allocation.monthly_rent)}/mo{b.allocation.resident?.phone && ` · ${b.allocation.resident.phone}`}</p>
                </>
              ) : b.status === "reserved" && b.reservation ? (
                <>
                  <p className="truncate font-medium">Held for {holder}</p>
                  <p className="text-xs text-muted-foreground">Until {fmtDateTime(b.reservation.reserved_until)}</p>
                </>
              ) : (
                <>
                  <p className="font-medium">{s.label}</p>
                  {b.status_reason && <p className="text-xs text-muted-foreground">{b.status_reason}</p>}
                </>
              )}
            </div>
            <StatusBadge status={b.status} />
            {items.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Bed ${b.label} actions`}><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {items.map((i, n) => (
                    <span key={i.label}>
                      {i.danger && n > 0 && <DropdownMenuSeparator />}
                      <DropdownMenuItem className={i.danger ? "text-destructive" : undefined} onClick={i.onClick}>{i.label}</DropdownMenuItem>
                    </span>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Amenities({ room, canManage }: { room: BoardRoom; canManage: boolean }) {
  const qc = useQueryClient();
  const key = ["org", room.organization_id, "room-amenities", room.id];
  const catalogue = useQuery({ queryKey: ["amenities"], queryFn: async () => unwrap(await supabase.from("amenities").select("*").order("sort_order")) });
  const links = useQuery({ queryKey: key, queryFn: async () => unwrap(await supabase.from("room_amenities").select("amenity_id").eq("room_id", room.id)) });
  const has = new Set((links.data ?? []).map((l) => l.amenity_id));
  async function toggle(id: string, on: boolean) {
    const { error } = on
      ? await supabase.from("room_amenities").insert({ organization_id: room.organization_id, hostel_id: room.hostel_id, room_id: room.id, amenity_id: id })
      : await supabase.from("room_amenities").delete().eq("room_id", room.id).eq("amenity_id", id);
    if (error) return toast.error(errorMessage(error));
    qc.invalidateQueries({ queryKey: key });
  }
  if (catalogue.isLoading || links.isLoading) return <LoadingRows rows={3} />;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {catalogue.data!.map((a) => (
        <label key={a.id} className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
          <Checkbox checked={has.has(a.id)} disabled={!canManage} onCheckedChange={(v) => toggle(a.id, v === true)} />
          {a.name}
          {a.key === "ac" && <Snowflake className="ml-auto size-3.5 text-muted-foreground" />}
        </label>
      ))}
    </div>
  );
}

function Inspections({ room, canManage }: { room: BoardRoom; canManage: boolean }) {
  const qc = useQueryClient();
  const key = ["org", room.organization_id, "room-inspections", room.id];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await supabase.from("room_inspections").select("*").eq("room_id", room.id).order("inspected_at", { ascending: false })),
  });
  const names = useProfileNames((list.data ?? []).map((i) => i.inspected_by));
  const [form, setForm] = useState({ result: "pass", cleanliness: "4", issues: "", notes: "" });
  const [adding, setAdding] = useState(false);

  async function save() {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("room_inspections").insert({
      organization_id: room.organization_id, hostel_id: room.hostel_id, room_id: room.id, inspected_by: u.user?.id,
      result: form.result as "pass" | "minor_issues" | "fail", cleanliness: Number(form.cleanliness),
      issues: form.issues || null, notes: form.notes || null,
    });
    if (error) return toast.error(errorMessage(error));
    toast.success("Inspection recorded");
    setAdding(false);
    setForm({ result: "pass", cleanliness: "4", issues: "", notes: "" });
    qc.invalidateQueries({ queryKey: key });
  }

  return (
    <div className="space-y-3">
      {canManage && !adding && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><ClipboardCheck className="size-4" />Record inspection</Button>}
      {adding && (
        <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Result</Label>
            <Select value={form.result} onValueChange={(v) => setForm({ ...form, result: v })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="pass">Pass</SelectItem><SelectItem value="minor_issues">Minor issues</SelectItem><SelectItem value="fail">Fail</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Cleanliness (1–5)</Label>
            <Input type="number" min={1} max={5} value={form.cleanliness} onChange={(e) => setForm({ ...form, cleanliness: e.target.value })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Issues found</Label><Textarea rows={2} value={form.issues} onChange={(e) => setForm({ ...form, issues: e.target.value })} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label>Notes</Label><Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="outline" size="sm" onClick={() => setAdding(false)}>Cancel</Button>
            <Button size="sm" onClick={save}>Save inspection</Button>
          </div>
        </div>
      )}
      {list.isLoading ? <LoadingRows rows={2} /> : (list.data ?? []).length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="No inspections yet" />
      ) : (
        <ul className="space-y-2">
          {list.data!.map((i) => (
            <li key={i.id} className="rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{fmtDateTime(i.inspected_at)}</span>
                <div className="flex items-center gap-2">
                  {i.cleanliness && <Badge variant="outline">Cleanliness {i.cleanliness}/5</Badge>}
                  <StatusBadge status={i.result} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">By {i.inspected_by ? names.data?.get(i.inspected_by) ?? "staff" : "staff"}</p>
              {i.issues && <p className="mt-1.5"><span className="font-medium">Issues: </span>{i.issues}</p>}
              {i.notes && <p className="mt-1 text-muted-foreground">{i.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoomHistory({ room }: { room: BoardRoom }) {
  const bedIds = room.beds.map((b) => b.id);
  const label = new Map(room.beds.map((b) => [b.id, b.label]));
  const history = useQuery({
    queryKey: ["org", room.organization_id, "room-history", room.id],
    enabled: bedIds.length > 0,
    queryFn: async () => unwrap(await supabase.from("bed_allocations")
      .select("id, bed_id, status, start_date, end_date, end_reason, monthly_rent, resident:residents(full_name)")
      .in("bed_id", bedIds).order("start_date", { ascending: false }).limit(100)),
  });
  if (history.isLoading) return <LoadingRows rows={3} />;
  if ((history.data ?? []).length === 0) return <EmptyState icon={History} title="No allocations yet" />;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {history.data!.map((a) => (
        <li key={a.id} className="flex items-center justify-between gap-3 p-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{a.resident?.full_name ?? "Resident"} <span className="font-normal text-muted-foreground">· Bed {label.get(a.bed_id)}</span></p>
            <p className="text-xs text-muted-foreground">
              {fmtDate(a.start_date)} → {a.end_date ? fmtDate(a.end_date) : "present"} · {fmtMoney(a.monthly_rent)}/mo
              {a.end_reason && ` · ${a.end_reason}`}
            </p>
          </div>
          <StatusBadge status={a.status} />
        </li>
      ))}
    </ul>
  );
}
