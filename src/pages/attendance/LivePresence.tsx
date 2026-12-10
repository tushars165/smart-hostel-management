import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, AlertTriangle, CheckCircle2, LogIn, LogOut, Radio, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAttendanceRealtime, useAttendanceResidents, usePresenceList } from "@/hooks/use-attendance-data";
import { useSignedUrl } from "@/hooks/use-resident-data";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime, fromNow, initials } from "@/lib/format";
import type { PresenceStatus } from "@/lib/attendance-types";
import { CorrectPresenceDialog } from "./AttendanceDialogs";

export default function LivePresence() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  useAttendanceRealtime(org?.id);

  const presence = usePresenceList(scope);
  const residents = useAttendanceResidents(scope);

  const [tab, setTab] = useState<"all" | "inside" | "outside" | "overdue">("all");
  const [search, setSearch] = useState("");
  const [correcting, setCorrecting] = useState<{ id: string; name: string; status: PresenceStatus } | null>(null);

  const canRecord = can("attendance.record");
  const canCorrect = can("leave.approve") || can("residents.manage");

  const quickToggle = useActionMutation(
    (args: { residentId: string; event: "check_in" | "check_out" }) =>
      supabase.rpc("record_attendance", {
        p_org: org!.id,
        p_resident_id: args.residentId,
        p_event_type: args.event,
        p_method: "manual",
      }),
    {
      invalidate: [
        ["org", org?.id, "attendance"],
        ["org", org?.id, "attendance-summary"],
        ["org", org?.id, "presence"],
        ["org", org?.id, "leave"],
        ["org", org?.id, "outpasses"],
        ["org", org?.id, "exceptions"],
      ],
      success: "Movement logged",
    },
  );

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);

  const rows = useMemo(() => {
    const now = Date.now();
    return (presence.data ?? [])
      .map((p) => {
        const r = residentMap.get(p.resident_id);
        const isOverdue = p.status === "outside" && !!p.expected_return_at && new Date(p.expected_return_at).getTime() < now;
        return { p, r, isOverdue };
      })
      .filter((x) => x.r && x.r.status === "active");
  }, [presence.data, residentMap]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      inside: rows.filter((x) => x.p.status === "inside").length,
      outside: rows.filter((x) => x.p.status === "outside").length,
      overdue: rows.filter((x) => x.isOverdue).length,
    }),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ p, r, isOverdue }) => {
      if (tab === "inside" && p.status !== "inside") return false;
      if (tab === "outside" && p.status !== "outside") return false;
      if (tab === "overdue" && !isOverdue) return false;
      if (q) {
        const hay = `${r!.full_name} ${r!.resident_code} ${r!.room ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, tab, search]);

  return (
    <>
      <PageHeader
        title="Live Inside / Outside"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · real-time resident headcount`}
        actions={
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">
              <Radio className="size-3.5 animate-pulse" />Realtime
            </span>
            <Button variant="outline" asChild><Link to="/attendance">Gate & QR scanner</Link></Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active residents" icon={Activity} value={counts.all} />
        <StatCard label="Inside hostel" icon={CheckCircle2} tone="success" value={counts.inside} />
        <StatCard label="Outside hostel" icon={LogOut} tone="warning" value={counts.outside} />
        <StatCard label="Overdue return" icon={AlertTriangle} tone={counts.overdue ? "danger" : "default"} value={counts.overdue} />
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
            <TabsTrigger value="inside">Inside ({counts.inside})</TabsTrigger>
            <TabsTrigger value="outside">Outside ({counts.outside})</TabsTrigger>
            <TabsTrigger value="overdue">Overdue ({counts.overdue})</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          className="max-w-xs bg-white"
          placeholder="Search name, code, or room…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Card className="mt-4">
        <CardContent className="p-0">
          {presence.isLoading || residents.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
            presence.error ? <div className="p-6"><QueryError error={presence.error} /></div> :
            filtered.length === 0 ? <EmptyState icon={Activity} title="No residents match" description="Try switching filters or clearing the search box." /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Resident</TableHead>
                  <TableHead>Branch & Room</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last movement</TableHead>
                  <TableHead>Expected return</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map(({ p, r, isOverdue }) => (
                  <TableRow key={p.resident_id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <SmallAvatar path={r!.photo_path} name={r!.full_name} />
                        <div>
                          <Link to={`/residents/${r!.id}`} className="font-medium hover:underline">{r!.full_name}</Link>
                          <p className="font-mono text-xs text-muted-foreground">{r!.resident_code}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      <p>{hostelMap.get(p.hostel_id) ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">{r!.room ?? "No active bed"}</p>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={p.status} />
                        {isOverdue && <StatusBadge status="overdue_return" />}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {p.last_event_at ? (
                        <>
                          <span className="capitalize">{p.last_event_type?.replace(/_/g, " ")}</span> · {fromNow(p.last_event_at)}
                        </>
                      ) : "No events yet"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {p.expected_return_at ? fmtDateTime(p.expected_return_at) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1.5">
                        {canRecord && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={quickToggle.isPending}
                            onClick={() => quickToggle.mutate({ residentId: p.resident_id, event: p.status === "inside" ? "check_out" : "check_in" })}
                          >
                            {p.status === "inside" ? <><LogOut className="size-3.5" />Check out</> : <><LogIn className="size-3.5" />Check in</>}
                          </Button>
                        )}
                        {canCorrect && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="Correct presence"
                            onClick={() => setCorrecting({ id: p.resident_id, name: r!.full_name, status: p.status })}
                          >
                            <Wrench className="size-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {correcting && (
        <CorrectPresenceDialog
          open={!!correcting}
          onOpenChange={(o) => !o && setCorrecting(null)}
          residentId={correcting.id}
          residentName={correcting.name}
          currentStatus={correcting.status}
        />
      )}
    </>
  );
}

function SmallAvatar({ path, name }: { path: string | null; name: string }) {
  const url = useSignedUrl(path);
  return (
    <Avatar className="size-9">
      {url.data && <AvatarImage src={url.data} alt="" className="object-cover" />}
      <AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
    </Avatar>
  );
}
