import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, FileImage, Paperclip, Plus, UserCheck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAttendanceResidents } from "@/hooks/use-attendance-data";
import {
  openOpsMedia, uploadOperationsMedia, useMaintenanceRequests, useOperationsRealtime,
} from "@/hooks/use-operations-data";
import { useProfileNames } from "@/hooks/use-profiles";
import { checkFile } from "@/hooks/use-resident-data";
import { useBranch, useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import {
  MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, maintCategoryLabel,
  type MaintenanceCategory, type MaintenancePriority, type MaintenanceRequest, type MaintenanceStatus,
} from "@/lib/operations-types";

export default function Maintenance() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  useOperationsRealtime(org?.id);

  const requests = useMaintenanceRequests(scope);
  const residents = useAttendanceResidents(scope);

  const staffMembers = useQuery({
    queryKey: ["org", org?.id, "maint-members"],
    enabled: !!org && can("maintenance.manage"),
    queryFn: async () =>
      unwrap(await supabase.from("organization_members").select("user_id, status").eq("organization_id", org!.id).eq("status", "active")),
  });

  const canManage = can("maintenance.manage");
  const canWork = can("maintenance.work") || canManage;

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [inspect, setInspect] = useState<MaintenanceRequest | null>(null);

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);
  const memberIds = useMemo(
    () => [
      ...(staffMembers.data ?? []).map((m) => m.user_id),
      ...(requests.data ?? []).map((r) => r.assigned_to),
    ],
    [staffMembers.data, requests.data],
  );
  const names = useProfileNames(memberIds);

  const list = requests.data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (q) {
        const res = r.resident_id ? residentMap.get(r.resident_id) : undefined;
        const hay = `${r.request_number} ${r.title} ${res?.full_name ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [list, statusFilter, search, residentMap]);

  const openCount = list.filter((r) => r.status === "open" || r.status === "assigned").length;
  const inProgressCount = list.filter((r) => r.status === "in_progress").length;
  const resolvedCount = list.filter((r) => r.status === "resolved").length;

  return (
    <>
      <PageHeader
        title="Maintenance & Complaints"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · resident complaints, staff assignment and repair tracking`}
        actions={<Button onClick={() => setCreateOpen(true)}><Plus className="size-4" />New request</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Open / Assigned" icon={Wrench} tone={openCount ? "warning" : "default"} value={openCount} />
        <StatCard label="In progress" icon={Wrench} value={inProgressCount} />
        <StatCard label="Awaiting closure" icon={UserCheck} tone="success" value={resolvedCount} />
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={statusFilter} onValueChange={setStatusFilter}>
          <TabsList className="flex-wrap">
            <TabsTrigger value="all">All ({list.length})</TabsTrigger>
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="assigned">Assigned</TabsTrigger>
            <TabsTrigger value="in_progress">In progress</TabsTrigger>
            <TabsTrigger value="resolved">Resolved</TabsTrigger>
            <TabsTrigger value="closed">Closed</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input className="max-w-xs bg-white" placeholder="Search MNT #, title or resident…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card className="mt-4">
        <CardContent className="p-0">
          {requests.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
            requests.error ? <div className="p-6"><QueryError error={requests.error} /></div> :
            filtered.length === 0 ? <EmptyState icon={Wrench} title="No maintenance requests" description="Complaints submitted by residents or staff appear here." /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Issue</TableHead>
                  <TableHead>Branch / Resident</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Assigned to</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((req) => {
                  const res = req.resident_id ? residentMap.get(req.resident_id) : undefined;
                  return (
                    <TableRow key={req.id}>
                      <TableCell>
                        <p className="font-mono text-xs font-medium">{req.request_number}</p>
                        <p className="text-xs text-muted-foreground">{fmtDateTime(req.created_at)}</p>
                      </TableCell>
                      <TableCell className="max-w-xs">
                        <p className="truncate font-medium text-sm">{req.title}</p>
                        <p className="text-xs text-muted-foreground">{maintCategoryLabel(req.category)}</p>
                      </TableCell>
                      <TableCell className="text-sm">
                        <p>{hostelMap.get(req.hostel_id) ?? "—"}</p>
                        {res && <p className="text-xs text-muted-foreground">{res.full_name}{res.room ? ` · ${res.room}` : ""}</p>}
                      </TableCell>
                      <TableCell><StatusBadge status={req.priority} /></TableCell>
                      <TableCell><StatusBadge status={req.status} /></TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {req.assigned_to ? names.data?.get(req.assigned_to) ?? "Staff" : "Unassigned"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="icon" variant="ghost" aria-label="View ticket" onClick={() => setInspect(req)}>
                          <Eye className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <NewMaintenanceDialog open={createOpen} onOpenChange={setCreateOpen} residents={(residents.data ?? []).filter((r) => r.status === "active")} />
      {inspect && (
        <MaintenanceDetailDialog
          req={inspect}
          canManage={canManage}
          canWork={canWork}
          members={(staffMembers.data ?? []).map((m) => ({ id: m.user_id, name: names.data?.get(m.user_id) ?? "Staff member" }))}
          onClose={() => setInspect(null)}
        />
      )}
    </>
  );
}

function NewMaintenanceDialog({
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
  const [residentId, setResidentId] = useState("none");
  const [category, setCategory] = useState<MaintenanceCategory>("electrical");
  const [priority, setPriority] = useState<MaintenancePriority>("medium");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const resolvedBranch = branchId || working?.id || "";

  const mut = useActionMutation(
    async () => {
      let photoPath: string | undefined;
      if (file) photoPath = await uploadOperationsMedia(org!.id, resolvedBranch, "maintenance", file);
      return supabase.rpc("submit_maintenance_request", {
        p_org: org!.id,
        p_hostel_id: resolvedBranch,
        p_category: category,
        p_title: title.trim(),
        p_description: desc.trim(),
        p_priority: priority,
        p_resident_id: residentId === "none" ? undefined : residentId,
        p_photo_path: photoPath,
      });
    },
    {
      invalidate: [["org", org?.id, "maintenance"], ["org", org?.id, "ops"]],
      success: "Maintenance request created",
      onSuccess: () => {
        setTitle("");
        setDesc("");
        setFile(null);
        onOpenChange(false);
      },
    },
  );

  const pick = (f?: File) => {
    if (!f) return;
    const err = checkFile(f, "photo");
    if (err) { toast.error(err); return; }
    setFile(f);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>New maintenance request</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {hostels.length > 1 && (
              <div className="space-y-1.5">
                <Label>Branch</Label>
                <Select value={resolvedBranch} onValueChange={setBranchId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Resident (optional)</Label>
              <Select value={residentId} onValueChange={setResidentId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Common area / general</SelectItem>
                  {residents.map((r) => <SelectItem key={r.id} value={r.id}>{r.full_name} ({r.resident_code})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as MaintenanceCategory)}>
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
          <div className="space-y-1.5"><Label htmlFor="mnt-title">Title</Label><Input id="mnt-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Leaking washroom tap" /></div>
          <div className="space-y-1.5"><Label htmlFor="mnt-desc">Description</Label><Textarea id="mnt-desc" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Location and issue details" /></div>
          <div className="space-y-1.5">
            <Label>Photo (optional)</Label>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Paperclip className="size-3.5" />{file ? file.name : "Attach photo"}</Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!resolvedBranch || title.trim().length < 3 || desc.trim().length < 3 || mut.isPending} onClick={() => mut.mutate(undefined)}>Submit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MaintenanceDetailDialog({
  req,
  canManage,
  canWork,
  members,
  onClose,
}: {
  req: MaintenanceRequest;
  canManage: boolean;
  canWork: boolean;
  members: { id: string; name: string }[];
  onClose: () => void;
}) {
  const { org } = useWorkspace();
  const [assignee, setAssignee] = useState(req.assigned_to ?? members[0]?.id ?? "");
  const [nextStatus, setNextStatus] = useState<MaintenanceStatus>(req.status === "resolved" && canManage ? "closed" : "in_progress");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const updates = useQuery({
    queryKey: ["maintenance-updates", req.id],
    queryFn: async () =>
      unwrap(await supabase.from("maintenance_updates").select("*").eq("request_id", req.id).order("created_at")),
  });

  const assignMut = useActionMutation(
    () => supabase.rpc("assign_maintenance_request", { p_request_id: req.id, p_assigned_to: assignee }),
    { invalidate: [["org", org?.id, "maintenance"], ["maintenance-updates", req.id]], success: "Assigned to staff", onSuccess: onClose },
  );

  const workMut = useActionMutation(
    async () => {
      let path: string | undefined;
      if (photo) path = await uploadOperationsMedia(org!.id, req.hostel_id, "maintenance", photo);
      return supabase.rpc("update_maintenance_work", { p_request_id: req.id, p_new_status: nextStatus, p_notes: notes.trim(), p_photo_path: path });
    },
    {
      invalidate: [["org", org?.id, "maintenance"], ["org", org?.id, "ops"], ["maintenance-updates", req.id]],
      success: "Maintenance ticket updated",
      onSuccess: onClose,
    },
  );

  const pick = (f?: File) => {
    if (!f) return;
    const err = checkFile(f, "photo");
    if (err) { toast.error(err); return; }
    setPhoto(f);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{req.request_number}</span>
            <StatusBadge status={req.priority} />
            <StatusBadge status={req.status} />
          </DialogTitle>
          <DialogDescription>{req.title} · {maintCategoryLabel(req.category)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="rounded-lg border bg-slate-50 p-3">
            <p>{req.description}</p>
            {req.photo_path && (
              <Button size="sm" variant="link" className="mt-1 h-auto p-0 text-xs" onClick={() => openOpsMedia(req.photo_path!)}>
                <FileImage className="mr-1 size-3.5" />View complaint photo
              </Button>
            )}
          </div>

          {canManage && req.status !== "closed" && req.status !== "cancelled" && members.length > 0 && (
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label className="text-xs">Assign staff</Label>
                <Select value={assignee} onValueChange={setAssignee}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>{members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Button size="sm" disabled={!assignee || assignMut.isPending} onClick={() => assignMut.mutate(undefined)}>Assign</Button>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Work timeline</p>
            <ul className="space-y-2 border-l pl-3 text-xs">
              {(updates.data ?? []).map((u) => (
                <li key={u.id}>
                  <p className="font-medium capitalize">{u.status_to.replace(/_/g, " ")} · {u.notes}</p>
                  <div className="flex items-center gap-3 text-muted-foreground">
                    <span>{fmtDateTime(u.created_at)}</span>
                    {u.photo_path && (
                      <button type="button" className="text-primary hover:underline" onClick={() => openOpsMedia(u.photo_path!)}>Photo</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {canWork && req.status !== "closed" && req.status !== "cancelled" && (
            <div className="space-y-3 rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Update status</Label>
                  <Select value={nextStatus} onValueChange={(v) => setNextStatus(v as MaintenanceStatus)}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="in_progress">In progress</SelectItem>
                      <SelectItem value="resolved">Resolved</SelectItem>
                      {canManage && <SelectItem value="closed">Closed</SelectItem>}
                      {canManage && <SelectItem value="cancelled">Cancelled</SelectItem>}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Work photo (optional)</Label>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
                  <Button type="button" size="sm" variant="outline" className="w-full" onClick={() => fileRef.current?.click()}>
                    <Paperclip className="size-3.5" />{photo ? photo.name : "Upload photo"}
                  </Button>
                </div>
              </div>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Progress update or resolution summary…" />
              <Button size="sm" disabled={notes.trim().length < 2 || workMut.isPending} onClick={() => workMut.mutate(undefined)}>
                Save update
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
