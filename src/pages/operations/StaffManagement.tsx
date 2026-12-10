import { useMemo, useState } from "react";
import { CalendarClock, Plus, UserCog, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useStaffProfiles, useStaffShifts } from "@/hooks/use-operations-data";
import { useBranch, useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDate } from "@/lib/format";
import {
  SHIFT_NAMES, STAFF_DEPARTMENTS, deptLabel,
  type ShiftAttendanceStatus, type ShiftName, type StaffDepartment, type StaffProfile,
} from "@/lib/operations-types";

export default function StaffManagement() {
  const { org, can, hasRole } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const canManage = can("staff.manage");
  const isOrgWide = hasRole("org_owner", "org_admin");

  const profiles = useStaffProfiles(scope);
  const shifts = useStaffShifts(scope);

  const [staffDialog, setStaffDialog] = useState(false);
  const [shiftDialog, setShiftDialog] = useState(false);

  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);
  const staffMap = useMemo(() => new Map((profiles.data ?? []).map((s) => [s.id, s])), [profiles.data]);

  const updateShiftStatus = useActionMutation(
    (args: { id: string; status: ShiftAttendanceStatus }) =>
      supabase.from("staff_shifts").update({ attendance_status: args.status }).eq("id", args.id),
    { invalidate: [["org", org?.id, "staff", "shifts"], ["org", org?.id, "ops"]], success: "Shift attendance updated" },
  );

  const list = profiles.data ?? [];
  const shiftList = shifts.data ?? [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayShifts = shiftList.filter((s) => s.shift_date === todayStr).length;

  return (
    <>
      <PageHeader
        title="Staff Management"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · employee directory, departments and shift attendance`}
        actions={
          canManage && (
            <>
              <Button variant="outline" onClick={() => setShiftDialog(true)}><CalendarClock className="size-4" />Schedule shift</Button>
              <Button onClick={() => setStaffDialog(true)}><Plus className="size-4" />Add staff profile</Button>
            </>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active staff" icon={Users} value={list.filter((s) => s.is_active).length} />
        <StatCard label="Shifts today" icon={CalendarClock} value={todayShifts} />
        <StatCard label="Total scheduled shifts" icon={UserCog} value={shiftList.length} />
      </div>

      <Tabs defaultValue="profiles" className="mt-6">
        <TabsList>
          <TabsTrigger value="profiles">Staff directory ({list.length})</TabsTrigger>
          <TabsTrigger value="shifts">Shifts & attendance ({shiftList.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="profiles" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {profiles.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                profiles.error ? <div className="p-6"><QueryError error={profiles.error} /></div> :
                list.length === 0 ? <EmptyState icon={Users} title="No staff profiles yet" description="Create staff profiles for guards, cooks, wardens and maintenance team." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Code</TableHead><TableHead>Name & Designation</TableHead><TableHead>Department</TableHead><TableHead>Branch</TableHead><TableHead>Contact</TableHead><TableHead>Status</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs">{s.employee_code}</TableCell>
                        <TableCell>
                          <p className="font-medium">{s.full_name}</p>
                          <p className="text-xs text-muted-foreground">{s.designation}</p>
                        </TableCell>
                        <TableCell className="text-sm">{deptLabel(s.department)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{s.hostel_id ? hostelMap.get(s.hostel_id) ?? "Branch" : "All branches"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{s.phone || "—"}</TableCell>
                        <TableCell><StatusBadge status={s.is_active ? "active" : "inactive"} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="shifts" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {shifts.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                shiftList.length === 0 ? <EmptyState icon={CalendarClock} title="No shifts scheduled" description="Schedule morning, evening or night shifts for branch staff." /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Date</TableHead><TableHead>Staff member</TableHead><TableHead>Branch</TableHead><TableHead>Shift & Hours</TableHead><TableHead>Attendance</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {shiftList.map((sh) => {
                      const sp = staffMap.get(sh.staff_id);
                      return (
                        <TableRow key={sh.id}>
                          <TableCell className="text-sm">{fmtDate(sh.shift_date)}</TableCell>
                          <TableCell>
                            <p className="font-medium">{sp?.full_name ?? "Staff"}</p>
                            {sp && <p className="text-xs text-muted-foreground">{sp.designation}</p>}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{hostelMap.get(sh.hostel_id) ?? "—"}</TableCell>
                          <TableCell className="capitalize text-sm">{sh.shift_name} ({sh.start_time.slice(0, 5)}–{sh.end_time.slice(0, 5)})</TableCell>
                          <TableCell>
                            {canManage ? (
                              <Select
                                value={sh.attendance_status}
                                onValueChange={(v) => updateShiftStatus.mutate({ id: sh.id, status: v as ShiftAttendanceStatus })}
                              >
                                <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="scheduled">Scheduled</SelectItem>
                                  <SelectItem value="present">Present</SelectItem>
                                  <SelectItem value="absent">Absent</SelectItem>
                                  <SelectItem value="on_leave">On leave</SelectItem>
                                  <SelectItem value="completed">Completed</SelectItem>
                                </SelectContent>
                              </Select>
                            ) : (
                              <StatusBadge status={sh.attendance_status} />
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
        </TabsContent>
      </Tabs>

      {staffDialog && <AddStaffDialog open={staffDialog} onOpenChange={setStaffDialog} isOrgWide={isOrgWide} />}
      {shiftDialog && <AddShiftDialog open={shiftDialog} onOpenChange={setShiftDialog} staff={list.filter((s) => s.is_active)} />}
    </>
  );
}

function AddStaffDialog({ open, onOpenChange, isOrgWide }: { open: boolean; onOpenChange: (o: boolean) => void; isOrgWide: boolean }) {
  const { org } = useWorkspace();
  const { hostel, hostels } = useWorkingBranch();
  const [branchId, setBranchId] = useState(isOrgWide ? "org" : hostel?.id ?? hostels[0]?.id ?? "");
  const [name, setName] = useState("");
  const [designation, setDesignation] = useState("");
  const [dept, setDept] = useState<StaffDepartment>("security");
  const [phone, setPhone] = useState("");

  const mut = useActionMutation(
    () =>
      supabase.from("staff_profiles").insert({
        organization_id: org!.id,
        hostel_id: branchId === "org" ? null : branchId || null,
        full_name: name.trim(),
        designation: designation.trim(),
        department: dept,
        phone: phone.trim() || null,
      }),
    { invalidate: [["org", org?.id, "staff", "profiles"]], success: "Staff profile created", onSuccess: () => onOpenChange(false) },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add staff profile</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {isOrgWide && <SelectItem value="org">All branches</SelectItem>}
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Select value={dept} onValueChange={(v) => setDept(v as StaffDepartment)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{STAFF_DEPARTMENTS.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="st-name">Full name</Label><Input id="st-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="st-des">Designation</Label><Input id="st-des" value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Head Cook, Guard…" /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="st-ph">Phone (optional)</Label><Input id="st-ph" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={name.trim().length < 2 || designation.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddShiftDialog({ open, onOpenChange, staff }: { open: boolean; onOpenChange: (o: boolean) => void; staff: StaffProfile[] }) {
  const { org } = useWorkspace();
  const { working, hostels } = useWorkingBranch();
  const [branchId, setBranchId] = useState(working?.id ?? "");
  const [staffId, setStaffId] = useState(staff[0]?.id ?? "");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shiftName, setShiftName] = useState<ShiftName>("morning");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("16:00");

  const resolvedBranch = branchId || working?.id || "";
  const resolvedStaff = staffId || staff[0]?.id || "";

  const mut = useActionMutation(
    () =>
      supabase.from("staff_shifts").insert({
        organization_id: org!.id,
        hostel_id: resolvedBranch,
        staff_id: resolvedStaff,
        shift_date: date,
        shift_name: shiftName,
        start_time: start,
        end_time: end,
      }),
    { invalidate: [["org", org?.id, "staff", "shifts"], ["org", org?.id, "ops"]], success: "Shift scheduled", onSuccess: () => onOpenChange(false) },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Schedule staff shift</DialogTitle></DialogHeader>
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
          <div className="space-y-1.5">
            <Label>Staff member</Label>
            <Select value={resolvedStaff} onValueChange={setStaffId}>
              <SelectTrigger><SelectValue placeholder="Choose staff" /></SelectTrigger>
              <SelectContent>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.full_name} ({s.designation})</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="sh-date">Date</Label><Input id="sh-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="space-y-1.5">
              <Label>Shift</Label>
              <Select value={shiftName} onValueChange={(v) => setShiftName(v as ShiftName)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{SHIFT_NAMES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="sh-st">Start</Label><Input id="sh-st" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="sh-en">End</Label><Input id="sh-en" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!resolvedBranch || !resolvedStaff || mut.isPending} onClick={() => mut.mutate(undefined)}>Schedule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
