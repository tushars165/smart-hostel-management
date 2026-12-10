import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, LogOut, Paperclip, Plus, QrCode, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { QrCodeSvg } from "@/components/common/QrCodeSvg";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAttendanceResidents } from "@/hooks/use-attendance-data";
import {
  openOpsMedia, uploadOperationsMedia, useOperationsRealtime, useVisitorLogs,
} from "@/hooks/use-operations-data";
import { checkFile } from "@/hooks/use-resident-data";
import { ID_TYPES, idTypeLabel } from "@/lib/resident-types";
import type { Enums } from "@/integrations/supabase/types";
type IdDocType = Enums<"id_document_type">;
import { useBranch, useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";

export default function Visitors() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  useOperationsRealtime(org?.id);

  const logs = useVisitorLogs(scope);
  const residents = useAttendanceResidents(scope);
  const canManage = can("visitors.manage");

  const [tab, setTab] = useState<"inside" | "all">("inside");
  const [search, setSearch] = useState("");
  const [registerOpen, setRegisterOpen] = useState(false);
  const [passView, setPassView] = useState<{ code: string; name: string; entry: string; status: string } | null>(null);

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);

  const checkout = useActionMutation(
    (logId: string) => supabase.rpc("checkout_visitor", { p_visitor_log_id: logId }),
    { invalidate: [["org", org?.id, "visitors"], ["org", org?.id, "ops"]], success: "Visitor checked out" },
  );

  const list = logs.data ?? [];
  const insideCount = list.filter((l) => l.status === "checked_in").length;
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayCount = list.filter((l) => l.entry_time.slice(0, 10) === todayStr).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((l) => {
      if (tab === "inside" && l.status !== "checked_in") return false;
      if (q) {
        const v = l.visitor as { full_name?: string; phone?: string } | null;
        const res = l.resident_id ? residentMap.get(l.resident_id) : undefined;
        const hay = `${l.pass_code} ${v?.full_name ?? ""} ${v?.phone ?? ""} ${res?.full_name ?? ""} ${l.purpose}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [list, tab, search, residentMap]);

  return (
    <>
      <PageHeader
        title="Visitor Register"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · visitor passes, ID verification and entry/exit register`}
        actions={canManage && <Button onClick={() => setRegisterOpen(true)}><Plus className="size-4" />Register visitor</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Visitors currently inside" icon={UserCheck} tone={insideCount ? "warning" : "default"} value={insideCount} />
        <StatCard label="Today's visitors" icon={CalendarClock} value={todayCount} />
        <StatCard label="Total logged visits" icon={QrCode} value={list.length} />
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="inside">Currently inside ({insideCount})</TabsTrigger>
            <TabsTrigger value="all">All register ({list.length})</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input className="max-w-xs bg-white" placeholder="Search visitor, pass #, phone or resident…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card className="mt-4">
        <CardContent className="p-0">
          {logs.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
            logs.error ? <div className="p-6"><QueryError error={logs.error} /></div> :
            filtered.length === 0 ? <EmptyState icon={CalendarClock} title="No visitors match" description="Register visitors at the gate to issue temporary visitor passes." /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pass</TableHead>
                  <TableHead>Visitor</TableHead>
                  <TableHead>Visiting</TableHead>
                  <TableHead>Purpose</TableHead>
                  <TableHead>Entry / Exit</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((l) => {
                  const v = l.visitor as {
                    full_name?: string; phone?: string; id_type?: string; id_number_masked?: string;
                    photo_path?: string; company_or_relation?: string;
                  } | null;
                  const res = l.resident_id ? residentMap.get(l.resident_id) : undefined;
                  return (
                    <TableRow key={l.id}>
                      <TableCell>
                        <p className="font-mono text-xs font-medium">{l.pass_code}</p>
                        <p className="text-xs text-muted-foreground">{hostelMap.get(l.hostel_id) ?? "—"}</p>
                      </TableCell>
                      <TableCell className="text-sm">
                        <p className="font-medium">{v?.full_name ?? "Visitor"}</p>
                        <p className="text-xs text-muted-foreground">
                          {v?.phone}{v?.company_or_relation ? ` · ${v.company_or_relation}` : ""}
                          {v?.id_type && ` · ${idTypeLabel(v.id_type)} ${v.id_number_masked ?? ""}`}
                        </p>
                        {v?.photo_path && (
                          <button type="button" className="text-xs text-primary hover:underline" onClick={() => openOpsMedia(v.photo_path!)}>
                            View photo
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{res ? `${res.full_name}${res.room ? ` · ${res.room}` : ""}` : "Office / General"}</TableCell>
                      <TableCell className="max-w-xs text-sm text-muted-foreground">{l.purpose}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <p>In: {fmtDateTime(l.entry_time)}</p>
                        {l.exit_time && <p>Out: {fmtDateTime(l.exit_time)}</p>}
                      </TableCell>
                      <TableCell><StatusBadge status={l.status} /></TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => setPassView({ code: l.pass_code, name: v?.full_name ?? "Visitor", entry: l.entry_time, status: l.status })}>
                            <QrCode className="size-3.5" />Pass
                          </Button>
                          {canManage && l.status === "checked_in" && (
                            <Button size="sm" disabled={checkout.isPending} onClick={() => checkout.mutate(l.id)}>
                              <LogOut className="size-3.5" />Check out
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <RegisterVisitorDialog open={registerOpen} onOpenChange={setRegisterOpen} residents={(residents.data ?? []).filter((r) => r.status === "active")} />

      <Dialog open={!!passView} onOpenChange={(o) => !o && setPassView(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Visitor Pass · {passView?.code}</DialogTitle>
            <DialogDescription>{passView?.name}</DialogDescription>
          </DialogHeader>
          {passView && (
            <div className="flex flex-col items-center gap-3 py-2">
              <QrCodeSvg value={`HHVIS-${passView.code}`} size={160} showToken />
              <div className="flex w-full items-center justify-between text-xs">
                <span className="text-muted-foreground">Entry {fmtDateTime(passView.entry)}</span>
                <StatusBadge status={passView.status} />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function RegisterVisitorDialog({
  open,
  onOpenChange,
  residents,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  residents: { id: string; hostel_id: string; full_name: string; resident_code: string }[];
}) {
  const { org } = useWorkspace();
  const { working, hostels } = useWorkingBranch();
  const [branchId, setBranchId] = useState(working?.id ?? "");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [relation, setRelation] = useState("");
  const [residentId, setResidentId] = useState("none");
  const [purpose, setPurpose] = useState("");
  const [idType, setIdType] = useState<IdDocType | "none">("none");
  const [idLast4, setIdLast4] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const resolvedBranch = branchId || working?.id || "";

  const mut = useActionMutation(
    async () => {
      let photoPath: string | undefined;
      if (photo) photoPath = await uploadOperationsMedia(org!.id, resolvedBranch, "visitors", photo);
      const masked = idLast4.trim() ? `XXXX${idLast4.trim().slice(-4)}` : undefined;
      return supabase.rpc("register_visitor_entry", {
        p_org: org!.id,
        p_hostel_id: resolvedBranch,
        p_full_name: fullName.trim(),
        p_phone: phone.trim(),
        p_purpose: purpose.trim(),
        p_resident_id: residentId === "none" ? undefined : residentId,
        p_id_type: idType === "none" ? undefined : idType,
        p_id_number_masked: masked,
        p_company_or_relation: relation.trim() || undefined,
        p_photo_path: photoPath,
      });
    },
    {
      invalidate: [["org", org?.id, "visitors"], ["org", org?.id, "ops"]],
      success: "Visitor checked in & pass issued",
      onSuccess: () => {
        setFullName("");
        setPhone("");
        setRelation("");
        setPurpose("");
        setIdLast4("");
        setPhoto(null);
        onOpenChange(false);
      },
    },
  );

  const pick = (f?: File) => {
    if (!f) return;
    const err = checkFile(f, "photo");
    if (err) { toast.error(err); return; }
    setPhoto(f);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Register visitor entry</DialogTitle></DialogHeader>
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
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="vis-name">Visitor name</Label><Input id="vis-name" value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="vis-phone">Mobile number</Label><Input id="vis-phone" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Resident visited</Label>
              <Select value={residentId} onValueChange={setResidentId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Hostel office / general</SelectItem>
                  {residents.map((r) => <SelectItem key={r.id} value={r.id}>{r.full_name} ({r.resident_code})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="vis-rel">Relation / company</Label><Input id="vis-rel" value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Parent, courier, etc." /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="vis-purp">Purpose</Label><Input id="vis-purp" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Meeting resident / delivery" /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>ID type (optional)</Label>
              <Select value={idType} onValueChange={(v) => setIdType(v as IdDocType | "none")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not provided</SelectItem>
                  {ID_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="vis-id4">Last 4 digits of ID</Label><Input id="vis-id4" maxLength={4} value={idLast4} onChange={(e) => setIdLast4(e.target.value)} placeholder="1234" /></div>
          </div>
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Paperclip className="size-3.5" />{photo ? photo.name : "Attach visitor photo"}</Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!resolvedBranch || fullName.trim().length < 2 || phone.trim().length < 5 || purpose.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            Check in & issue pass
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
