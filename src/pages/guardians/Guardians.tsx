import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgeCheck, MoreHorizontal, Pencil, Search, Send, ShieldQuestion, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { PHONE_RE, VERIFICATION, type Guardian, type VerificationStatus } from "@/lib/resident-types";
import { PortalInviteDialog, VerifyGuardianDialog } from "@/pages/residents/ResidentDialogs";
import { useOrg } from "@/providers/WorkspaceProvider";

export default function Guardians() {
  const org = useOrg();
  const [filter, setFilter] = useState<VerificationStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [verify, setVerify] = useState<Guardian | null>(null);
  const [edit, setEdit] = useState<Guardian | null>(null);
  const [invite, setInvite] = useState<{ kind: "guardian"; id: string; name: string; email: string | null } | null>(null);

  const list = useQuery({
    queryKey: ["org", org.id, "guardians", "list"],
    queryFn: async () => unwrap(await supabase.from("guardians")
      .select("*, resident_guardians(relationship, is_primary, resident:residents(id, full_name, resident_code, status))")
      .eq("organization_id", org.id).order("full_name")),
  });

  const rows = list.data ?? [];
  const count = (s: VerificationStatus) => rows.filter((g) => g.verification_status === s).length;
  const q = search.trim().toLowerCase();
  const visible = rows.filter((g) => (filter === "all" || g.verification_status === filter)
    && (!q || [g.full_name, g.phone, g.email, ...g.resident_guardians.map((l) => l.resident?.full_name)].some((x) => x?.toLowerCase().includes(q))));

  return (
    <>
      <PageHeader title="Guardians" description="Parents and guardians linked to residents. Verify a guardian before they can see room details or approve leave." />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Verified" icon={BadgeCheck} tone="success" value={count("verified")} />
        <StatCard label="Waiting for verification" icon={ShieldQuestion} tone={count("unverified") ? "warning" : "default"} value={count("unverified")} />
        <StatCard label="With portal access" icon={UsersRound} value={rows.filter((g) => g.user_id).length} />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as VerificationStatus | "all")}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="unverified">Not verified</TabsTrigger>
            <TabsTrigger value="verified">Verified</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input placeholder="Search guardian or resident" className="bg-white pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <Card className="py-0"><CardContent className="p-0">
        {list.error ? <div className="p-4"><QueryError error={list.error} /></div> : list.isLoading ? <div className="p-4"><LoadingRows /></div> :
          visible.length === 0 ? (
            <div className="p-4"><EmptyState icon={UsersRound} title={rows.length ? "No guardians match" : "No guardians yet"}
              description={rows.length ? undefined : "Guardians are added while registering a resident or from a resident's profile."} /></div>
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Guardian</TableHead><TableHead>Phone</TableHead><TableHead>Residents</TableHead>
                <TableHead>Verification</TableHead><TableHead>Portal</TableHead><TableHead className="w-10" />
              </TableRow></TableHeader>
              <TableBody>
                {visible.map((g) => {
                  const v = VERIFICATION[g.verification_status];
                  return (
                    <TableRow key={g.id}>
                      <TableCell className="pl-4"><div className="font-medium">{g.full_name}</div>{g.email && <div className="text-xs text-muted-foreground">{g.email}</div>}</TableCell>
                      <TableCell className="text-sm">{g.phone}</TableCell>
                      <TableCell className="text-sm">
                        <div className="flex flex-wrap gap-1.5">
                          {g.resident_guardians.filter((l) => l.resident).map((l) => (
                            <Link key={l.resident!.id} to={`/residents/${l.resident!.id}`} className="rounded-md border px-1.5 py-0.5 text-xs hover:bg-muted">
                              {l.resident!.full_name} <span className="text-muted-foreground">· {l.relationship}</span>
                            </Link>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={v.className}>{v.label}</Badge>
                        {g.verified_at && g.verification_status !== "unverified" && <div className="mt-1 text-xs text-muted-foreground">{fmtDate(g.verified_at)}</div>}
                      </TableCell>
                      <TableCell className="text-sm">{g.user_id ? "Linked" : <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label="Guardian actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setVerify(g)}><BadgeCheck className="size-4" />Verification</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setEdit(g)}><Pencil className="size-4" />Edit details</DropdownMenuItem>
                            {!g.user_id && g.verification_status !== "rejected" && <DropdownMenuItem onSelect={() => setInvite({ kind: "guardian", id: g.id, name: g.full_name, email: g.email })}><Send className="size-4" />Invite to portal</DropdownMenuItem>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
      </CardContent></Card>

      <VerifyGuardianDialog open={!!verify} onOpenChange={(o) => !o && setVerify(null)} orgId={org.id} guardian={verify} />
      <PortalInviteDialog open={!!invite} onOpenChange={(o) => !o && setInvite(null)} orgId={org.id} target={invite} />
      <EditGuardianDialog guardian={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function EditGuardianDialog({ guardian, onClose }: { guardian: Guardian | null; onClose: () => void }) {
  const org = useOrg();
  const qc = useQueryClient();
  const [g, setG] = useState({ full_name: "", phone: "", email: "", address: "", occupation: "" });
  useEffect(() => {
    if (guardian) setG({ full_name: guardian.full_name, phone: guardian.phone, email: guardian.email ?? "", address: guardian.address ?? "", occupation: guardian.occupation ?? "" });
  }, [guardian]);
  if (!guardian) return null;
  const resets = guardian.verification_status === "verified" && (g.phone.trim() !== guardian.phone || (g.email.trim().toLowerCase() || null) !== guardian.email);

  async function save() {
    if (g.full_name.trim().length < 2 || !PHONE_RE.test(g.phone.trim())) return toast.error("Enter a name and a valid phone number");
    const { error } = await supabase.rpc("save_guardian", {
      p_org: org.id, p_guardian_id: guardian!.id, p_full_name: g.full_name, p_phone: g.phone,
      p_email: g.email || undefined, p_address: g.address || undefined, p_occupation: g.occupation || undefined,
    });
    if (error) return toast.error(errorMessage(error));
    toast.success("Guardian updated");
    qc.invalidateQueries({ queryKey: ["org", org.id] });
    onClose();
  }

  const field = (k: keyof typeof g, label: string, type = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={`g-${k}`}>{label}</Label>
      <Input id={`g-${k}`} type={type} value={g[k]} onChange={(e) => setG({ ...g, [k]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Edit guardian</DialogTitle><DialogDescription>{guardian.full_name}</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("full_name", "Full name")}{field("phone", "Phone")}{field("email", "Email", "email")}{field("occupation", "Occupation")}
          <div className="sm:col-span-2">{field("address", "Address")}</div>
        </div>
        {resets && <p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800">Changing the phone or email removes the verification until it's checked again.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
