import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCheck, RefreshCw, Send, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import {
  useAutomationRules, useMyNotifications, useNotificationLogs, useNotificationsRealtime, useNotificationTemplates,
} from "@/hooks/use-system-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import type { Database } from "@/integrations/supabase/types";

type NotificationChannel = Database["public"]["Enums"]["notification_channel"];

export default function Notifications() {
  const { org, can } = useWorkspace();
  useNotificationsRealtime(org?.id);

  const inbox = useMyNotifications();
  const automations = useAutomationRules();
  const templates = useNotificationTemplates();
  const logs = useNotificationLogs();

  const canManage = can("notifications.manage");
  const [timezoneFilter, setTimezoneFilter] = useState("");

  const markAllRead = useActionMutation(
    () => supabase.rpc("mark_notifications_read"),
    { invalidate: [["my-notifications"]], success: "All notifications marked read" },
  );

  const toggleRule = useActionMutation(
    (args: { id: string; enabled: boolean }) =>
      supabase.from("automation_rules").update({ is_enabled: args.enabled }).eq("id", args.id),
    { invalidate: [["org", org?.id, "notifications", "automations"]], success: "Automation rule updated" },
  );

  const toggleChannel = useActionMutation(
    (args: { id: string; channels: NotificationChannel[] }) =>
      supabase.from("automation_rules").update({ channels: args.channels }).eq("id", args.id),
    { invalidate: [["org", org?.id, "notifications", "automations"]], success: "Channels updated" },
  );

  const runDispatch = useActionMutation(
    async () => {
      const { data, error } = await supabase.functions.invoke("dispatch-notifications", { method: "POST" });
      if (error) return { data: null, error };
      return { data, error: null };
    },
    {
      invalidate: [["org", org?.id, "notifications", "logs"], ["my-notifications"]],
      success: "Notification dispatch cycle triggered",
    },
  );

  const unread = (inbox.data ?? []).filter((n) => !n.read_at).length;
  const queuedCount = (logs.data ?? []).filter((l) => l.status === "queued" || l.status === "retrying").length;
  const failedCount = (logs.data ?? []).filter((l) => l.status === "failed").length;

  return (
    <>
      <PageHeader
        title="Notifications & Automation"
        description="In-app inbox, event-driven reminders, channel templates and delivery retries"
        actions={
          <>
            {unread > 0 && (
              <Button variant="outline" disabled={markAllRead.isPending} onClick={() => markAllRead.mutate(undefined)}>
                <CheckCheck className="size-4" />Mark all read ({unread})
              </Button>
            )}
            {canManage && (
              <Button disabled={runDispatch.isPending} onClick={() => runDispatch.mutate(undefined)}>
                <Send className="size-4" />Dispatch queued
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Unread in inbox" icon={Bell} tone={unread ? "warning" : "default"} value={unread} />
        <StatCard label="Queued / retrying" icon={RefreshCw} value={queuedCount} />
        <StatCard label="Failed deliveries" icon={Settings2} tone={failedCount ? "danger" : "default"} value={failedCount} />
      </div>

      <Tabs defaultValue="inbox" className="mt-6">
        <TabsList className="flex-wrap">
          <TabsTrigger value="inbox">Inbox ({inbox.data?.length ?? 0})</TabsTrigger>
          {canManage && <TabsTrigger value="automations">Automation rules ({automations.data?.length ?? 0})</TabsTrigger>}
          {canManage && <TabsTrigger value="templates">Templates ({templates.data?.length ?? 0})</TabsTrigger>}
          {canManage && <TabsTrigger value="logs">Delivery logs ({logs.data?.length ?? 0})</TabsTrigger>}
        </TabsList>

        <TabsContent value="inbox" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {inbox.isLoading ? <div className="p-6"><LoadingRows rows={4} /></div> :
                inbox.error ? <div className="p-6"><QueryError error={inbox.error} /></div> :
                (inbox.data ?? []).length === 0 ? <EmptyState icon={Bell} title="No notifications yet" description="Rent reminders, leave alerts and compliance updates appear here." /> : (
                <ul className="divide-y">
                  {inbox.data!.map((n) => (
                    <li key={n.id} className={`flex flex-wrap items-center justify-between gap-4 p-4 text-sm ${!n.read_at ? "bg-blue-50/50" : ""}`}>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {!n.read_at && <span className="size-2 rounded-full bg-primary" />}
                          <span className="font-semibold">{n.title}</span>
                          <Badge variant="outline" className="capitalize">{n.category}</Badge>
                          <StatusBadge status={n.priority} />
                        </div>
                        <p className="text-muted-foreground">{n.body}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-muted-foreground">{fmtDateTime(n.created_at)}</span>
                        {n.action_url && <Button size="sm" variant="outline" asChild><Link to={n.action_url}>Open</Link></Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {canManage && (
          <TabsContent value="automations" className="mt-4 space-y-4">
            <div className="flex items-center gap-3">
              <Label htmlFor="tz-search" className="text-xs text-muted-foreground">Filter rules:</Label>
              <Input id="tz-search" className="max-w-xs bg-white" placeholder="Search event or rule name…" value={timezoneFilter} onChange={(e) => setTimezoneFilter(e.target.value)} />
            </div>
            <Card>
              <CardContent className="p-0">
                {automations.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> : (
                  <Table>
                    <TableHeader>
                      <TableRow><TableHead>Rule</TableHead><TableHead>Channels</TableHead><TableHead>Schedule</TableHead><TableHead>Enabled</TableHead></TableRow>
                    </TableHeader>
                    <TableBody>
                      {(automations.data ?? [])
                        .filter((r) => !timezoneFilter.trim() || `${r.name} ${r.event_key}`.toLowerCase().includes(timezoneFilter.trim().toLowerCase()))
                        .map((r) => {
                          const has = (ch: NotificationChannel) => r.channels.includes(ch);
                          const flip = (ch: NotificationChannel) => {
                            const next = has(ch) ? r.channels.filter((x) => x !== ch) : [...r.channels, ch];
                            if (next.length === 0) return;
                            toggleChannel.mutate({ id: r.id, channels: next });
                          };
                          return (
                            <TableRow key={r.id}>
                              <TableCell>
                                <p className="font-medium">{r.name}</p>
                                <p className="text-xs text-muted-foreground">{r.description}</p>
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap gap-1.5">
                                  {(["in_app", "email", "sms", "whatsapp"] as NotificationChannel[]).map((ch) => (
                                    <Button
                                      key={ch}
                                      size="sm"
                                      variant={has(ch) ? "default" : "outline"}
                                      className="h-7 px-2 text-xs capitalize"
                                      onClick={() => flip(ch)}
                                    >
                                      {ch.replace("_", "-")}
                                    </Button>
                                  ))}
                                </div>
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">{r.timezone} · {String(r.send_hour).padStart(2, "0")}:00</TableCell>
                              <TableCell>
                                <Switch
                                  checked={r.is_enabled}
                                  disabled={toggleRule.isPending}
                                  onCheckedChange={(v) => toggleRule.mutate({ id: r.id, enabled: v })}
                                />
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
        )}

        {canManage && (
          <TabsContent value="templates" className="mt-4">
            <Card>
              <CardHeader>
                <CardTitle>Notification templates</CardTitle>
                <CardDescription>Default and organization message templates across channels</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>Event</TableHead><TableHead>Channel</TableHead><TableHead>Subject</TableHead><TableHead>Body</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {(templates.data ?? []).map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="font-mono text-xs">{t.event_key}</TableCell>
                        <TableCell className="capitalize text-sm">{t.channel.replace("_", " ")}</TableCell>
                        <TableCell className="text-sm font-medium">{t.subject || "—"}</TableCell>
                        <TableCell className="max-w-md text-xs text-muted-foreground">{t.body_template}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canManage && (
          <TabsContent value="logs" className="mt-4">
            <Card>
              <CardContent className="p-0">
                {(logs.data ?? []).length === 0 ? <EmptyState icon={Send} title="No delivery logs yet" /> : (
                  <Table>
                    <TableHeader>
                      <TableRow><TableHead>Time</TableHead><TableHead>Event</TableHead><TableHead>Channel</TableHead><TableHead>Recipient</TableHead><TableHead>Attempts</TableHead><TableHead>Status</TableHead></TableRow>
                    </TableHeader>
                    <TableBody>
                      {logs.data!.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell className="text-xs text-muted-foreground">{fmtDateTime(l.created_at)}</TableCell>
                          <TableCell className="font-mono text-xs">{l.event_key}</TableCell>
                          <TableCell className="capitalize text-sm">{l.channel.replace("_", " ")}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{l.recipient_address || "In-app"}</TableCell>
                          <TableCell className="text-xs">{l.attempts} / {l.max_attempts}</TableCell>
                          <TableCell>
                            <StatusBadge status={l.status} />
                            {l.last_error && <p className="mt-0.5 max-w-xs truncate text-xs text-red-700">{l.last_error}</p>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
