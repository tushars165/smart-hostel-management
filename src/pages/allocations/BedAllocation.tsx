import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BedDouble, BookmarkCheck, ClipboardList, MoreHorizontal, Plus, Repeat, Search, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import {
  AllocateDialog, EndAllocationDialog, ReserveDialog, RoomChangeRequestDialog, TransferDialog,
  type AllocateTarget, type AllocationRef,
} from "@/components/allocation/AllocationDialogs";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { daysUntil, fmtDate, fmtDateTime, fmtMoney, fromNow } from "@/lib/format";
import { useOccupancy } from "@/hooks/use-hostel-data";
import { useRefreshAllocations } from "@/hooks/use-allocation-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";

export default function BedAllocation() {
  const org = useOrg();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const hostelName = new Map(hostels.map((h) => [h.id, h.name]));
  const occupancy = useOccupancy(org.id);
  const refresh = useRefreshAllocations(org.id);
  const [search, setSearch] = useState("");

  const [allocate, setAllocate] = useState<AllocateTarget | null>(null);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [endAlloc, setEndAlloc] = useState<AllocationRef | null>(null);
  const [transfer, setTransfer] = useState<{ ref: AllocationRef; requestId?: string } | null>(null);
  const [changeReq, setChangeReq] = useState<AllocationRef | null>(null);
  const [reject, setReject] = useState<{ id: string; name: string } | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  const scoped = <T extends { eq: (c: string, v: string) => T }>(q: T) => (scope ? q.eq("hostel_id", scope) : q);

  const current = useQuery({
    queryKey: ["org", org.id, "allocations", "active", scope],
    queryFn: async () => unwrap(await scoped(supabase.from("bed_allocations")
      .select("id, hostel_id, start_date, monthly_rent, security_deposit, notes, bed:beds(label, room:rooms(room_number)), resident:residents(full_name, phone)")
      .eq("organization_id", org.id).eq("status", "active")).order("start_date", { ascending: false })),
  });
  const holds = useQuery({
    queryKey: ["org", org.id, "reservations", "active", scope],
    queryFn: async () => unwrap(await scoped(supabase.from("bed_reservations")
      .select("id, hostel_id, bed_id, reserved_until, guest_name, guest_phone, resident_id, notes, created_at, bed:beds(label, room:rooms(room_number, monthly_rent, security_deposit)), resident:residents(full_name)")
      .eq("organization_id", org.id).eq("status", "active")).order("reserved_until")),
  });
  const requests = useQuery({
    queryKey: ["org", org.id, "room-changes", "pending", scope],
    queryFn: async () => unwrap(await scoped(supabase.from("room_change_requests")
      .select("id, hostel_id, reason, created_at, resident:residents(full_name), preferred_room:rooms(room_number), allocation:bed_allocations!room_change_requests_allocation_id_fkey(id, start_date, bed:beds(label, room:rooms(room_number)))")
      .eq("organization_id", org.id).eq("status", "pending")).order("created_at")),
  });
  const history = useQuery({
    queryKey: ["org", org.id, "allocations", "history", scope],
    queryFn: async () => unwrap(await scoped(supabase.from("bed_allocations")
      .select("id, hostel_id, start_date, end_date, end_reason, monthly_rent, bed:beds(label, room:rooms(room_number)), resident:residents(full_name)")
      .eq("organization_id", org.id).eq("status", "ended")).order("end_date", { ascending: false }).limit(200)),
  });

  const occ = (occupancy.data ?? []).filter((o) => !scope || o.hostel_id === scope);
  const sum = (k: "beds" | "occupied" | "available" | "reserved") => occ.reduce((n, o) => n + o[k], 0);
  const q = search.trim().toLowerCase();
  const match = (...xs: (string | null | undefined)[]) => !q || xs.some((x) => x?.toLowerCase().includes(q));
  const showBranch = !scope && hostels.length > 1;

  const toRef = (a: NonNullable<typeof current.data>[number]): AllocationRef => ({
    id: a.id, start_date: a.start_date, resident_name: a.resident?.full_name ?? "Resident",
    bed_label: a.bed?.label ?? "?", room_number: a.bed?.room?.room_number ?? "?",
  });

  async function cancelHold(id: string) {
    const { error } = await supabase.rpc("cancel_reservation", { p_reservation_id: id });
    if (error) return toast.error(errorMessage(error));
    toast.success("Reservation cancelled");
    refresh();
  }
  async function rejectRequest() {
    if (!reject) return;
    const { error } = await supabase.rpc("decide_room_change_request", { p_request_id: reject.id, p_approve: false, p_note: rejectNote });
    if (error) return toast.error(errorMessage(error));
    toast.success("Request rejected");
    setReject(null);
    refresh();
  }

  return (
    <>
      <PageHeader title="Bed allocation" description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · allocate, reserve, transfer and check out residents`}
        actions={<>
          <Button variant="outline" onClick={() => setReserveOpen(true)}><BookmarkCheck className="size-4" />Reserve bed</Button>
          <Button onClick={() => setAllocate({})}><Plus className="size-4" />Allocate bed</Button>
        </>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Occupied beds" icon={BedDouble} value={sum("occupied")} hint={sum("beds") ? `${Math.round((sum("occupied") / sum("beds")) * 100)}% of ${sum("beds")} beds` : undefined} />
        <StatCard label="Available beds" icon={BedDouble} tone="success" value={sum("available")} />
        <StatCard label="Reserved beds" icon={BookmarkCheck} tone="warning" value={sum("reserved")} />
        <StatCard label="Pending room changes" icon={Repeat} tone={(requests.data ?? []).length ? "warning" : "default"} value={(requests.data ?? []).length} />
      </div>

      <Tabs defaultValue="current">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="current">Current <Badge variant="secondary" className="ml-1.5">{current.data?.length ?? 0}</Badge></TabsTrigger>
            <TabsTrigger value="reservations">Reservations <Badge variant="secondary" className="ml-1.5">{holds.data?.length ?? 0}</Badge></TabsTrigger>
            <TabsTrigger value="requests">Room changes <Badge variant="secondary" className="ml-1.5">{requests.data?.length ?? 0}</Badge></TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>
          <div className="relative w-full max-w-xs">
            <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search resident or room" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        <TabsContent value="current">
          <Card className="py-0"><CardContent className="p-0">
            {current.error ? <div className="p-4"><QueryError error={current.error} /></div> : current.isLoading ? <div className="p-4"><LoadingRows /></div> :
              (current.data ?? []).length === 0 ? (
              <div className="p-4"><EmptyState icon={UserCheck} title="No one is allocated yet"
                action={<Button onClick={() => setAllocate({})}><Plus className="size-4" />Allocate bed</Button>} /></div>
            ) : (
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="pl-4">Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}<TableHead>Room / bed</TableHead>
                  <TableHead>Since</TableHead><TableHead className="text-right">Rent</TableHead><TableHead className="text-right">Deposit</TableHead><TableHead className="w-10" />
                </TableRow></TableHeader>
                <TableBody>
                  {current.data!.filter((a) => match(a.resident?.full_name, a.resident?.phone, a.bed?.room?.room_number)).map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="pl-4"><div className="font-medium">{a.resident?.full_name}</div><div className="text-xs text-muted-foreground">{a.resident?.phone}</div></TableCell>
                      {showBranch && <TableCell className="text-sm">{hostelName.get(a.hostel_id)}</TableCell>}
                      <TableCell className="text-sm">Room {a.bed?.room?.room_number} · Bed {a.bed?.label}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{fmtDate(a.start_date)}</TableCell>
                      <TableCell className="text-right text-sm tabular-nums">{fmtMoney(a.monthly_rent)}</TableCell>
                      <TableCell className="text-right text-sm tabular-nums">{fmtMoney(a.security_deposit)}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Allocation actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setTransfer({ ref: toRef(a) })}>Transfer to another bed</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setChangeReq(toRef(a))}>Record room change request</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive" onClick={() => setEndAlloc(toRef(a))}>End allocation</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="reservations">
          <Card className="py-0"><CardContent className="p-0">
            {holds.isLoading ? <div className="p-4"><LoadingRows /></div> : (holds.data ?? []).length === 0 ? (
              <div className="p-4"><EmptyState icon={BookmarkCheck} title="No active reservations" description="Reserved beds are released automatically when their hold time passes." /></div>
            ) : (
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="pl-4">Held for</TableHead>{showBranch && <TableHead>Branch</TableHead>}<TableHead>Room / bed</TableHead>
                  <TableHead>Held until</TableHead><TableHead>Notes</TableHead><TableHead className="w-48" />
                </TableRow></TableHeader>
                <TableBody>
                  {holds.data!.filter((r) => match(r.resident?.full_name, r.guest_name, r.guest_phone, r.bed?.room?.room_number)).map((r) => {
                    const days = daysUntil(r.reserved_until);
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="pl-4">
                          <div className="font-medium">{r.resident?.full_name ?? r.guest_name}</div>
                          <div className="text-xs text-muted-foreground">{r.resident ? "Existing resident" : r.guest_phone ?? "Incoming"}</div>
                        </TableCell>
                        {showBranch && <TableCell className="text-sm">{hostelName.get(r.hostel_id)}</TableCell>}
                        <TableCell className="text-sm">Room {r.bed?.room?.room_number} · Bed {r.bed?.label}</TableCell>
                        <TableCell className="text-sm">
                          {fmtDateTime(r.reserved_until)}
                          <div className={days <= 1 ? "text-xs text-warning" : "text-xs text-muted-foreground"}>{fromNow(r.reserved_until)}</div>
                        </TableCell>
                        <TableCell className="max-w-52 truncate text-sm text-muted-foreground">{r.notes}</TableCell>
                        <TableCell className="space-x-1 pr-4 text-right">
                          <Button size="sm" onClick={() => setAllocate({
                            bed: { id: r.bed_id, label: r.bed?.label ?? "", hostel_id: r.hostel_id, room_number: r.bed?.room?.room_number ?? "",
                                   monthly_rent: r.bed?.room?.monthly_rent ?? 0, security_deposit: r.bed?.room?.security_deposit ?? 0 },
                            reservation: { id: r.id, resident_id: r.resident_id, guest_name: r.guest_name, guest_phone: r.guest_phone },
                          })}>Check in</Button>
                          <ConfirmDialog title="Cancel reservation?" destructive confirmLabel="Cancel reservation" description="The bed becomes available again."
                            onConfirm={() => cancelHold(r.id)} trigger={<Button size="sm" variant="ghost">Cancel</Button>} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="requests">
          <Card className="py-0"><CardContent className="p-0">
            {requests.isLoading ? <div className="p-4"><LoadingRows /></div> : (requests.data ?? []).length === 0 ? (
              <div className="p-4"><EmptyState icon={Repeat} title="No pending room change requests" /></div>
            ) : (
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="pl-4">Resident</TableHead><TableHead>Current bed</TableHead><TableHead>Prefers</TableHead>
                  <TableHead>Reason</TableHead><TableHead>Raised</TableHead><TableHead className="w-48" />
                </TableRow></TableHeader>
                <TableBody>
                  {requests.data!.filter((r) => match(r.resident?.full_name)).map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="pl-4 font-medium">{r.resident?.full_name}</TableCell>
                      <TableCell className="text-sm">Room {r.allocation?.bed?.room?.room_number} · Bed {r.allocation?.bed?.label}</TableCell>
                      <TableCell className="text-sm">{r.preferred_room ? `Room ${r.preferred_room.room_number}` : "Any"}</TableCell>
                      <TableCell className="max-w-64 text-sm whitespace-normal">{r.reason}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{fromNow(r.created_at)}</TableCell>
                      <TableCell className="space-x-1 pr-4 text-right">
                        <Button size="sm" onClick={() => r.allocation && setTransfer({
                          requestId: r.id,
                          ref: { id: r.allocation.id, start_date: r.allocation.start_date, resident_name: r.resident?.full_name ?? "Resident",
                                 bed_label: r.allocation.bed?.label ?? "?", room_number: r.allocation.bed?.room?.room_number ?? "?" },
                        })}>Approve</Button>
                        <Button size="sm" variant="ghost" onClick={() => { setRejectNote(""); setReject({ id: r.id, name: r.resident?.full_name ?? "" }); }}>Reject</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="history">
          <Card className="py-0"><CardContent className="p-0">
            {history.isLoading ? <div className="p-4"><LoadingRows /></div> : (history.data ?? []).length === 0 ? (
              <div className="p-4"><EmptyState icon={ClipboardList} title="No past allocations yet" /></div>
            ) : (
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="pl-4">Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}<TableHead>Room / bed</TableHead>
                  <TableHead>Stayed</TableHead><TableHead className="text-right">Rent</TableHead><TableHead>Reason</TableHead><TableHead>Status</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {history.data!.filter((a) => match(a.resident?.full_name, a.bed?.room?.room_number)).map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="pl-4 font-medium">{a.resident?.full_name}</TableCell>
                      {showBranch && <TableCell className="text-sm">{hostelName.get(a.hostel_id)}</TableCell>}
                      <TableCell className="text-sm">Room {a.bed?.room?.room_number} · Bed {a.bed?.label}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{fmtDate(a.start_date)} → {fmtDate(a.end_date)}</TableCell>
                      <TableCell className="text-right text-sm tabular-nums">{fmtMoney(a.monthly_rent)}</TableCell>
                      <TableCell className="max-w-64 truncate text-sm text-muted-foreground">{a.end_reason}</TableCell>
                      <TableCell><StatusBadge status="ended" /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent></Card>
        </TabsContent>
      </Tabs>

      <AllocateDialog open={!!allocate} onOpenChange={(o) => !o && setAllocate(null)} orgId={org.id} hostelId={scope} target={allocate ?? undefined} />
      <ReserveDialog open={reserveOpen} onOpenChange={setReserveOpen} orgId={org.id} hostelId={scope} />
      <EndAllocationDialog open={!!endAlloc} onOpenChange={(o) => !o && setEndAlloc(null)} orgId={org.id} allocation={endAlloc} />
      <TransferDialog open={!!transfer} onOpenChange={(o) => !o && setTransfer(null)} orgId={org.id} allocation={transfer?.ref ?? null} requestId={transfer?.requestId} />
      <RoomChangeRequestDialog open={!!changeReq} onOpenChange={(o) => !o && setChangeReq(null)} orgId={org.id} allocation={changeReq} />
      <Dialog open={!!reject} onOpenChange={(o) => !o && setReject(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reject room change</DialogTitle><DialogDescription>{reject?.name}</DialogDescription></DialogHeader>
          <Textarea rows={3} placeholder="Reason for rejecting" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReject(null)}>Cancel</Button>
            <Button variant="destructive" disabled={!rejectNote.trim()} onClick={rejectRequest}>Reject request</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
