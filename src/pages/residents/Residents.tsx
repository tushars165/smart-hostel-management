import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate, initials } from "@/lib/format";
import { occupationLabel, type ResidentStatus } from "@/lib/resident-types";
import { RESIDENT_BUCKET } from "@/hooks/use-resident-data";
import { useBranch } from "@/providers/BranchProvider";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";

type Filter = ResidentStatus | "all";

export default function Residents() {
  const org = useOrg();
  const { can } = useWorkspace();
  const navigate = useNavigate();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const [filter, setFilter] = useState<Filter>("active");
  const [search, setSearch] = useState("");
  const hostelName = new Map(hostels.map((h) => [h.id, h.name]));
  const canRegister = can("residents.manage");

  const list = useQuery({
    queryKey: ["org", org.id, "residents", "list", scope],
    queryFn: async () => {
      let q = supabase.from("residents")
        .select(`id, resident_code, full_name, phone, email, status, hostel_id, photo_path, occupation, institution_name, joined_on, left_on,
                 bed_allocations(status, bed:beds(label, room:rooms(room_number))),
                 resident_guardians(is_primary, guardian:guardians(full_name, verification_status))`)
        .eq("organization_id", org.id);
      if (scope) q = q.eq("hostel_id", scope);
      return unwrap(await q.order("full_name"));
    },
  });

  const photoPaths = useMemo(() => (list.data ?? []).map((r) => r.photo_path).filter((p): p is string => !!p), [list.data]);
  const photos = useQuery({
    queryKey: ["signed-list", RESIDENT_BUCKET, photoPaths],
    enabled: photoPaths.length > 0,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const signed = unwrap(await supabase.storage.from(RESIDENT_BUCKET).createSignedUrls(photoPaths, 3600));
      return new Map(signed.map((s) => [s.path, s.signedUrl]));
    },
  });

  const rows = list.data ?? [];
  const count = (s: ResidentStatus) => rows.filter((r) => r.status === s).length;
  const withBed = rows.filter((r) => r.status === "active" && r.bed_allocations.some((a) => a.status === "active")).length;
  const q = search.trim().toLowerCase();
  const visible = rows.filter((r) => (filter === "all" || r.status === filter)
    && (!q || [r.full_name, r.resident_code, r.phone, r.email, r.institution_name].some((x) => x?.toLowerCase().includes(q))));
  const showBranch = !scope && hostels.length > 1;

  return (
    <>
      <PageHeader title="Residents"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · profiles, guardians, documents and agreements`}
        actions={canRegister && <Button asChild><Link to="/residents/new"><UserPlus className="size-4" />Register resident</Link></Button>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active residents" icon={Users} value={count("active")} />
        <StatCard label="With a bed" icon={Users} tone="success" value={withBed} hint={count("active") ? `${count("active") - withBed} without a bed` : undefined} />
        <StatCard label="Inactive" icon={Users} tone="warning" value={count("inactive")} />
        <StatCard label="Left" icon={Users} value={count("left")} />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="inactive">Inactive</TabsTrigger>
            <TabsTrigger value="left">Left</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input placeholder="Search name, code, phone, college" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <Card className="py-0"><CardContent className="p-0">
        {list.error ? <div className="p-4"><QueryError error={list.error} /></div> : list.isLoading ? <div className="p-4"><LoadingRows /></div> :
          visible.length === 0 ? (
            <div className="p-4"><EmptyState icon={Users} title={rows.length ? "No residents match" : "No residents yet"}
              description={rows.length ? "Try another filter or search." : "Register your first resident to start tracking stays."}
              action={!rows.length && canRegister && <Button asChild><Link to="/residents/new"><Plus className="size-4" />Register resident</Link></Button>} /></div>
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Resident</TableHead>{showBranch && <TableHead>Branch</TableHead>}
                <TableHead>Room / bed</TableHead><TableHead>Phone</TableHead><TableHead>College / company</TableHead>
                <TableHead>Guardian</TableHead><TableHead>Joined</TableHead><TableHead>Status</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {visible.map((r) => {
                  const bed = r.bed_allocations.find((a) => a.status === "active")?.bed;
                  const g = r.resident_guardians.find((x) => x.is_primary)?.guardian ?? r.resident_guardians[0]?.guardian;
                  return (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(`/residents/${r.id}`)}>
                      <TableCell className="pl-4">
                        <div className="flex items-center gap-3">
                          <Avatar className="size-9">
                            {r.photo_path && photos.data?.get(r.photo_path) && <AvatarImage src={photos.data.get(r.photo_path)!} alt="" className="object-cover" />}
                            <AvatarFallback className="text-xs">{initials(r.full_name)}</AvatarFallback>
                          </Avatar>
                          <div>
                            <Link to={`/residents/${r.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.full_name}</Link>
                            <div className="font-mono text-xs text-muted-foreground">{r.resident_code}</div>
                          </div>
                        </div>
                      </TableCell>
                      {showBranch && <TableCell className="text-sm">{hostelName.get(r.hostel_id)}</TableCell>}
                      <TableCell className="text-sm">{bed ? `Room ${bed.room?.room_number} · Bed ${bed.label}` : <span className="text-muted-foreground">No bed</span>}</TableCell>
                      <TableCell className="text-sm">{r.phone ?? "—"}</TableCell>
                      <TableCell className="text-sm">
                        {r.institution_name ?? "—"}
                        {r.occupation && <div className="text-xs text-muted-foreground">{occupationLabel(r.occupation)}</div>}
                      </TableCell>
                      <TableCell className="text-sm">
                        {g ? <>{g.full_name}{g.verification_status !== "verified" && <Badge variant="outline" className="ml-1.5 border-orange-200 bg-orange-50 text-[10px] text-orange-700">Unverified</Badge>}</> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{fmtDate(r.status === "left" ? r.left_on : r.joined_on)}</TableCell>
                      <TableCell><StatusBadge status={r.status} /></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
      </CardContent></Card>
    </>
  );
}
