import { useMemo, useState } from "react";
import { CheckCircle2, Pencil, Plus, ScrollText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useHostelRules, useRuleAcknowledgements } from "@/hooks/use-compliance-data";
import { useMoney } from "@/hooks/use-finance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDate } from "@/lib/format";
import {
  RULE_CATEGORIES, SEVERITIES, ruleCategoryLabel,
  type HostelRule, type RuleCategory, type ViolationSeverity,
} from "@/lib/compliance-types";

export default function HostelRules() {
  const { org, can, hasRole } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const money = useMoney();

  const rules = useHostelRules(scope);
  const acks = useRuleAcknowledgements(scope);

  const canManage = can("rules.manage");
  const isOrgWide = hasRole("org_owner", "org_admin");

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<HostelRule | null | undefined>(undefined);

  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);
  const ackCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of acks.data ?? []) m.set(a.rule_id, (m.get(a.rule_id) ?? 0) + 1);
    return m;
  }, [acks.data]);

  const toggleRule = useActionMutation(
    (args: { id: string; active: boolean }) =>
      supabase.from("hostel_rules").update({ is_active: args.active }).eq("id", args.id),
    { invalidate: [["org", org?.id, "rules"]], success: "Rule updated" },
  );

  const deleteRule = useActionMutation(
    (id: string) => supabase.from("hostel_rules").delete().eq("id", id),
    { invalidate: [["org", org?.id, "rules"]], success: "Rule removed" },
  );

  const list = rules.data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (categoryFilter !== "all" && r.category !== categoryFilter) return false;
      if (q && !`${r.title} ${r.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [list, categoryFilter, search]);

  const activeCount = list.filter((r) => r.is_active).length;
  const ackRequired = list.filter((r) => r.is_active && r.requires_acknowledgement).length;

  return (
    <>
      <PageHeader
        title="Hostel Rules"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · branch policies, effective dates and resident acknowledgements`}
        actions={canManage && <Button onClick={() => setEditing(null)}><Plus className="size-4" />New rule</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active rules" icon={ScrollText} value={activeCount} />
        <StatCard label="Requires acknowledgement" icon={CheckCircle2} tone="success" value={ackRequired} />
        <StatCard label="Total acknowledgements" icon={CheckCircle2} value={acks.data?.length ?? 0} />
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Input className="max-w-xs bg-white" placeholder="Search rules…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-52 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {RULE_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <Card className="mt-4">
        <CardContent className="p-0">
          {rules.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
            rules.error ? <div className="p-6"><QueryError error={rules.error} /></div> :
            filtered.length === 0 ? <EmptyState icon={ScrollText} title="No hostel rules yet" description="Create rules for curfew, visitors, smoking, cleanliness and more." /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Rule</TableHead>
                  <TableHead>Category & Scope</TableHead>
                  <TableHead>Severity & Fine</TableHead>
                  <TableHead>Effective</TableHead>
                  <TableHead>Acks</TableHead>
                  <TableHead>Active</TableHead>
                  {canManage && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-md">
                      <p className="font-medium">{r.title}</p>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{r.description}</p>
                    </TableCell>
                    <TableCell className="text-sm">
                      <p>{ruleCategoryLabel(r.category)}</p>
                      <p className="text-xs text-muted-foreground">{r.hostel_id ? hostelMap.get(r.hostel_id) ?? "Branch" : "All branches"}</p>
                    </TableCell>
                    <TableCell className="space-y-1">
                      <StatusBadge status={r.severity} />
                      {Number(r.default_fine_amount) > 0 && (
                        <p className="text-xs text-muted-foreground">Default fine {money(Number(r.default_fine_amount))}</p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <p>From {fmtDate(r.effective_from)}</p>
                      {r.effective_until && <p>Until {fmtDate(r.effective_until)}</p>}
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.requires_acknowledgement ? ackCounts.get(r.id) ?? 0 : <span className="text-xs text-muted-foreground">Optional</span>}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={r.is_active}
                        disabled={!canManage || toggleRule.isPending}
                        onCheckedChange={(v) => toggleRule.mutate({ id: r.id, active: v })}
                      />
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <div className="inline-flex gap-1">
                          <Button size="icon" variant="ghost" aria-label="Edit rule" onClick={() => setEditing(r)}>
                            <Pencil className="size-4" />
                          </Button>
                          <ConfirmDialog
                            title="Delete this rule?"
                            description={r.title}
                            destructive
                            confirmLabel="Delete"
                            onConfirm={() => deleteRule.mutate(r.id)}
                            trigger={
                              <Button size="icon" variant="ghost" aria-label="Delete rule">
                                <Trash2 className="size-4 text-destructive" />
                              </Button>
                            }
                          />
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {editing !== undefined && (
        <RuleFormDialog
          rule={editing}
          isOrgWide={isOrgWide}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}

function RuleFormDialog({
  rule,
  isOrgWide,
  onClose,
}: {
  rule: HostelRule | null;
  isOrgWide: boolean;
  onClose: () => void;
}) {
  const { org } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const [branchId, setBranchId] = useState<string>(rule?.hostel_id ?? (isOrgWide ? "org" : hostel?.id ?? hostels[0]?.id ?? ""));
  const [category, setCategory] = useState<RuleCategory>(rule?.category ?? "curfew");
  const [title, setTitle] = useState(rule?.title ?? "");
  const [description, setDescription] = useState(rule?.description ?? "");
  const [severity, setSeverity] = useState<ViolationSeverity>(rule?.severity ?? "moderate");
  const [fine, setFine] = useState(String(rule?.default_fine_amount ?? 0));
  const [effectiveFrom, setEffectiveFrom] = useState(rule?.effective_from ?? new Date().toISOString().slice(0, 10));
  const [effectiveUntil, setEffectiveUntil] = useState(rule?.effective_until ?? "");
  const [requiresAck, setRequiresAck] = useState(rule?.requires_acknowledgement ?? true);

  const resolvedHostelId = branchId === "org" ? null : branchId || hostels[0]?.id || null;

  const mut = useActionMutation(
    () => {
      const payload = {
        hostel_id: resolvedHostelId,
        category,
        title: title.trim(),
        description: description.trim(),
        severity,
        default_fine_amount: Math.max(0, Number(fine) || 0),
        requires_acknowledgement: requiresAck,
        effective_from: effectiveFrom,
        effective_until: effectiveUntil || null,
      };
      if (rule) return supabase.from("hostel_rules").update(payload).eq("id", rule.id);
      return supabase.from("hostel_rules").insert({ ...payload, organization_id: org!.id });
    },
    {
      invalidate: [["org", org?.id, "rules"]],
      success: rule ? "Rule updated" : "Rule created",
      onSuccess: onClose,
    },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? "Edit hostel rule" : "New hostel rule"}</DialogTitle>
          <DialogDescription>Configure rules, effective dates and acknowledgement requirements.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Applies to</Label>
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {isOrgWide && <SelectItem value="org">All branches (organization-wide)</SelectItem>}
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as RuleCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {RULE_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rule-title">Rule title</Label>
            <Input id="rule-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Main gate curfew 10:30 PM" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rule-desc">Description</Label>
            <Textarea id="rule-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Clear explanation of the rule and expectations" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Default severity</Label>
              <Select value={severity} onValueChange={(v) => setSeverity(v as ViolationSeverity)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-fine">Default fine amount</Label>
              <Input id="rule-fine" type="number" min="0" step="50" value={fine} onChange={(e) => setFine(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rule-from">Effective from</Label>
              <Input id="rule-from" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-until">Effective until (optional)</Label>
              <Input id="rule-until" type="date" value={effectiveUntil} onChange={(e) => setEffectiveUntil(e.target.value)} />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={requiresAck} onCheckedChange={(v) => setRequiresAck(!!v)} />
            Require digital acknowledgement from residents
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={(!isOrgWide && !resolvedHostelId) || title.trim().length < 3 || description.trim().length < 5 || mut.isPending}
            onClick={() => mut.mutate(undefined)}
          >
            {mut.isPending ? "Saving…" : rule ? "Save changes" : "Create rule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
