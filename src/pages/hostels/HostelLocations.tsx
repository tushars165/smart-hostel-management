import { useState } from "react";
import { Link } from "react-router-dom";
import { BedDouble, Building2, ExternalLink, Mail, MapPin, Phone, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, QueryError } from "@/components/common/States";
import { hostelTypeLabel, occupancyPct, type Hostel, type OccupancyRow } from "@/lib/hostel-types";
import { useOccupancy, useOrgWide } from "@/hooks/use-hostel-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg } from "@/providers/WorkspaceProvider";
import { HostelFormDialog } from "./HostelFormDialog";

export const mapsUrl = (h: Pick<Hostel, "latitude" | "longitude" | "address_line" | "city" | "state">) =>
  h.latitude != null && h.longitude != null
    ? `https://www.google.com/maps/search/?api=1&query=${h.latitude},${h.longitude}`
    : h.city ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([h.address_line, h.city, h.state].filter(Boolean).join(", "))}` : null;

export default function HostelLocations() {
  const org = useOrg();
  const { hostels, loading } = useBranch();
  const occupancy = useOccupancy(org.id);
  const { canCreateBranch } = useOrgWide();
  const [creating, setCreating] = useState(false);
  const byId = new Map((occupancy.data ?? []).map((o) => [o.hostel_id, o]));

  const totals = (occupancy.data ?? []).reduce(
    (t, o) => ({ beds: t.beds + o.beds, occupied: t.occupied + o.occupied, available: t.available + o.available }),
    { beds: 0, occupied: 0, available: 0 });

  return (
    <>
      <PageHeader title="Hostel locations"
        description={hostels.length ? `${hostels.length} branch${hostels.length === 1 ? "" : "es"} · ${totals.occupied} of ${totals.beds} beds occupied · ${totals.available} available` : "Your hostel branches"}
        actions={canCreateBranch && <Button onClick={() => setCreating(true)}><Plus className="size-4" />Add branch</Button>} />
      {occupancy.error && <QueryError error={occupancy.error} />}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-60 rounded-xl" />)}</div>
      ) : hostels.length === 0 ? (
        <EmptyState icon={Building2} title="No branches yet"
          description={canCreateBranch ? "Add your first hostel branch to start setting up floors, rooms and beds." : "You haven't been assigned to a branch yet."}
          action={canCreateBranch && <Button onClick={() => setCreating(true)}><Plus className="size-4" />Add branch</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {hostels.map((h) => <BranchCard key={h.id} hostel={h} occ={byId.get(h.id)} />)}
        </div>
      )}
      <HostelFormDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function BranchCard({ hostel: h, occ }: { hostel: Hostel; occ?: OccupancyRow }) {
  const pct = occ ? occupancyPct(occ) : 0;
  const map = mapsUrl(h);
  return (
    <Card className="gap-0 overflow-hidden py-0 transition-shadow hover:shadow-md">
      <Link to={`/hostels/${h.id}`} className="block p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Building2 className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold">{h.name}</p>
              <p className="text-xs text-muted-foreground">
                <span className="font-mono">{h.code}</span> · {hostelTypeLabel(h.hostel_type)}
              </p>
            </div>
          </div>
          <StatusBadge status={h.status} />
        </div>

        <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
          <MapPin className="mt-0.5 size-4 shrink-0" />
          <span className="line-clamp-2">{[h.address_line, h.city, h.state, h.pin_code].filter(Boolean).join(", ") || "No address yet"}</span>
        </p>

        <div className="mt-4">
          {occ && occ.beds > 0 ? (
            <>
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="flex items-center gap-1.5 text-muted-foreground"><BedDouble className="size-4" />{occ.occupied}/{occ.beds} beds occupied</span>
                <span className="font-semibold tabular-nums">{pct}%</span>
              </div>
              <Progress value={pct} className="h-2" />
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                <Badge variant="outline" className="border-green-200 bg-green-50 text-green-700">{occ.available} available</Badge>
                {occ.reserved > 0 && <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-700">{occ.reserved} reserved</Badge>}
                {occ.unavailable > 0 && <Badge variant="outline">{occ.unavailable} out of use</Badge>}
                <Badge variant="outline">{occ.rooms} rooms</Badge>
              </div>
            </>
          ) : (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              {occ ? "No rooms set up yet." : "Room and bed figures are visible to staff with room access."}
            </p>
          )}
        </div>
      </Link>
      <div className="flex items-center gap-3 border-t bg-muted/30 px-5 py-2.5 text-xs text-muted-foreground">
        {h.contact_phone && <a href={`tel:${h.contact_phone}`} className="flex items-center gap-1 hover:text-foreground"><Phone className="size-3.5" />{h.contact_phone}</a>}
        {h.contact_email && <a href={`mailto:${h.contact_email}`} className="flex min-w-0 items-center gap-1 truncate hover:text-foreground"><Mail className="size-3.5" />{h.contact_email}</a>}
        {map && <a href={map} target="_blank" rel="noreferrer" className="ml-auto flex items-center gap-1 text-primary hover:underline">Map<ExternalLink className="size-3" /></a>}
      </div>
    </Card>
  );
}
