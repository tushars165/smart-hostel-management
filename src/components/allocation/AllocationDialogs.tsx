import { cloneElement, isValidElement, useEffect, useId, useMemo, useState } from "react";
import { format, addDays } from "date-fns";
import { toast } from "sonner";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { fmtMoney } from "@/lib/format";
import { bedName, useAvailableBeds, useRefreshAllocations, useUnallocatedResidents, type BedOption } from "@/hooks/use-allocation-data";

const today = () => format(new Date(), "yyyy-MM-dd");

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {isValidElement<{ id?: string }>(children) ? cloneElement(children, { id }) : children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Bed picker grouped by branch and room. */
function BedSelect({ beds, value, onChange, showHostel }: { beds: BedOption[]; value: string; onChange: (v: string) => void; showHostel: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<string, BedOption[]>();
    for (const b of beds) {
      const k = `${showHostel ? `${b.room?.hostel?.name} · ` : ""}${b.room?.floor?.name ?? ""}`;
      m.set(k, [...(m.get(k) ?? []), b]);
    }
    return [...m.entries()];
  }, [beds, showHostel]);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full"><SelectValue placeholder={beds.length ? "Choose a free bed" : "No free beds"} /></SelectTrigger>
      <SelectContent className="max-h-80">
        {groups.map(([g, list]) => (
          <SelectGroup key={g}>
            <SelectLabel>{g}</SelectLabel>
            {list.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                Room {b.room?.room_number} · Bed {b.label}
                <span className="ml-2 text-xs text-muted-foreground">{fmtMoney(b.room?.monthly_rent)}/mo</span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------------------------------------------------------------------
// Allocate
// ---------------------------------------------------------------------
export interface AllocateTarget {
  bed?: { id: string; label: string; hostel_id: string; room_number: string; monthly_rent: number; security_deposit: number };
  reservation?: { id: string; resident_id: string | null; guest_name: string | null; guest_phone: string | null };
  /** Allocate for this resident (from their profile). */
  resident?: { id: string; full_name: string };
}

export function AllocateDialog({ open, onOpenChange, orgId, hostelId, target }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; hostelId: string | null; target?: AllocateTarget;
}) {
  const refresh = useRefreshAllocations(orgId);
  const beds = useAvailableBeds(orgId, hostelId, open && !target?.bed);
  const residents = useUnallocatedResidents(orgId, open);
  const [bedId, setBedId] = useState("");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [residentId, setResidentId] = useState("");
  const [person, setPerson] = useState({ full_name: "", phone: "", email: "", gender: "" });
  const [start, setStart] = useState(today());
  const [rent, setRent] = useState("");
  const [deposit, setDeposit] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const chosen = target?.bed ?? (() => {
    const b = beds.data?.find((x) => x.id === bedId);
    return b ? { id: b.id, label: b.label, hostel_id: b.hostel_id, room_number: b.room!.room_number, monthly_rent: b.room!.monthly_rent, security_deposit: b.room!.security_deposit } : undefined;
  })();

  useEffect(() => {
    if (!open) return;
    const r = target?.reservation;
    setBedId(""); setNotes(""); setStart(today());
    setMode(r && !r.resident_id ? "new" : "existing");
    setResidentId(target?.resident?.id ?? r?.resident_id ?? "");
    setPerson({ full_name: r?.guest_name ?? "", phone: r?.guest_phone ?? "", email: "", gender: "" });
  }, [open, target]);
  useEffect(() => {
    setRent(chosen ? String(chosen.monthly_rent) : "");
    setDeposit(chosen ? String(chosen.security_deposit) : "");
  }, [chosen?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!chosen) return toast.error("Choose a bed");
    if (mode === "existing" && !residentId) return toast.error("Choose a resident");
    if (mode === "new" && person.full_name.trim().length < 2) return toast.error("Enter the resident's full name");
    if (rent === "" || Number(rent) < 0 || Number(deposit || 0) < 0) return toast.error("Enter a valid rent and deposit");
    setBusy(true);
    let rid = residentId;
    if (mode === "new") {
      const ins = await supabase.from("residents").insert({
        organization_id: orgId, hostel_id: chosen.hostel_id, full_name: person.full_name.trim(),
        phone: person.phone.trim() || null, email: person.email.trim() || null,
        gender: (person.gender || null) as "male" | "female" | "other" | null,
      }).select("id").single();
      if (ins.error) { setBusy(false); return toast.error(errorMessage(ins.error)); }
      rid = ins.data.id;
    }
    const { error } = await supabase.rpc("allocate_bed", {
      p_bed_id: chosen.id, p_resident_id: rid, p_start_date: start,
      p_monthly_rent: Number(rent), p_security_deposit: Number(deposit || 0),
      p_notes: notes || undefined, p_reservation_id: target?.reservation?.id,
    });
    setBusy(false);
    if (error) {
      refresh();
      return toast.error(errorMessage(error) + (mode === "new" ? " The resident was saved; pick them under Existing to try again." : ""));
    }
    toast.success(`Bed ${chosen.label} in room ${chosen.room_number} allocated`);
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{target?.reservation ? "Check in reserved bed" : "Allocate a bed"}</DialogTitle>
          <DialogDescription>
            {chosen ? `Room ${chosen.room_number} · Bed ${chosen.label}` : "The bed is locked while it's allocated, so it can't be double-booked."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!target?.bed && (
            <Field label="Bed">
              <BedSelect beds={beds.data ?? []} value={bedId} onChange={setBedId} showHostel={!hostelId} />
            </Field>
          )}
          {target?.resident ? (
            <Field label="Resident"><Input value={target.resident.full_name} readOnly /></Field>
          ) : (
          <div className="space-y-2">
            <Label>Resident</Label>
            <Tabs value={mode} onValueChange={(v) => setMode(v as "existing" | "new")}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="existing">Existing resident</TabsTrigger>
                <TabsTrigger value="new">New resident</TabsTrigger>
              </TabsList>
            </Tabs>
            {mode === "existing" ? (
              <Select value={residentId} onValueChange={setResidentId}>
                <SelectTrigger className="w-full"><SelectValue placeholder={(residents.data ?? []).length ? "Choose a resident without a bed" : "Everyone already has a bed"} /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {residents.data?.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.full_name}{r.phone && <span className="ml-2 text-xs text-muted-foreground">{r.phone}</span>}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
                <Field label="Full name"><Input value={person.full_name} onChange={(e) => setPerson({ ...person, full_name: e.target.value })} /></Field>
                <Field label="Phone"><Input value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} /></Field>
                <Field label="Email"><Input type="email" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} /></Field>
                <Field label="Gender">
                  <Select value={person.gender} onValueChange={(g) => setPerson({ ...person, gender: g })}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Optional" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="female">Female</SelectItem><SelectItem value="male">Male</SelectItem><SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <p className="flex gap-1.5 text-xs text-muted-foreground sm:col-span-2">
                  <Info className="mt-0.5 size-3.5 shrink-0" />
                  Quick registration. Add documents, guardians and an agreement from the resident's profile afterwards.
                </p>
              </div>
            )}
          </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Start date"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="Monthly rent"><Input type="number" min={0} step="0.01" value={rent} onChange={(e) => setRent(e.target.value)} /></Field>
            <Field label="Security deposit"><Input type="number" min={0} step="0.01" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></Field>
          </div>
          <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Allocating…" : "Allocate bed"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// Reserve
// ---------------------------------------------------------------------
export function ReserveDialog({ open, onOpenChange, orgId, hostelId, bed }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; hostelId: string | null;
  bed?: { id: string; label: string; room_number: string };
}) {
  const refresh = useRefreshAllocations(orgId);
  const beds = useAvailableBeds(orgId, hostelId, open && !bed);
  const residents = useUnallocatedResidents(orgId, open);
  const [bedId, setBedId] = useState("");
  const [mode, setMode] = useState<"guest" | "resident">("guest");
  const [residentId, setResidentId] = useState("");
  const [guest, setGuest] = useState({ name: "", phone: "" });
  const [until, setUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBedId(""); setResidentId(""); setGuest({ name: "", phone: "" }); setNotes(""); setMode("guest");
    setUntil(format(addDays(new Date(), 3), "yyyy-MM-dd'T'HH:mm"));
  }, [open]);

  async function submit() {
    const id = bed?.id ?? bedId;
    if (!id) return toast.error("Choose a bed");
    setBusy(true);
    const { error } = await supabase.rpc("reserve_bed", {
      p_bed_id: id, p_reserved_until: new Date(until).toISOString(),
      p_resident_id: mode === "resident" ? residentId || undefined : undefined,
      p_guest_name: mode === "guest" ? guest.name : undefined, p_guest_phone: mode === "guest" ? guest.phone : undefined,
      p_notes: notes || undefined,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Bed reserved");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reserve a bed</DialogTitle>
          <DialogDescription>
            {bed ? `Room ${bed.room_number} · Bed ${bed.label}. ` : ""}The bed is held until the time you set, then released automatically.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!bed && <Field label="Bed"><BedSelect beds={beds.data ?? []} value={bedId} onChange={setBedId} showHostel={!hostelId} /></Field>}
          <Tabs value={mode} onValueChange={(v) => setMode(v as "guest" | "resident")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="guest">Incoming person</TabsTrigger>
              <TabsTrigger value="resident">Existing resident</TabsTrigger>
            </TabsList>
          </Tabs>
          {mode === "guest" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name"><Input value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} /></Field>
              <Field label="Phone"><Input value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: e.target.value })} /></Field>
            </div>
          ) : (
            <Select value={residentId} onValueChange={setResidentId}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Choose a resident" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {residents.data?.map((r) => <SelectItem key={r.id} value={r.id}>{r.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Field label="Hold until" hint="Up to 90 days ahead">
            <Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
          <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Reserving…" : "Reserve bed"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------
// End, transfer, request change
// ---------------------------------------------------------------------
export interface AllocationRef {
  id: string;
  start_date: string;
  resident_name: string;
  bed_label: string;
  room_number: string;
}

export function EndAllocationDialog({ open, onOpenChange, orgId, allocation }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; allocation: AllocationRef | null;
}) {
  const refresh = useRefreshAllocations(orgId);
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState("");
  const [left, setLeft] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setDate(today()); setReason(""); setLeft(true); } }, [open]);

  async function submit() {
    if (!allocation) return;
    setBusy(true);
    const { error } = await supabase.rpc("end_allocation", {
      p_allocation_id: allocation.id, p_end_date: date, p_reason: reason || undefined, p_mark_left: left,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(`${allocation.resident_name} checked out; bed ${allocation.bed_label} is free`);
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>End allocation</DialogTitle>
          <DialogDescription>{allocation && `${allocation.resident_name} · Room ${allocation.room_number}, bed ${allocation.bed_label}`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Last day"><Input type="date" value={date} min={allocation?.start_date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Reason"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Course completed, moved out…" /></Field>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={left} onCheckedChange={(v) => setLeft(v === true)} className="mt-0.5" />
            <span>The resident is leaving the hostel<span className="block text-xs text-muted-foreground">Untick to keep them active, e.g. to allocate another bed later.</span></span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>{busy ? "Ending…" : "End allocation"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TransferDialog({ open, onOpenChange, orgId, allocation, requestId }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; allocation: AllocationRef | null;
  /** When set, approving this room change request performs the move. */
  requestId?: string;
}) {
  const refresh = useRefreshAllocations(orgId);
  const beds = useAvailableBeds(orgId, null, open);
  const [bedId, setBedId] = useState("");
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState("");
  const [rent, setRent] = useState("");
  const [busy, setBusy] = useState(false);
  const bed = beds.data?.find((b) => b.id === bedId);
  useEffect(() => { if (open) { setBedId(""); setDate(today()); setReason(""); } }, [open]);
  useEffect(() => { setRent(bed?.room ? String(bed.room.monthly_rent) : ""); }, [bed?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!allocation || !bedId) return toast.error("Choose the new bed");
    setBusy(true);
    const { error } = requestId
      ? await supabase.rpc("decide_room_change_request", { p_request_id: requestId, p_approve: true, p_new_bed_id: bedId, p_note: reason || undefined })
      : await supabase.rpc("transfer_allocation", {
          p_allocation_id: allocation.id, p_new_bed_id: bedId, p_transfer_date: date, p_reason: reason || undefined,
          p_monthly_rent: rent === "" ? undefined : Number(rent),
        });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(`${allocation.resident_name} moved to ${bed ? bedName(bed) : "the new bed"}`);
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{requestId ? "Approve room change" : "Transfer to another bed"}</DialogTitle>
          <DialogDescription>{allocation && `${allocation.resident_name} · now in room ${allocation.room_number}, bed ${allocation.bed_label}. The current allocation is closed and a new one starts, so history is kept.`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="New bed"><BedSelect beds={beds.data ?? []} value={bedId} onChange={setBedId} showHostel /></Field>
          {!requestId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Move date"><Input type="date" value={date} min={allocation?.start_date} onChange={(e) => setDate(e.target.value)} /></Field>
              <Field label="New monthly rent" hint="Defaults to the new room's rent"><Input type="number" min={0} step="0.01" value={rent} onChange={(e) => setRent(e.target.value)} /></Field>
            </div>
          )}
          <Field label={requestId ? "Note" : "Reason"}><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !bedId}>{busy ? "Moving…" : requestId ? "Approve and move" : "Transfer"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RoomChangeRequestDialog({ open, onOpenChange, orgId, allocation }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; allocation: AllocationRef | null;
}) {
  const refresh = useRefreshAllocations(orgId);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(""); }, [open]);

  async function submit() {
    if (!allocation || !reason.trim()) return toast.error("Give a reason");
    setBusy(true);
    const { error } = await supabase.rpc("create_room_change_request", { p_allocation_id: allocation.id, p_reason: reason });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Room change request recorded");
    refresh();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record a room change request</DialogTitle>
          <DialogDescription>{allocation && `${allocation.resident_name} · Room ${allocation.room_number}, bed ${allocation.bed_label}. Residents will be able to raise these themselves from their portal.`}</DialogDescription>
        </DialogHeader>
        <Field label="Reason"><Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Wants a quieter room, AC room, closer to a friend…" /></Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save request"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BedStatusDialog({ open, onOpenChange, orgId, bed, status }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string;
  bed: { id: string; label: string; room_number: string } | null; status: "blocked" | "maintenance";
}) {
  const refresh = useRefreshAllocations(orgId);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(""); }, [open]);
  async function submit() {
    if (!bed) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_bed_status", { p_bed_id: bed.id, p_status: status, p_reason: reason });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(`Bed ${bed.label} marked ${status}`);
    refresh();
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{status === "blocked" ? "Block bed" : "Mark bed under maintenance"}</DialogTitle>
          <DialogDescription>{bed && `Room ${bed.room_number}, bed ${bed.label} can't be allocated or reserved until it's released.`}</DialogDescription>
        </DialogHeader>
        <Field label="Reason"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !reason.trim()}>{busy ? "Saving…" : "Confirm"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
