import { useState } from "react";
import { Link } from "react-router-dom";
import { Building2, MoreHorizontal, Plus, Search } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { hostelTypeLabel, occupancyPct, type Hostel } from "@/lib/hostel-types";
import { useOccupancy, useOrgWide } from "@/hooks/use-hostel-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";
import { HostelFormDialog } from "./HostelFormDialog";

export default function HostelManagement() {
  const org = useOrg();
  const qc = useQueryClient();
  const { hostels, loading } = useBranch();
  const occupancy = useOccupancy(org.id);
  const { canCreateBranch } = useOrgWide();
  const [editing, setEditing] = useState<Hostel | null | undefined>(undefined);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const occ = new Map((occupancy.data ?? []).map((o) => [o.hostel_id, o]));

  const q = search.trim().toLowerCase();
  const rows = hostels.filter((h) =>
    (status === "all" || h.status === status) &&
    (!q || [h.name, h.code, h.city, h.state].some((x) => x?.toLowerCase().includes(q))));

  async function setHostelStatus(h: Hostel, s: Hostel["status"]) {
    const { error } = await supabase.from("hostels").update({ status: s }).eq("id", h.id);
    if (error) return toast.error(errorMessage(error));
    toast.success(`${h.name} is now ${s.replace("_", " ")}`);
    qc.invalidateQueries({ queryKey: ["org", org.id] });
  }
  async function remove(h: Hostel) {
    const { error } = await supabase.from("hostels").delete().eq("id", h.id);
    if (error) return toast.error(error.code === "23503"
      ? `${h.name} still has rooms, residents or assigned staff. Mark it inactive instead.` : errorMessage(error));
    toast.success(`${h.name} deleted`);
    qc.invalidateQueries({ queryKey: ["org", org.id] });
  }

  return (
    <>
      <PageHeader title="Hostel management" description="Create branches, update their details and control their status."
        actions={canCreateBranch && <Button onClick={() => setEditing(null)}><Plus className="size-4" />Add branch</Button>} />

      <Card className="py-0">
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-3 border-b p-4">
            <div className="relative w-full max-w-xs">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
              <Input placeholder="Search name, code or city" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="under_setup">Under setup</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {loading ? <div className="p-4"><LoadingRows /></div> : rows.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={Building2} title={hostels.length ? "No branches match" : "No branches yet"}
                action={!hostels.length && canCreateBranch && <Button onClick={() => setEditing(null)}><Plus className="size-4" />Add branch</Button>} />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Branch</TableHead><TableHead>Type</TableHead><TableHead>Location</TableHead>
                  <TableHead className="text-right">Rooms</TableHead><TableHead className="text-right">Beds</TableHead>
                  <TableHead className="text-right">Occupancy</TableHead><TableHead>Status</TableHead><TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((h) => {
                  const o = occ.get(h.id);
                  return (
                    <TableRow key={h.id}>
                      <TableCell className="pl-4">
                        <Link to={`/hostels/${h.id}`} className="font-medium hover:text-primary hover:underline">{h.name}</Link>
                        <div className="font-mono text-xs text-muted-foreground">{h.code}</div>
                      </TableCell>
                      <TableCell className="text-sm">{hostelTypeLabel(h.hostel_type)}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{[h.city, h.state].filter(Boolean).join(", ") || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{o?.rooms ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{o ? `${o.occupied}/${o.beds}` : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{o && o.beds ? `${occupancyPct(o)}%` : "—"}</TableCell>
                      <TableCell><StatusBadge status={h.status} /></TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Branch actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild><Link to={`/hostels/${h.id}`}>Open branch</Link></DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setEditing(h)}>Edit details</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {h.status !== "active" && <DropdownMenuItem onClick={() => setHostelStatus(h, "active")}>Mark active</DropdownMenuItem>}
                            {h.status !== "inactive" && <DropdownMenuItem onClick={() => setHostelStatus(h, "inactive")}>Mark inactive</DropdownMenuItem>}
                            {canCreateBranch && (
                              <ConfirmDialog title={`Delete ${h.name}?`} destructive confirmLabel="Delete"
                                description="Only a branch with no rooms, residents or assigned staff can be deleted. Its floors, contacts and policies are removed too."
                                onConfirm={() => remove(h)}
                                trigger={<DropdownMenuItem className="text-destructive" onSelect={(e) => e.preventDefault()}>Delete branch</DropdownMenuItem>} />
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <HostelFormDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} hostel={editing} />
    </>
  );
}
