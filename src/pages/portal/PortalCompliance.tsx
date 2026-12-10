import { useState } from "react";
import { CheckCircle2, Gavel, Megaphone, Pin, Scale, ScrollText, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useGuardianCompliancePortal, useResidentCompliancePortal } from "@/hooks/use-compliance-data";
import { useMoney } from "@/hooks/use-finance-data";
import { fmtDateTime } from "@/lib/format";
import { actionTypeLabel, announcementCategoryLabel, ruleCategoryLabel } from "@/lib/compliance-types";

export function ResidentComplianceSection({ orgId }: { orgId: string }) {
  const q = useResidentCompliancePortal();
  const money = useMoney();
  const [appealing, setAppealing] = useState<{ id: string; num: string; summary: string } | null>(null);
  const [appealNotes, setAppealNotes] = useState("");

  const ackMut = useActionMutation(
    (args: { ruleId: string; residentId: string }) =>
      supabase.rpc("acknowledge_hostel_rule", { p_rule_id: args.ruleId, p_resident_id: args.residentId }),
    { invalidate: [["portal", "resident-compliance"]], success: "Rule acknowledged" },
  );

  const appealMut = useActionMutation(
    () =>
      supabase.rpc("appeal_disciplinary_action", {
        p_action_id: appealing!.id,
        p_appeal_notes: appealNotes.trim(),
      }),
    {
      invalidate: [["portal", "resident-compliance"]],
      success: "Appeal submitted for review",
      onSuccess: () => {
        setAppealing(null);
        setAppealNotes("");
      },
    },
  );

  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const data = q.data?.find((x) => x.organization_id === orgId);
  if (!data) return null;

  const pendingAcks = data.rules.filter((r) => r.requires_acknowledgement && !r.acknowledged_at).length;

  return (
    <>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Megaphone className="size-4" />Announcements</CardTitle>
          <CardDescription>Notices and emergency alerts from your hostel</CardDescription>
        </CardHeader>
        <CardContent>
          {data.announcements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active announcements.</p>
          ) : (
            <ul className="space-y-3">
              {data.announcements.map((a) => (
                <li key={a.id} className={`rounded-lg border p-3 text-sm ${a.priority === "emergency" ? "border-red-300 bg-red-50/50" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    {a.is_pinned && <Pin className="size-3.5 text-primary" />}
                    <span className="font-semibold">{a.title}</span>
                    <StatusBadge status={a.priority} />
                    <Badge variant="outline">{announcementCategoryLabel(a.category)}</Badge>
                    <span className="ml-auto text-xs text-muted-foreground">{fmtDateTime(a.published_at)}</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-slate-700">{a.body}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ScrollText className="size-4" />Hostel rules</CardTitle>
          <CardDescription>
            {pendingAcks > 0 ? `${pendingAcks} rule(s) require your digital acknowledgement` : "All required rules acknowledged"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.rules.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hostel rules published yet.</p>
          ) : (
            <ul className="space-y-3">
              {data.rules.map((r) => (
                <li key={r.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{r.title}</p>
                      <p className="text-xs text-muted-foreground">{ruleCategoryLabel(r.category)}</p>
                    </div>
                    <StatusBadge status={r.severity} />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-700">{r.description}</p>
                  <div className="mt-2 flex items-center justify-between">
                    {r.acknowledged_at ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700">
                        <CheckCircle2 className="size-3.5" />Acknowledged
                      </span>
                    ) : r.requires_acknowledgement ? (
                      <Button size="sm" variant="outline" disabled={ackMut.isPending}
                        onClick={() => ackMut.mutate({ ruleId: r.id, residentId: data.resident_id })}>
                        Acknowledge rule
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">Informational</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {data.violations.length > 0 && (
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldAlert className="size-4" />Compliance & disciplinary record</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.violations.map((v) => (
              <div key={v.id} className="rounded-xl border p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium">{v.violation_number}</span>
                    <span className="font-semibold">{v.title}</span>
                    <StatusBadge status={v.severity} />
                    <StatusBadge status={v.status} />
                  </div>
                  <span className="text-xs text-muted-foreground">{fmtDateTime(v.occurred_at)}</span>
                </div>
                <p className="mt-1 text-muted-foreground">{v.description}</p>
                {v.actions.length > 0 && (
                  <div className="mt-3 space-y-2 border-t pt-3">
                    {v.actions.map((a) => (
                      <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-2.5 text-xs">
                        <div>
                          <p className="font-medium">
                            {a.action_number} · {actionTypeLabel(a.action_type)}
                            {Number(a.fine_amount) > 0 && ` · Fine ${money(Number(a.fine_amount))} (${a.fine_status})`}
                          </p>
                          <p className="text-muted-foreground">{a.summary}</p>
                          {a.appeal_decision_notes && <p className="text-slate-700">Appeal decision: {a.appeal_decision_notes}</p>}
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={a.status} />
                          {a.status === "active" && (
                            <Button size="sm" variant="outline" onClick={() => setAppealing({ id: a.id, num: a.action_number, summary: a.summary })}>
                              <Scale className="size-3.5" />Appeal
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog open={!!appealing} onOpenChange={(o) => !o && setAppealing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appeal disciplinary action · {appealing?.num}</DialogTitle>
            <DialogDescription>{appealing?.summary}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="res-appeal">Reason for appeal</Label>
            <Textarea id="res-appeal" value={appealNotes} onChange={(e) => setAppealNotes(e.target.value)} placeholder="Explain why this action should be reviewed" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppealing(null)}>Cancel</Button>
            <Button disabled={appealNotes.trim().length < 5 || appealMut.isPending} onClick={() => appealMut.mutate(undefined)}>
              {appealMut.isPending ? "Submitting…" : "Submit appeal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function GuardianComplianceSection({ orgId }: { orgId: string }) {
  const q = useGuardianCompliancePortal();
  const money = useMoney();

  if (q.isLoading) return <LoadingRows rows={2} />;
  if (q.error) return <QueryError error={q.error} />;
  const items = (q.data ?? []).filter((x) => x.organization_id === orgId);
  if (items.length === 0) return null;

  const announcements = items[0]?.announcements ?? [];
  const allViolations = items.flatMap((res) => res.violations.map((v) => ({ ...v, resident_name: res.full_name })));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Megaphone className="size-4" />Hostel announcements</CardTitle>
        </CardHeader>
        <CardContent>
          {announcements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active announcements.</p>
          ) : (
            <ul className="space-y-3">
              {announcements.map((a) => (
                <li key={a.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{a.title}</span>
                    <StatusBadge status={a.priority} />
                    <span className="ml-auto text-xs text-muted-foreground">{fmtDateTime(a.published_at)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-slate-700">{a.body}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {allViolations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Gavel className="size-4" />Compliance alerts</CardTitle>
            <CardDescription>Rule violations and disciplinary actions involving your linked residents</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {allViolations.map((v) => (
              <div key={v.id} className="rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{v.resident_name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{v.violation_number}</span>
                    <span>{v.title}</span>
                    <StatusBadge status={v.severity} />
                    <StatusBadge status={v.status} />
                  </div>
                  <span className="text-xs text-muted-foreground">{fmtDateTime(v.occurred_at)}</span>
                </div>
                {v.actions.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t pt-2 text-xs text-muted-foreground">
                    {v.actions.map((a) => (
                      <li key={a.id} className="flex items-center justify-between">
                        <span>{a.action_number} · {actionTypeLabel(a.action_type)}: {a.summary}{Number(a.fine_amount) > 0 ? ` (${money(Number(a.fine_amount))})` : ""}</span>
                        <StatusBadge status={a.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
