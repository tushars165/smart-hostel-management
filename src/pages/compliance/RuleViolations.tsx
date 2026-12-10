import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowUpRight, BellRing, ClipboardCheck, Eye, FileText, Gavel, Paperclip, Plus, Repeat, ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAttendanceResidents } from "@/hooks/use-attendance-data";
import {
  uploadViolationEvidence, useComplianceRealtime, useComplianceSummary, useHostelRules, useRuleViolations,
} from "@/hooks/use-compliance-data";
import { useMoney } from "@/hooks/use-finance-data";
import { checkFile, openSignedFile } from "@/hooks/use-resident-data";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import {
  ACTION_TYPES, SEVERITIES, type DisciplinaryActionType, type RuleViolation, type ViolationSeverity,
} from "@/lib/compliance-types";

export default function RuleViolations() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const money = useMoney();
  useComplianceRealtime(org?.id);

  const summary = useComplianceSummary(scope);
  const violations = useRuleViolations(scope);
  const rules = useHostelRules(scope);
  const residents = useAttendanceResidents(scope);

  const canManage = can("violations.manage");
  const canDiscipline = can("discipline.manage");

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [inspect, setInspect] = useState<RuleViolation | null>(null);
  const [issueFor, setIssueFor] = useState<RuleViolation | null>(null);

  const residentMap = useMemo(() => new Map((residents.data ?? []).map((r) => [r.id, r])), [residents.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (violations.data ?? []).filter((v) => {
      if (statusFilter !== "all" && v.status !== statusFilter) return false;
      if (q) {
        const res = residentMap.get(v.resident_id);
        const hay = `${v.violation_number} ${v.title} ${res?.full_name ?? ""} ${res?.resident_code ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [violations.data, statusFilter, search, residentMap]);

  const s = summary.data;

  return (
    <>
      <PageHeader
        title="Rule Violations & Compliance"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · violation reporting, evidence, repeat tracking and escalation`}
        actions={canManage && <Button onClick={() => setReportOpen(true)}><Plus className="size-4" />Report violation</Button>}
      />

      {summary.error && <QueryError error={summary.error} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Open violations" icon={ClipboardCheck} tone={s?.open_violations ? "warning" : "default"} value={s?.open_violations ?? "—"} />
        <StatCard label="Repeat offenders" icon={Repeat} tone={s?.repeat_offenders ? "danger" : "default"} value={s?.repeat_offenders ?? "—"} />
        <StatCard label="Pending appeals" icon={Gavel} tone={s?.pending_appeals ? "warning" : "default"} value={s?.pending_appeals ?? "—"} />
        <StatCard label="Unpaid fines" icon={AlertTriangle} value={s ? money(Number(s.pending_fines_amount)) : "—"} />
      </div>

      <Tabs defaultValue="violations" className="mt-6">
        <TabsList>
          <TabsTrigger value="violations">Violations ({violations.data?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="repeat">Repeat offender register ({s?.repeat_register.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="violations" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs value={statusFilter} onValueChange={setStatusFilter}>
              <TabsList className="flex-wrap">
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="reported">Reported</TabsTrigger>
                <TabsTrigger value="under_review">Under review</TabsTrigger>
                <TabsTrigger value="action_taken">Action taken</TabsTrigger>
                <TabsTrigger value="appealed">Appealed</TabsTrigger>
                <TabsTrigger value="resolved">Resolved</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input className="max-w-xs bg-white" placeholder="Search resident, VIO # or title…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          <Card>
            <CardContent className="p-0">
              {violations.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
                violations.error ? <div className="p-6"><QueryError error={violations.error} /></div> :
                filtered.length === 0 ? <EmptyState icon={ShieldAlert} title="No violations logged" description="Report rule breaches with evidence, severity and escalation." /> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Violation</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead>Severity</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Flags</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((v) => {
                      const res = residentMap.get(v.resident_id);
                      return (
                        <TableRow key={v.id}>
                          <TableCell>
                            <p className="font-mono text-xs font-medium">{v.violation_number}</p>
                            <p className="text-xs text-muted-foreground">{fmtDateTime(v.occurred_at)}</p>
                          </TableCell>
                          <TableCell>
                            <Link to={`/residents/${v.resident_id}`} className="font-medium hover:underline">{res?.full_name ?? "Resident"}</Link>
                            <p className="text-xs text-muted-foreground">{hostelMap.get(v.hostel_id) ?? "—"}</p>
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <p className="truncate font-medium text-sm">{v.title}</p>
                            <p className="truncate text-xs text-muted-foreground">{v.description}</p>
                          </TableCell>
                          <TableCell><StatusBadge status={v.severity} /></TableCell>
                          <TableCell><StatusBadge status={v.status} /></TableCell>
                          <TableCell className="space-y-1 text-xs">
                            {v.is_repeat_offense && (
                              <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-700">
                                Repeat #{v.repeat_count}
                              </span>
                            )}
                            {v.escalated_to_warden_at && <p className="text-muted-foreground">Warden escalated</p>}
                            {v.guardian_alerted_at && <p className="text-muted-foreground">Guardian alerted</p>}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex gap-1.5">
                              <Button size="icon" variant="ghost" aria-label="View violation" onClick={() => setInspect(v)}>
                                <Eye className="size-4" />
                              </Button>
                              {canDiscipline && v.status !== "dismissed" && (
                                <Button size="sm" variant="outline" onClick={() => setIssueFor(v)}>
                                  <Gavel className="size-3.5" />Action
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="repeat" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Repeat offender register</CardTitle>
              <CardDescription>Residents with two or more non-dismissed violations</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {(s?.repeat_register ?? []).length === 0 ? (
                <EmptyState icon={Repeat} title="No repeat offenders" description="Residents with multiple rule violations appear here automatically." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Resident</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Total violations</TableHead>
                      <TableHead>Open</TableHead>
                      <TableHead>Latest incident</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {s!.repeat_register.map((row) => (
                      <TableRow key={row.resident_id}>
                        <TableCell>
                          <Link to={`/residents/${row.resident_id}`} className="font-medium hover:underline">{row.full_name}</Link>
                          <p className="font-mono text-xs text-muted-foreground">{row.resident_code}</p>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{hostelMap.get(row.hostel_id) ?? "—"}</TableCell>
                        <TableCell className="font-semibold text-red-700">{row.violation_count}</TableCell>
                        <TableCell>{row.open_count}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{fmtDateTime(row.latest_at)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ReportViolationDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        residents={(residents.data ?? []).filter((r) => r.status === "active")}
        rules={(rules.data ?? []).filter((r) => r.is_active)}
      />

      {inspect && (
        <ViolationDetailDialog
          violation={inspect}
          residentName={residentMap.get(inspect.resident_id)?.full_name ?? "Resident"}
          canManage={canManage}
          canDiscipline={canDiscipline}
          onClose={() => setInspect(null)}
          onIssueAction={() => { setIssueFor(inspect); setInspect(null); }}
        />
      )}

      {issueFor && (
        <IssueActionDialog
          violation={issueFor}
          residentName={residentMap.get(issueFor.resident_id)?.full_name ?? "Resident"}
          defaultFine={(rules.data ?? []).find((r) => r.id === issueFor.rule_id)?.default_fine_amount ?? 0}
          onClose={() => setIssueFor(null)}
        />
      )}
    </>
  );
}

function ReportViolationDialog({
  open,
  onOpenChange,
  residents,
  rules,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  residents: { id: string; hostel_id: string; full_name: string; resident_code: string }[];
  rules: { id: string; hostel_id: string | null; title: string; severity: ViolationSeverity }[];
}) {
  const { org } = useWorkspace();
  const [residentId, setResidentId] = useState("");
  const [ruleId, setRuleId] = useState("none");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<ViolationSeverity>("minor");
  const [alertGuardian, setAlertGuardian] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedResident = residents.find((r) => r.id === (residentId || residents[0]?.id));
  const applicableRules = rules.filter((r) => !r.hostel_id || r.hostel_id === selectedResident?.hostel_id);

  const onRuleChange = (id: string) => {
    setRuleId(id);
    const r = rules.find((x) => x.id === id);
    if (r) {
      if (!title) setTitle(r.title);
      setSeverity(r.severity);
    }
  };

  const mut = useActionMutation(
    async () => {
      const res = await supabase.rpc("report_rule_violation", {
        p_org: org!.id,
        p_resident_id: selectedResident!.id,
        p_title: title.trim(),
        p_description: description.trim(),
        p_severity: severity,
        p_rule_id: ruleId === "none" ? undefined : ruleId,
        p_alert_guardian: alertGuardian,
      });
      if (res.error) return res;
      const created = res.data as { id: string } | null;
      if (file && created?.id && selectedResident) {
        await uploadViolationEvidence(org!.id, selectedResident.hostel_id, created.id, selectedResident.id, file);
      }
      return res;
    },
    {
      invalidate: [
        ["org", org?.id, "violations"],
        ["org", org?.id, "compliance"],
      ],
      success: (r) => {
        const res = r as { violation_number?: string; is_repeat_offense?: boolean };
        return res?.is_repeat_offense
          ? `${res.violation_number} logged (repeat offense auto-escalated)`
          : `${res?.violation_number ?? "Violation"} logged`;
      },
      onSuccess: () => {
        setTitle("");
        setDescription("");
        setRuleId("none");
        setAlertGuardian(false);
        setFile(null);
        onOpenChange(false);
      },
    },
  );

  const pickFile = (f?: File) => {
    if (!f) return;
    const err = checkFile(f, "document");
    if (err) { toast.error(err); return; }
    setFile(f);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Report rule violation</DialogTitle>
          <DialogDescription>Repeat offenses and major/critical violations are automatically escalated to the warden.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Resident</Label>
              <Select value={selectedResident?.id ?? ""} onValueChange={setResidentId}>
                <SelectTrigger><SelectValue placeholder="Choose resident" /></SelectTrigger>
                <SelectContent>
                  {residents.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.full_name} ({r.resident_code})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Rule (optional)</Label>
              <Select value={ruleId} onValueChange={onRuleChange}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">General / other rule</SelectItem>
                  {applicableRules.map((r) => <SelectItem key={r.id} value={r.id}>{r.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="vio-title">Title</Label>
              <Input id="vio-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Brief summary of violation" />
            </div>
            <div className="space-y-1.5">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={(v) => setSeverity(v as ViolationSeverity)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vio-desc">Details</Label>
            <Textarea id="vio-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What happened, where, and any witnesses" />
          </div>

          <div className="space-y-1.5">
            <Label>Evidence (optional photo or PDF)</Label>
            <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                <Paperclip className="size-3.5" />{file ? file.name : "Attach evidence"}
              </Button>
              {file && <Button type="button" size="sm" variant="ghost" onClick={() => setFile(null)}>Clear</Button>}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={alertGuardian} onCheckedChange={(v) => setAlertGuardian(!!v)} />
            Flag guardian alert immediately
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!selectedResident || title.trim().length < 3 || description.trim().length < 3 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Submitting…" : "Report violation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ViolationDetailDialog({
  violation,
  residentName,
  canManage,
  canDiscipline,
  onClose,
  onIssueAction,
}: {
  violation: RuleViolation;
  residentName: string;
  canManage: boolean;
  canDiscipline: boolean;
  onClose: () => void;
  onIssueAction: () => void;
}) {
  const { org } = useWorkspace();
  const evidence = useQuery({
    queryKey: ["violation-evidence", violation.id],
    queryFn: async () =>
      unwrap(await supabase.from("violation_evidence").select("*").eq("violation_id", violation.id).order("created_at")),
  });
  const history = useQuery({
    queryKey: ["violation-history", violation.id],
    queryFn: async () =>
      unwrap(await supabase.from("violation_history").select("*").eq("violation_id", violation.id).order("created_at")),
  });

  const escalate = useActionMutation(
    () => supabase.rpc("escalate_violation", { p_violation_id: violation.id, p_alert_guardian: true }),
    {
      invalidate: [["org", org?.id, "violations"], ["violation-history", violation.id]],
      success: "Escalated & guardian alerted",
      onSuccess: onClose,
    },
  );

  const dismiss = useActionMutation(
    () => supabase.rpc("update_violation_status", { p_violation_id: violation.id, p_status: "dismissed" }),
    {
      invalidate: [["org", org?.id, "violations"], ["org", org?.id, "compliance"], ["violation-history", violation.id]],
      success: "Violation dismissed",
      onSuccess: onClose,
    },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{violation.violation_number}</span>
            <StatusBadge status={violation.severity} />
            <StatusBadge status={violation.status} />
          </DialogTitle>
          <DialogDescription>{residentName} · {fmtDateTime(violation.occurred_at)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div className="rounded-lg border bg-slate-50 p-3">
            <p className="font-medium">{violation.title}</p>
            <p className="mt-1 text-muted-foreground">{violation.description}</p>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Evidence</p>
            {(evidence.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No evidence files attached.</p>
            ) : (
              <ul className="space-y-1.5">
                {evidence.data!.map((ev) => (
                  <li key={ev.id}>
                    <Button size="sm" variant="outline" onClick={() => openSignedFile(ev.storage_path).catch((e) => toast.error(errorMessage(e)))}>
                      <FileText className="size-3.5" />{ev.file_name || "View evidence"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Timeline</p>
            <ul className="space-y-1.5 border-l pl-3 text-xs">
              {(history.data ?? []).map((h) => (
                <li key={h.id}>
                  <p className="font-medium">{h.event_summary}</p>
                  <p className="text-muted-foreground">{fmtDateTime(h.created_at)}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <DialogFooter className="flex-wrap gap-2">
          {canManage && violation.status === "reported" && (
            <Button variant="outline" disabled={escalate.isPending} onClick={() => escalate.mutate(undefined)}>
              <BellRing className="size-3.5" />Escalate & alert guardian
            </Button>
          )}
          {canManage && violation.status !== "dismissed" && violation.status !== "resolved" && (
            <Button variant="ghost" disabled={dismiss.isPending} onClick={() => dismiss.mutate(undefined)}>
              Dismiss
            </Button>
          )}
          {canDiscipline && violation.status !== "dismissed" && (
            <Button onClick={onIssueAction}><ArrowUpRight className="size-3.5" />Issue action</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function IssueActionDialog({
  violation,
  residentName,
  defaultFine,
  onClose,
}: {
  violation: RuleViolation;
  residentName: string;
  defaultFine: number;
  onClose: () => void;
}) {
  const { org } = useWorkspace();
  const [actionType, setActionType] = useState<DisciplinaryActionType>(defaultFine > 0 ? "fine" : "written_warning");
  const [fineAmount, setFineAmount] = useState(String(defaultFine));
  const [summary, setSummary] = useState("");
  const [alertGuardian, setAlertGuardian] = useState(true);

  const mut = useActionMutation(
    () =>
      supabase.rpc("issue_disciplinary_action", {
        p_violation_id: violation.id,
        p_action_type: actionType,
        p_summary: summary.trim(),
        p_fine_amount: Math.max(0, Number(fineAmount) || 0),
        p_alert_guardian: alertGuardian,
      }),
    {
      invalidate: [
        ["org", org?.id, "violations"],
        ["org", org?.id, "discipline"],
        ["org", org?.id, "compliance"],
      ],
      success: "Disciplinary action issued",
      onSuccess: onClose,
    },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Issue disciplinary action</DialogTitle>
          <DialogDescription>{violation.violation_number} · {residentName}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Action type</Label>
              <Select value={actionType} onValueChange={(v) => setActionType(v as DisciplinaryActionType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ACTION_TYPES.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="act-fine">Fine amount</Label>
              <Input id="act-fine" type="number" min="0" step="50" value={fineAmount} onChange={(e) => setFineAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="act-summary">Summary & instructions</Label>
            <Textarea id="act-summary" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Describe the warning, fine or restriction" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={alertGuardian} onCheckedChange={(v) => setAlertGuardian(!!v)} />
            Notify guardian of this action
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={summary.trim().length < 3 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Issuing…" : "Issue action"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
