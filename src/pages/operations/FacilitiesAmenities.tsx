import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Sparkles, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDate, slugify } from "@/lib/format";

export default function FacilitiesAmenities() {
  const { org, can, hasRole } = useWorkspace();
  const { working } = useWorkingBranch();
  const canManage = can("hostels.manage");
  const isOrgWide = hasRole("org_owner", "org_admin");

  const [newDialog, setNewDialog] = useState<null | "facility" | "amenity">(null);

  const facilities = useQuery({
    queryKey: ["org", org?.id, "facilities-catalog"],
    enabled: !!org,
    queryFn: async () => unwrap(await supabase.from("facilities").select("*").order("sort_order").order("name")),
  });

  const amenities = useQuery({
    queryKey: ["org", org?.id, "amenities-catalog"],
    enabled: !!org,
    queryFn: async () => unwrap(await supabase.from("amenities").select("*").order("sort_order").order("name")),
  });

  const branchFacilities = useQuery({
    queryKey: ["org", org?.id, "hostel-facilities", working?.id],
    enabled: !!org && !!working,
    queryFn: async () => unwrap(await supabase.from("hostel_facilities").select("*").eq("hostel_id", working!.id)),
  });

  const bfMap = useMemo(() => new Map((branchFacilities.data ?? []).map((b) => [b.facility_id, b])), [branchFacilities.data]);

  const upsertFacility = useActionMutation(
    (args: { facilityId: string; is_available?: boolean; maintenance_status?: string; last_serviced_on?: string | null }) => {
      const existing = bfMap.get(args.facilityId);
      return supabase.from("hostel_facilities").upsert(
        {
          organization_id: org!.id,
          hostel_id: working!.id,
          facility_id: args.facilityId,
          is_available: args.is_available ?? existing?.is_available ?? true,
          maintenance_status: args.maintenance_status ?? existing?.maintenance_status ?? "operational",
          last_serviced_on: args.last_serviced_on !== undefined ? args.last_serviced_on : existing?.last_serviced_on ?? null,
        },
        { onConflict: "hostel_id,facility_id" },
      );
    },
    { invalidate: [["org", org?.id, "hostel-facilities"]], success: "Facility status updated" },
  );

  return (
    <>
      <PageHeader
        title="Facilities & Amenities"
        description={`${working ? working.name : "All branches"} · common hostel facilities, maintenance status and room amenities`}
        actions={
          isOrgWide && canManage && (
            <>
              <Button variant="outline" onClick={() => setNewDialog("amenity")}><Plus className="size-4" />Custom amenity</Button>
              <Button onClick={() => setNewDialog("facility")}><Plus className="size-4" />Custom facility</Button>
            </>
          )
        }
      />

      <Tabs defaultValue="facilities">
        <TabsList>
          <TabsTrigger value="facilities">Common facilities ({facilities.data?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="amenities">Room amenities ({amenities.data?.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="facilities" className="mt-4">
          {!working ? (
            <EmptyState icon={Sparkles} title="No branch selected" description="Create a hostel branch to configure its facilities." />
          ) : facilities.isLoading || branchFacilities.isLoading ? (
            <LoadingRows rows={5} />
          ) : facilities.error ? (
            <QueryError error={facilities.error} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>{working.name} · Facilities configuration</CardTitle>
                <CardDescription>Toggle availability and maintenance status per branch</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Facility</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Available</TableHead>
                      <TableHead>Maintenance status</TableHead>
                      <TableHead>Last serviced</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(facilities.data ?? []).map((f) => {
                      const bf = bfMap.get(f.id);
                      const available = bf?.is_available ?? false;
                      const mStatus = bf?.maintenance_status ?? "operational";
                      return (
                        <TableRow key={f.id}>
                          <TableCell className="font-medium">{f.name}</TableCell>
                          <TableCell className="capitalize text-sm text-muted-foreground">{f.category.replace(/_/g, " ")}</TableCell>
                          <TableCell>
                            <Switch
                              checked={available}
                              disabled={!canManage || upsertFacility.isPending}
                              onCheckedChange={(v) => upsertFacility.mutate({ facilityId: f.id, is_available: v })}
                            />
                          </TableCell>
                          <TableCell>
                            {canManage ? (
                              <Select
                                value={mStatus}
                                onValueChange={(v) => upsertFacility.mutate({
                                  facilityId: f.id,
                                  maintenance_status: v,
                                  last_serviced_on: v === "operational" ? new Date().toISOString().slice(0, 10) : undefined,
                                })}
                              >
                                <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="operational">Operational</SelectItem>
                                  <SelectItem value="under_maintenance">Under maintenance</SelectItem>
                                  <SelectItem value="out_of_service">Out of service</SelectItem>
                                </SelectContent>
                              </Select>
                            ) : (
                              <StatusBadge status={mStatus} />
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {bf?.last_serviced_on ? fmtDate(bf.last_serviced_on) : "—"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="amenities" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Room amenities catalogue</CardTitle>
              <CardDescription>Assign these amenities to individual rooms from Rooms & Beds.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {amenities.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> : (
                <Table>
                  <TableHeader><TableRow><TableHead>Amenity</TableHead><TableHead>Key</TableHead><TableHead>Scope</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {(amenities.data ?? []).map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="font-medium">{a.name}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{a.key}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{a.organization_id ? "Custom" : "Standard"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {newDialog && <CustomCatalogDialog kind={newDialog} onClose={() => setNewDialog(null)} />}
    </>
  );
}

function CustomCatalogDialog({ kind, onClose }: { kind: "facility" | "amenity"; onClose: () => void }) {
  const { org } = useWorkspace();
  const [name, setName] = useState("");
  const mut = useActionMutation(
    () => {
      const key = slugify(name).replace(/-/g, "_");
      if (kind === "facility") {
        return supabase.from("facilities").insert({ organization_id: org!.id, key, name: name.trim(), category: "common" });
      }
      return supabase.from("amenities").insert({ organization_id: org!.id, key, name: name.trim() });
    },
    {
      invalidate: [
        ["org", org?.id, "facilities-catalog"],
        ["org", org?.id, "amenities-catalog"],
      ],
      success: `${kind === "facility" ? "Facility" : "Amenity"} added`,
      onSuccess: onClose,
    },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add custom {kind}</DialogTitle></DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="cat-name">Name</Label>
          <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "facility" ? "e.g. Badminton Court" : "e.g. Mini Fridge"} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={name.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            <Wrench className="size-4" />Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
