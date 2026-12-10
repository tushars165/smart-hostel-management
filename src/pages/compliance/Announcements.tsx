import { useMemo, useState } from "react";
import { Megaphone, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useAnnouncements, useComplianceRealtime } from "@/hooks/use-compliance-data";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import {
  ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_CATEGORIES, announcementCategoryLabel,
  type Announcement, type AnnouncementAudience, type AnnouncementCategory, type AnnouncementPriority,
} from "@/lib/compliance-types";

export default function Announcements() {
  const { org, can, hasRole } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  useComplianceRealtime(org?.id);

  const list = useAnnouncements(scope);
  const canManage = can("announcements.manage");
  const isOrgWide = hasRole("org_owner", "org_admin");

  const [editing, setEditing] = useState<Announcement | null | undefined>(undefined);
  const [audienceFilter, setAudienceFilter] = useState("all_filter");

  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);

  const togglePublish = useActionMutation(
    (args: { id: string; published: boolean }) =>
      supabase.from("announcements").update({ is_published: args.published }).eq("id", args.id),
    { invalidate: [["org", org?.id, "announcements"]], success: "Announcement updated" },
  );

  const remove = useActionMutation(
    (id: string) => supabase.from("announcements").delete().eq("id", id),
    { invalidate: [["org", org?.id, "announcements"]], success: "Announcement deleted" },
  );

  const filtered = useMemo(
    () => (list.data ?? []).filter((a) => audienceFilter === "all_filter" || a.target_audience === audienceFilter),
    [list.data, audienceFilter],
  );

  return (
    <>
      <PageHeader
        title="Announcements"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · broadcast notices to residents, guardians and staff`}
        actions={canManage && <Button onClick={() => setEditing(null)}><Plus className="size-4" />New announcement</Button>}
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={audienceFilter} onValueChange={setAudienceFilter}>
          <SelectTrigger className="w-52 bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all_filter">All audiences</SelectItem>
            {ANNOUNCEMENT_AUDIENCES.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {list.isLoading ? <LoadingRows rows={4} /> :
        list.error ? <QueryError error={list.error} /> :
        filtered.length === 0 ? <EmptyState icon={Megaphone} title="No announcements yet" description="Publish notices, maintenance schedules or emergency alerts." /> : (
        <div className="space-y-4">
          {filtered.map((a) => (
            <Card key={a.id} className={a.priority === "emergency" ? "border-red-300 bg-red-50/40" : undefined}>
              <CardHeader className="flex-row items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.is_pinned && <Pin className="size-4 text-primary" />}
                    <CardTitle className="text-base">{a.title}</CardTitle>
                    <StatusBadge status={a.priority} />
                    <Badge variant="outline">{announcementCategoryLabel(a.category)}</Badge>
                    <Badge variant="secondary" className="capitalize">{a.target_audience === "all" ? "Everyone" : a.target_audience}</Badge>
                    {!a.is_published && <Badge variant="outline" className="text-muted-foreground">Draft</Badge>}
                  </div>
                  <CardDescription>
                    {a.hostel_id ? hostelMap.get(a.hostel_id) ?? "Branch" : "All branches"} · {fmtDateTime(a.published_at)}
                    {a.expires_at && ` · expires ${fmtDateTime(a.expires_at)}`}
                  </CardDescription>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={a.is_published}
                      disabled={togglePublish.isPending}
                      onCheckedChange={(v) => togglePublish.mutate({ id: a.id, published: v })}
                    />
                    <Button size="icon" variant="ghost" aria-label="Edit announcement" onClick={() => setEditing(a)}>
                      <Pencil className="size-4" />
                    </Button>
                    <ConfirmDialog
                      title="Delete this announcement?"
                      description={a.title}
                      destructive
                      confirmLabel="Delete"
                      onConfirm={() => remove.mutate(a.id)}
                      trigger={
                        <Button size="icon" variant="ghost" aria-label="Delete announcement">
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      }
                    />
                  </div>
                )}
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-line text-sm text-slate-700">{a.body}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {editing !== undefined && (
        <AnnouncementDialog
          announcement={editing}
          isOrgWide={isOrgWide}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}

function AnnouncementDialog({
  announcement,
  isOrgWide,
  onClose,
}: {
  announcement: Announcement | null;
  isOrgWide: boolean;
  onClose: () => void;
}) {
  const { org } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const [branchId, setBranchId] = useState(announcement?.hostel_id ?? (isOrgWide ? "org" : hostel?.id ?? hostels[0]?.id ?? ""));
  const [title, setTitle] = useState(announcement?.title ?? "");
  const [body, setBody] = useState(announcement?.body ?? "");
  const [category, setCategory] = useState<AnnouncementCategory>(announcement?.category ?? "general");
  const [priority, setPriority] = useState<AnnouncementPriority>(announcement?.priority ?? "normal");
  const [audience, setAudience] = useState<AnnouncementAudience>(announcement?.target_audience ?? "all");
  const [pinned, setPinned] = useState(announcement?.is_pinned ?? false);
  const [published, setPublished] = useState(announcement?.is_published ?? true);
  const [expiresAt, setExpiresAt] = useState(announcement?.expires_at ? announcement.expires_at.slice(0, 16) : "");

  const resolvedHostelId = branchId === "org" ? null : branchId || hostels[0]?.id || null;

  const mut = useActionMutation(
    () => {
      const payload = {
        hostel_id: resolvedHostelId,
        title: title.trim(),
        body: body.trim(),
        category,
        priority,
        target_audience: audience,
        is_pinned: pinned,
        is_published: published,
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
      };
      if (announcement) return supabase.from("announcements").update(payload).eq("id", announcement.id);
      return supabase.from("announcements").insert({ ...payload, organization_id: org!.id });
    },
    {
      invalidate: [["org", org?.id, "announcements"]],
      success: announcement ? "Announcement updated" : "Announcement saved",
      onSuccess: onClose,
    },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{announcement ? "Edit announcement" : "New announcement"}</DialogTitle>
          <DialogDescription>Target all branches or one hostel, and pick who sees the notice.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Scope</Label>
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {isOrgWide && <SelectItem value="org">All branches</SelectItem>}
                  {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Audience</Label>
              <Select value={audience} onValueChange={(v) => setAudience(v as AnnouncementAudience)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ANNOUNCEMENT_AUDIENCES.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as AnnouncementCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ANNOUNCEMENT_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as AnnouncementPriority)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="normal">Normal</SelectItem>
                  <SelectItem value="important">Important</SelectItem>
                  <SelectItem value="emergency">Emergency</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ann-title">Title</Label>
            <Input id="ann-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Notice headline" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ann-body">Message</Label>
            <Textarea id="ann-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Full announcement details" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ann-exp">Expires at (optional)</Label>
            <Input id="ann-exp" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={pinned} onCheckedChange={(v) => setPinned(!!v)} />
              Pin to top
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={published} onCheckedChange={(v) => setPublished(!!v)} />
              Publish immediately
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={(!isOrgWide && !resolvedHostelId) || title.trim().length < 3 || body.trim().length < 3 || mut.isPending} onClick={() => mut.mutate(undefined)}>
            {mut.isPending ? "Saving…" : announcement ? "Save changes" : "Post announcement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
