import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { BedDouble, Building2, Plus, Search, Settings2, Snowflake, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/PageHeader";
import { BranchPicker } from "@/components/common/BranchPicker";
import { EmptyState, QueryError } from "@/components/common/States";
import {
  AllocateDialog, BedStatusDialog, EndAllocationDialog, ReserveDialog, RoomChangeRequestDialog, TransferDialog,
  type AllocateTarget, type AllocationRef,
} from "@/components/allocation/AllocationDialogs";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { fmtMoney } from "@/lib/format";
import { BED_STATUS, SHARING, sharingLabel, type BedStatus } from "@/lib/hostel-types";
import { cn } from "@/lib/utils";
import { useBranchCan, useFloors, useOrgWide } from "@/hooks/use-hostel-data";
import { useRefreshAllocations } from "@/hooks/use-allocation-data";
import { useWorkingBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";
import { firstName, useRoomBoard, type BoardBed, type BoardRoom } from "./room-board";
import { RoomFormDialog } from "./RoomFormDialog";
import { RoomSheet, type BedActions } from "./RoomSheet";
import { RoomTypesDialog } from "./RoomTypesDialog";

type Availability = "all" | "free" | "full" | "attention";

export default function RoomsBeds() {
  const org = useOrg();
  const { working, loading } = useWorkingBranch();
  const branchCan = useBranchCan(working?.id);
  const canManageRooms = branchCan("rooms.manage");
  const canAllocate = branchCan("allocations.manage");
  const { canManageRoomTypes } = useOrgWide();
  const board = useRoomBoard(org.id, working?.id);
  const floors = useFloors(org.id, working?.id);
  const refresh = useRefreshAllocations(org.id);

  const [search, setSearch] = useState("");
  const [floorId, setFloorId] = useState("all");
  const [sharing, setSharing] = useState("all");
  const [ac, setAc] = useState("all");
  const [availability, setAvailability] = useState<Availability>("all");

  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  const [roomForm, setRoomForm] = useState<{ open: boolean; roomId?: string; floorId?: string }>({ open: false });
  const [typesOpen, setTypesOpen] = useState(false);
  const [allocate, setAllocate] = useState<AllocateTarget | null>(null);
  const [reserve, setReserve] = useState<{ id: string; label: string; room_number: string } | null>(null);
  const [bedStatus, setBedStatus] = useState<{ bed: { id: string; label: string; room_number: string }; status: "blocked" | "maintenance" } | null>(null);
  const [endAlloc, setEndAlloc] = useState<AllocationRef | null>(null);
  const [transfer, setTransfer] = useState<AllocationRef | null>(null);
  const [changeReq, setChangeReq] = useState<AllocationRef | null>(null);

  const rooms = useMemo(() => board.data ?? [], [board.data]);
  const openRoom = rooms.find((r) => r.id === openRoomId) ?? null;
  const editRoom = rooms.find((r) => r.id === roomForm.roomId) ?? null;

  const counts = useMemo(() => {
    const c: Record<BedStatus, number> = { available: 0, reserved: 0, occupied: 0, blocked: 0, maintenance: 0 };
    rooms.forEach((r) => r.beds.forEach((b) => { c[b.status] += 1; }));
    return c;
  }, [rooms]);
  const totalBeds = Object.values(counts).reduce((a, b) => a + b, 0);

  const q = search.trim().toLowerCase();
  const filtered = rooms.filter((r) => {
    if (floorId !== "all" && r.floor_id !== floorId) return false;
    if (sharing !== "all" && r.sharing !== sharing) return false;
    if (ac !== "all" && r.is_ac !== (ac === "ac")) return false;
    const free = r.beds.filter((b) => b.status === "available").length;
    if (availability === "free" && (free === 0 || r.status !== "active")) return false;
    if (availability === "full" && r.beds.some((b) => b.status === "available" || b.status === "reserved")) return false;
    if (availability === "attention" && r.status === "active" && !r.beds.some((b) => b.status === "blocked" || b.status === "maintenance")) return false;
    if (q && !r.room_number.toLowerCase().includes(q) && !r.beds.some((b) =>
      b.allocation?.resident?.full_name.toLowerCase().includes(q) || b.reservation?.guest_name?.toLowerCase().includes(q))) return false;
    return true;
  });

  const ref = (room: BoardRoom, bed: BoardBed): AllocationRef => ({
    id: bed.allocation!.id, start_date: bed.allocation!.start_date, resident_name: bed.allocation!.resident?.full_name ?? "Resident",
    bed_label: bed.label, room_number: room.room_number,
  });
  const bedTarget = (room: BoardRoom, bed: BoardBed) => ({
    id: bed.id, label: bed.label, hostel_id: room.hostel_id, room_number: room.room_number,
    monthly_rent: room.monthly_rent, security_deposit: room.security_deposit,
  });

  const actions: BedActions = {
    allocate: (room, bed) => setAllocate({ bed: bedTarget(room, bed) }),
    reserve: (room, bed) => setReserve({ id: bed.id, label: bed.label, room_number: room.room_number }),
    checkIn: (room, bed) => setAllocate({ bed: bedTarget(room, bed), reservation: bed.reservation && {
      id: bed.reservation.id, resident_id: bed.reservation.resident_id, guest_name: bed.reservation.guest_name, guest_phone: bed.reservation.guest_phone,
    } }),
    cancelReservation: async (bed) => {
      const { error } = await supabase.rpc("cancel_reservation", { p_reservation_id: bed.reservation!.id });
      if (error) return toast.error(errorMessage(error));
      toast.success(`Reservation cancelled; bed ${bed.label} is free`);
      refresh();
    },
    setStatus: async (room, bed, status) => {
      if (status !== "available") return setBedStatus({ bed: { id: bed.id, label: bed.label, room_number: room.room_number }, status });
      const { error } = await supabase.rpc("set_bed_status", { p_bed_id: bed.id, p_status: "available" });
      if (error) return toast.error(errorMessage(error));
      toast.success(`Bed ${bed.label} is available again`);
      refresh();
    },
    transfer: (room, bed) => setTransfer(ref(room, bed)),
    end: (room, bed) => setEndAlloc(ref(room, bed)),
    requestChange: (room, bed) => setChangeReq(ref(room, bed)),
  };

  const floorList = floors.data ?? [];
  const sections = floorList
    .map((f) => ({ floor: f, rooms: filtered.filter((r) => r.floor_id === f.id) }))
    .filter((s) => s.rooms.length > 0 || (floorId === s.floor.id));

  return (
    <>
      <PageHeader title="Rooms & beds" description={working ? `${working.name} · ${rooms.length} rooms · ${totalBeds} beds` : "Rooms and beds of each branch"}
        actions={<>
          <BranchPicker />
          {canManageRoomTypes && <Button variant="outline" onClick={() => setTypesOpen(true)}><Settings2 className="size-4" />Room types</Button>}
          {canManageRooms && <Button onClick={() => setRoomForm({ open: true })} disabled={floorList.length === 0}><Plus className="size-4" />Add rooms</Button>}
        </>} />

      {loading ? <Skeleton className="h-96 rounded-xl" /> : !working ? (
        <EmptyState icon={Building2} title="No branches yet" description="Create a hostel branch first."
          action={<Button variant="outline" asChild><Link to="/hostels">Go to branches</Link></Button>} />
      ) : (
        <>
          {/* Legend doubles as a status filter summary */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {(Object.keys(BED_STATUS) as BedStatus[]).map((s) => (
              <span key={s} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", BED_STATUS[s].chip)}>
                <span className={cn("size-2 rounded-full", BED_STATUS[s].dot)} />
                {BED_STATUS[s].label} <span className="tabular-nums">{counts[s]}</span>
              </span>
            ))}
          </div>

          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 shadow-xs">
            <div className="relative w-full max-w-60">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
              <Input placeholder="Room or resident" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <FilterSelect value={floorId} onChange={setFloorId} options={[["all", "All floors"], ...floorList.map((f) => [f.id, f.name] as [string, string])]} />
            <FilterSelect value={sharing} onChange={setSharing} options={[["all", "Any sharing"], ...SHARING.map((s) => [s.value, s.label] as [string, string])]} />
            <FilterSelect value={ac} onChange={setAc} options={[["all", "AC & non-AC"], ["ac", "AC"], ["non_ac", "Non-AC"]]} />
            <FilterSelect value={availability} onChange={(v) => setAvailability(v as Availability)}
              options={[["all", "Any availability"], ["free", "Has free beds"], ["full", "Full"], ["attention", "Needs attention"]]} />
          </div>

          {board.error && <QueryError error={board.error} />}
          {board.isLoading || floors.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
          ) : floorList.length === 0 ? (
            <EmptyState icon={BedDouble} title="Add a floor first" description="Rooms belong to a floor."
              action={<Button variant="outline" asChild><Link to="/floors">Go to floors</Link></Button>} />
          ) : rooms.length === 0 ? (
            <EmptyState icon={BedDouble} title="No rooms yet" description="Add rooms to this branch; beds are created automatically."
              action={canManageRooms && <Button onClick={() => setRoomForm({ open: true })}><Plus className="size-4" />Add rooms</Button>} />
          ) : sections.length === 0 ? (
            <EmptyState icon={Search} title="No rooms match these filters" />
          ) : (
            <div className="space-y-7">
              {sections.map(({ floor, rooms: list }) => {
                const free = list.reduce((n, r) => n + r.beds.filter((b) => b.status === "available").length, 0);
                return (
                  <section key={floor.id}>
                    <div className="mb-3 flex items-baseline justify-between gap-3">
                      <h2 className="font-semibold">{floor.name} <span className="ml-1 text-sm font-normal text-muted-foreground">{list.length} room{list.length === 1 ? "" : "s"} · {free} free bed{free === 1 ? "" : "s"}</span></h2>
                      {canManageRooms && <Button variant="ghost" size="sm" onClick={() => setRoomForm({ open: true, floorId: floor.id })}><Plus className="size-4" />Room</Button>}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                      {list.map((r) => <RoomCard key={r.id} room={r} onOpen={() => setOpenRoomId(r.id)} />)}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      <RoomSheet room={openRoom} floor={floorList.find((f) => f.id === openRoom?.floor_id)} open={!!openRoom} onOpenChange={(o) => !o && setOpenRoomId(null)}
        canManageRooms={canManageRooms} canAllocate={canAllocate} actions={actions}
        onEdit={() => setRoomForm({ open: true, roomId: openRoom?.id })} />
      {working && (
        <RoomFormDialog open={roomForm.open} onOpenChange={(o) => setRoomForm(o ? roomForm : { open: false })}
          hostel={working} room={editRoom} defaultFloorId={roomForm.floorId ?? (floorId !== "all" ? floorId : undefined)} />
      )}
      <RoomTypesDialog open={typesOpen} onOpenChange={setTypesOpen} orgId={org.id} />
      <AllocateDialog open={!!allocate} onOpenChange={(o) => !o && setAllocate(null)} orgId={org.id} hostelId={working?.id ?? null} target={allocate ?? undefined} />
      <ReserveDialog open={!!reserve} onOpenChange={(o) => !o && setReserve(null)} orgId={org.id} hostelId={working?.id ?? null} bed={reserve ?? undefined} />
      <BedStatusDialog open={!!bedStatus} onOpenChange={(o) => !o && setBedStatus(null)} orgId={org.id} bed={bedStatus?.bed ?? null} status={bedStatus?.status ?? "blocked"} />
      <EndAllocationDialog open={!!endAlloc} onOpenChange={(o) => !o && setEndAlloc(null)} orgId={org.id} allocation={endAlloc} />
      <TransferDialog open={!!transfer} onOpenChange={(o) => !o && setTransfer(null)} orgId={org.id} allocation={transfer} />
      <RoomChangeRequestDialog open={!!changeReq} onOpenChange={(o) => !o && setChangeReq(null)} orgId={org.id} allocation={changeReq} />
    </>
  );
}

function FilterSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-auto min-w-36"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}

function RoomCard({ room, onOpen }: { room: BoardRoom; onOpen: () => void }) {
  const free = room.beds.filter((b) => b.status === "available").length;
  const inactive = room.status !== "active";
  return (
    <button type="button" onClick={onOpen}
      className={cn("group flex flex-col rounded-xl border bg-white p-4 text-left shadow-xs transition hover:border-primary/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        inactive && "bg-slate-50")}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-lg leading-none font-semibold">{room.room_number}</p>
          <p className="mt-1 text-xs text-muted-foreground">{sharingLabel(room.sharing)}</p>
        </div>
        <div className="flex items-center gap-1.5 text-muted-foreground">
          {room.is_ac && <Tooltip><TooltipTrigger asChild><Snowflake className="size-4 text-sky-500" /></TooltipTrigger><TooltipContent>Air-conditioned</TooltipContent></Tooltip>}
          {inactive && (
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase",
              room.status === "maintenance" ? "bg-red-50 text-red-700" : "bg-slate-200 text-slate-600")}>
              {room.status === "maintenance" && <Wrench className="size-3" />}{room.status}
            </span>
          )}
        </div>
      </div>

      <div className={cn("mt-3 grid gap-1.5", room.beds.length <= 4 ? "grid-cols-4" : "grid-cols-6")}>
        {room.beds.map((b) => {
          const name = b.allocation?.resident?.full_name ?? b.reservation?.resident?.full_name ?? b.reservation?.guest_name;
          return (
            <Tooltip key={b.id}>
              <TooltipTrigger asChild>
                <span className={cn("flex h-9 flex-col items-center justify-center rounded-md border text-[11px] leading-tight font-semibold", BED_STATUS[b.status].chip)}>
                  {b.label}
                  {name && room.beds.length <= 4 && <span className="max-w-full truncate px-0.5 text-[9px] font-normal">{firstName(name)}</span>}
                </span>
              </TooltipTrigger>
              <TooltipContent>Bed {b.label} · {BED_STATUS[b.status].label}{name ? ` · ${name}` : ""}{b.status_reason ? ` · ${b.status_reason}` : ""}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between border-t pt-2.5 text-xs">
        <span className="text-muted-foreground">{fmtMoney(room.monthly_rent)}/bed</span>
        <span className={cn("font-medium", free > 0 && !inactive ? "text-green-700" : "text-muted-foreground")}>
          {free > 0 ? `${free} free` : room.beds.every((b) => b.status === "occupied") ? "Full" : "No free beds"}
        </span>
      </div>
    </button>
  );
}
