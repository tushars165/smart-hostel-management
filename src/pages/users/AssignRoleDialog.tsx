import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBranch } from "@/providers/BranchProvider";

interface RoleOption { key: string; name: string; scope: string }

/** Pick a role and, for branch roles, the branch it applies to. */
export function AssignRoleDialog({ member, roles, held, onOpenChange, onAssign, pending }: {
  member: { id: string; name: string } | null;
  roles: RoleOption[];
  /** "roleKey:hostelId" pairs the member already holds */
  held: Set<string>;
  onOpenChange: (o: boolean) => void;
  onAssign: (roleKey: string, hostelId: string | null) => void;
  pending: boolean;
}) {
  const { hostels } = useBranch();
  const [roleKey, setRoleKey] = useState("");
  const [hostelId, setHostelId] = useState("");
  useEffect(() => { if (member) { setRoleKey(""); setHostelId(""); } }, [member]);
  const role = roles.find((r) => r.key === roleKey);
  const branch = role?.scope === "hostel";
  const duplicate = !!role && held.has(`${role.key}:${branch ? hostelId : ""}`);

  return (
    <Dialog open={!!member} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a role</DialogTitle>
          <DialogDescription>{member?.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Role</Label>
            <Select value={roleKey} onValueChange={(v) => { setRoleKey(v); setHostelId(""); }}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Choose a role" /></SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.key} value={r.key} disabled={(r.scope === "hostel" && hostels.length === 0) || (r.scope !== "hostel" && held.has(`${r.key}:`))}>
                    {r.name}<span className="ml-2 text-xs text-muted-foreground">{r.scope === "hostel" ? "one branch" : "whole organization"}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {branch && (
            <div className="space-y-2">
              <Label>Branch</Label>
              <Select value={hostelId} onValueChange={setHostelId}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
                <SelectContent>
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id} disabled={held.has(`${roleKey}:${h.id}`)}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {duplicate && <p className="text-sm text-destructive">They already have this role{branch ? " in that branch" : ""}.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!role || (branch && !hostelId) || duplicate || pending} onClick={() => onAssign(roleKey, branch ? hostelId : null)}>
            {pending ? "Assigning…" : "Assign role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
