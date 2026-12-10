import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BedDouble, Building2, ExternalLink, Layers, Pencil, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "@/components/common/StatusBadge";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/States";
import { PhotoGallery } from "@/components/common/PhotoGallery";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { hostelTypeLabel, occupancyPct } from "@/lib/hostel-types";
import { useBranchCan, useFloors, useOccupancy } from "@/hooks/use-hostel-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { HostelFormDialog } from "./HostelFormDialog";
import { mapsUrl } from "./HostelLocations";
import { HostelContacts, HostelFacilities, HostelHours, HostelPolicies } from "./HostelSections";

export default function HostelDetail() {
  const { id } = useParams();
  const org = useOrg();
  const { can } = useWorkspace();
  const { hostels, loading } = useBranch();
  const occupancy = useOccupancy(org.id);
  const floors = useFloors(org.id, id);
  const [editing, setEditing] = useState(false);

  const hostel = hostels.find((h) => h.id === id);
  const canManage = useBranchCan(id)("hostels.manage");

  const staff = useQuery({
    queryKey: ["org", org.id, "branch-staff", id],
    enabled: !!id && can("members.view"),
    queryFn: async () =>
      unwrap(await supabase.from("member_roles")
        .select("id, role:roles(name, rank), member:organization_members(status, profile:profiles(full_name, email))")
        .eq("hostel_id", id!)),
  });

  if (loading) return <Skeleton className="h-96 rounded-xl" />;
  if (!hostel) {
    return <EmptyState icon={Building2} title="Branch not found" description="It may have been deleted, or you don't have access to it."
      action={<Button variant="outline" asChild><Link to="/hostels">Back to branches</Link></Button>} />;
  }
  const occ = occupancy.data?.find((o) => o.hostel_id === hostel.id);
  const map = mapsUrl(hostel);

  return (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" asChild>
        <Link to="/hostels"><ArrowLeft className="size-4" />All branches</Link>
      </Button>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Building2 className="size-6" /></div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{hostel.name}</h1>
              <StatusBadge status={hostel.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{hostel.code}</span> · {hostelTypeLabel(hostel.hostel_type)}
              {hostel.city && ` · ${hostel.city}`}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {can("rooms.view") && <Button variant="outline" asChild><Link to="/rooms"><BedDouble className="size-4" />Rooms & beds</Link></Button>}
          {canManage && <Button onClick={() => setEditing(true)}><Pencil className="size-4" />Edit details</Button>}
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Floors" icon={Layers} value={floors.data?.length ?? 0} />
        <StatCard label="Rooms" icon={Building2} value={occ?.rooms ?? 0} />
        <StatCard label="Beds occupied" icon={BedDouble} value={occ ? `${occ.occupied}/${occ.beds}` : "—"}
          hint={occ && occ.beds ? `${occupancyPct(occ)}% occupancy` : undefined} />
        <StatCard label="Available beds" icon={BedDouble} tone="success" value={occ?.available ?? 0}
          hint={occ?.reserved ? `${occ.reserved} reserved` : undefined} />
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="contacts">Contacts</TabsTrigger>
          <TabsTrigger value="hours">Operating hours</TabsTrigger>
          <TabsTrigger value="facilities">Facilities</TabsTrigger>
          <TabsTrigger value="policies">Policies</TabsTrigger>
          <TabsTrigger value="photos">Photos</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Branch details</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                <Detail label="Address" value={[hostel.address_line, hostel.city, hostel.state, hostel.pin_code].filter(Boolean).join(", ")} />
                <Detail label="Coordinates" value={hostel.latitude != null ? (
                  <span className="flex items-center gap-2">{hostel.latitude}, {hostel.longitude}
                    {map && <a href={map} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Open map<ExternalLink className="size-3" /></a>}
                  </span>) : null} />
                <Detail label="Contact number" value={hostel.contact_phone} />
                <Detail label="Email" value={hostel.contact_email} />
                <Detail label="Total floors" value={hostel.total_floors?.toString()} />
                <Detail label="Country" value={hostel.country} />
                <div className="sm:col-span-2"><Detail label="Description" value={hostel.description} /></div>
              </dl>
            </CardContent>
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Occupancy</CardTitle></CardHeader>
              <CardContent>
                {occ && occ.beds > 0 ? (
                  <>
                    <div className="mb-2 flex items-baseline justify-between">
                      <span className="text-3xl font-semibold tabular-nums">{occupancyPct(occ)}%</span>
                      <span className="text-sm text-muted-foreground">{occ.occupied} of {occ.beds} beds</span>
                    </div>
                    <Progress value={occupancyPct(occ)} className="h-2" />
                  </>
                ) : <p className="text-sm text-muted-foreground">No beds set up yet.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Users className="size-4" />Branch staff</CardTitle>
                <CardDescription>Wardens, guards and others assigned to this branch</CardDescription>
              </CardHeader>
              <CardContent>
                {!can("members.view") ? <p className="text-sm text-muted-foreground">Visible to people who manage staff.</p> :
                  staff.isLoading ? <Skeleton className="h-16" /> : (staff.data ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No one is assigned yet. Assign branch roles in <Link to="/users" className="text-primary hover:underline">User management</Link>.</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {[...staff.data!].sort((a, b) => (a.role?.rank ?? 0) - (b.role?.rank ?? 0)).map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{s.member?.profile?.full_name || s.member?.profile?.email}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{s.role?.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="contacts"><HostelContacts hostel={hostel} canManage={canManage} /></TabsContent>
        <TabsContent value="hours"><HostelHours hostel={hostel} canManage={canManage} /></TabsContent>
        <TabsContent value="facilities"><HostelFacilities hostel={hostel} canManage={canManage} /></TabsContent>
        <TabsContent value="policies"><HostelPolicies hostel={hostel} canManage={canManage} /></TabsContent>
        <TabsContent value="photos">
          <Card><CardContent className="pt-6">
            <PhotoGallery orgId={org.id} hostelId={hostel.id} kind="hostels" entityId={hostel.id} canManage={canManage} />
          </CardContent></Card>
        </TabsContent>
      </Tabs>
      <HostelFormDialog open={editing} onOpenChange={setEditing} hostel={hostel} />
    </>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}
