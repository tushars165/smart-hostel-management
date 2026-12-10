import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { useBranch } from "@/providers/BranchProvider";

export function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const org = useOrg();
  const { hasRole } = useWorkspace();
  const [email, setEmail] = useState("");
  const [roleKey, setRoleKey] = useState("");
  const [hostelId, setHostelId] = useState("");
  const { hostels } = useBranch();
  const [link, setLink] = useState<string | null>(null);

  const roles = useQuery({
    queryKey: ["roles", "staff"],
    queryFn: async () => unwrap(await supabase.from("roles").select("key, name, scope, description").neq("scope", "self").order("rank")),
  });

  const isBranchRole = roles.data?.find((r) => r.key === roleKey)?.scope === "hostel";

  const invite = useActionMutation(
    () => supabase.rpc("create_invitation", {
      p_org: org.id, p_email: email, p_role_key: roleKey, p_hostel_id: isBranchRole ? hostelId : undefined,
    }),
    {
      success: "Invitation created",
      invalidate: [["org", org.id, "invitations"], ["org", org.id, "overview"]],
      onSuccess: (r) => setLink(`${window.location.origin}/invite/${(r as { token: string }).token}`),
    },
  );

  const isOwner = hasRole("org_owner");
  const close = (o: boolean) => {
    if (!o) { setEmail(""); setRoleKey(""); setHostelId(""); setLink(null); }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{link ? "Share the invitation link" : "Invite a staff member"}</DialogTitle>
          <DialogDescription>
            {link ? `Send this link to ${email}. It works only for that email address and expires in 7 days.`
              : "They'll join with the role you choose. You can change roles later."}
          </DialogDescription>
        </DialogHeader>

        {link ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <Input readOnly value={link} className="font-mono text-xs" />
              <Button variant="outline" size="icon" onClick={() => { navigator.clipboard.writeText(link); toast.success("Link copied"); }}>
                <Copy className="size-4" />
              </Button>
            </div>
            <p className="flex gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Automatic invitation emails are part of the notifications module (phase 8). Until then, share this link yourself. It is shown only once.
            </p>
          </div>
        ) : (
          <form id="invite-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); invite.mutate(undefined); }}>
            <div className="space-y-2">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={roleKey} onValueChange={setRoleKey}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Choose a role" /></SelectTrigger>
                <SelectContent>
                  {roles.data?.map((r) => {
                    const ownerOnly = ["org_owner", "org_admin"].includes(r.key) && !isOwner;
                    const branch = r.scope === "hostel";
                    return (
                      <SelectItem key={r.key} value={r.key} disabled={ownerOnly || (branch && hostels.length === 0)}>
                        <span>{r.name}</span>
                        {branch && <span className="ml-2 text-xs text-muted-foreground">{hostels.length ? "one branch" : "create a branch first"}</span>}
                        {ownerOnly && <span className="ml-2 text-xs text-muted-foreground">owner only</span>}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            {isBranchRole && (
              <div className="space-y-2">
                <Label>Branch</Label>
                <Select value={hostelId} onValueChange={setHostelId}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Choose the branch this role applies to" /></SelectTrigger>
                  <SelectContent>{hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">They'll only see this branch. Add more branches later from User management.</p>
              </div>
            )}
          </form>
        )}

        <DialogFooter>
          {link ? <Button onClick={() => close(false)}>Done</Button> : (
            <>
              <Button variant="outline" onClick={() => close(false)}>Cancel</Button>
              <Button type="submit" form="invite-form" disabled={!email || !roleKey || (isBranchRole && !hostelId) || invite.isPending}>
                {invite.isPending ? "Creating…" : "Create invitation"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
