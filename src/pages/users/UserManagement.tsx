import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { MailPlus, MoreHorizontal, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate, initials } from "@/lib/format";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { InviteDialog } from "./InviteDialog";
import { AssignRoleDialog } from "./AssignRoleDialog";
import { useBranch } from "@/providers/BranchProvider";

export default function UserManagement() {
  const org = useOrg();
  const { can, hasRole, context } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const inviteOpen = params.get("invite") === "1";
  const setInviteOpen = (o: boolean) => setParams(o ? { invite: "1" } : {});
  const canManage = can("members.manage");
  const isOwner = hasRole("org_owner");
  const { hostels } = useBranch();
  const branchName = (id: string | null) => (id ? hostels.find((h) => h.id === id)?.name ?? "branch" : null);
  const [assigning, setAssigning] = useState<{ id: string; name: string; held: Set<string> } | null>(null);

  const members = useQuery({
    queryKey: ["org", org.id, "members"],
    queryFn: async () =>
      unwrap(await supabase.from("organization_members")
        .select("id, user_id, status, joined_at, profile:profiles(full_name, email, phone), member_roles(id, hostel_id, role:roles(key, name, scope, rank))")
        .eq("organization_id", org.id).order("joined_at")),
  });
  const invitations = useQuery({
    queryKey: ["org", org.id, "invitations"],
    enabled: canManage,
    queryFn: async () =>
      unwrap(await supabase.from("organization_invitations")
        .select("id, email, status, expires_at, created_at, role:roles(name)")
        .eq("organization_id", org.id).eq("status", "pending").order("created_at", { ascending: false })),
  });
  const roles = useQuery({
    queryKey: ["roles", "staff"],
    queryFn: async () => unwrap(await supabase.from("roles").select("key, name, scope, description").neq("scope", "self").order("rank")),
  });

  const keys = [["org", org.id, "members"], ["org", org.id, "overview"], ["my-context"]];
  const assign = useActionMutation(
    (a: { memberId: string; roleKey: string; hostelId: string | null }) =>
      supabase.rpc("assign_member_role", { p_member_id: a.memberId, p_role_key: a.roleKey, p_hostel_id: a.hostelId ?? undefined }),
    { success: "Role assigned", invalidate: keys, onSuccess: () => setAssigning(null) },
  );
  const revoke = useActionMutation(
    (id: string) => supabase.rpc("revoke_member_role", { p_member_role_id: id }),
    { success: "Role removed", invalidate: keys },
  );
  const setStatus = useActionMutation(
    (a: { memberId: string; status: "active" | "disabled" }) => supabase.rpc("set_member_status", { p_member_id: a.memberId, p_status: a.status }),
    { success: "Member updated", invalidate: keys },
  );
  const revokeInvite = useActionMutation(
    (id: string) => supabase.rpc("revoke_invitation", { p_invitation_id: id }),
    { success: "Invitation revoked", invalidate: [["org", org.id, "invitations"], ["org", org.id, "overview"]] },
  );

  const q = search.trim().toLowerCase();
  const rows = (members.data ?? []).filter((m) =>
    !q || m.profile?.full_name?.toLowerCase().includes(q) || m.profile?.email?.toLowerCase().includes(q));
  const grantable = (key: string, scope: string) => scope !== "self" && (isOwner || !["org_owner", "org_admin"].includes(key));

  return (
    <>
      <PageHeader title="User management" description="Staff accounts and the roles they hold in this organization."
        actions={canManage && <Button onClick={() => setInviteOpen(true)}><MailPlus className="size-4" />Invite staff</Button>} />

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4">
          <CardTitle>Members</CardTitle>
          <div className="relative w-full max-w-xs">
            <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input placeholder="Search name or email" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {members.error ? <QueryError error={members.error} /> : members.isLoading ? <LoadingRows /> : rows.length === 0 ? (
            <EmptyState title="No members found" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Member</TableHead><TableHead>Roles</TableHead><TableHead>Status</TableHead><TableHead>Joined</TableHead><TableHead className="w-10" /></TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => {
                  const isSelf = m.user_id === context?.user_id;
                  const memberRoles = [...m.member_roles].sort((a, b) => (a.role?.rank ?? 0) - (b.role?.rank ?? 0));
                  const held = new Set(memberRoles.map((r) => r.role?.key));
                  const isPrivileged = held.has("org_owner") || held.has("org_admin");
                  return (
                    <TableRow key={m.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="size-8"><AvatarFallback className="text-xs">{initials(m.profile?.full_name, m.profile?.email ?? "?")}</AvatarFallback></Avatar>
                          <div>
                            <div className="font-medium">{m.profile?.full_name || "—"} {isSelf && <span className="text-xs text-muted-foreground">(you)</span>}</div>
                            <div className="text-xs text-muted-foreground">{m.profile?.email}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {memberRoles.map((mr) => (
                            <Badge key={mr.id} variant="secondary" className="gap-1">
                              {mr.role?.name}{mr.hostel_id && <span className="font-normal text-muted-foreground">· {branchName(mr.hostel_id)}</span>}
                              {canManage && !isSelf && mr.role && grantable(mr.role.key, mr.role.scope) && (
                                <ConfirmDialog title="Remove role?" destructive confirmLabel="Remove"
                                  description={`${m.profile?.full_name || m.profile?.email} will lose the ${mr.role.name} role.`}
                                  onConfirm={() => revoke.mutate(mr.id)}
                                  trigger={<button aria-label={`Remove ${mr.role.name}`} className="rounded hover:text-destructive"><X className="size-3" /></button>} />
                              )}
                            </Badge>
                          ))}
                          {memberRoles.length === 0 && <span className="text-xs text-muted-foreground">No roles</span>}
                        </div>
                      </TableCell>
                      <TableCell><StatusBadge status={m.status} /></TableCell>
                      <TableCell className="text-sm text-muted-foreground">{fmtDate(m.joined_at)}</TableCell>
                      <TableCell>
                        {canManage && !isSelf && (!isPrivileged || isOwner) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Member actions"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Actions</DropdownMenuLabel>
                              {m.status === "active" && (
                                <DropdownMenuItem onClick={() => setAssigning({
                                  id: m.id, name: m.profile?.full_name || m.profile?.email || "Member",
                                  held: new Set(memberRoles.map((r) => `${r.role?.key}:${r.hostel_id ?? ""}`)),
                                })}><Plus className="size-4" />Add role…</DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              {m.status === "active" ? (
                                <DropdownMenuItem className="text-destructive" onClick={() => setStatus.mutate({ memberId: m.id, status: "disabled" })}>Disable access</DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem onClick={() => setStatus.mutate({ memberId: m.id, status: "active" })}>Re-enable access</DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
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

      <AssignRoleDialog member={assigning} held={assigning?.held ?? new Set()} pending={assign.isPending}
        roles={(roles.data ?? []).filter((r) => grantable(r.key, r.scope))}
        onOpenChange={(o) => !o && setAssigning(null)}
        onAssign={(roleKey, hostelId) => assigning && assign.mutate({ memberId: assigning.id, roleKey, hostelId })} />

      {canManage && (
        <Card className="mt-6">
          <CardHeader><CardTitle>Pending invitations</CardTitle></CardHeader>
          <CardContent>
            {invitations.isLoading ? <LoadingRows rows={2} /> : (invitations.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No pending invitations.</p>
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Sent</TableHead><TableHead>Expires</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {invitations.data!.map((i) => {
                    const expired = new Date(i.expires_at) <= new Date();
                    return (
                      <TableRow key={i.id}>
                        <TableCell>{i.email}</TableCell>
                        <TableCell>{i.role?.name}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{fmtDate(i.created_at)}</TableCell>
                        <TableCell>{expired ? <StatusBadge status="expired" /> : <span className="text-sm text-muted-foreground">{fmtDate(i.expires_at)}</span>}</TableCell>
                        <TableCell className="text-right">
                          <ConfirmDialog title="Revoke invitation?" destructive confirmLabel="Revoke"
                            description={`The link sent to ${i.email} will stop working.`} onConfirm={() => revokeInvite.mutate(i.id)}
                            trigger={<Button variant="ghost" size="sm">Revoke</Button>} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {canManage && <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />}
    </>
  );
}
