import { useQuery } from "@tanstack/react-query";
import { Check, Layers, Palette, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { getSectorTheme, SECTOR_THEMES, type SectorTheme, type SectorThemeKey } from "@/lib/themes";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { cn } from "@/lib/utils";

function ThemeMiniPreview({ theme }: { theme: SectorTheme }) {
  const s = theme.swatches;
  return (
    <div
      className="flex h-24 overflow-hidden rounded-lg border border-border/70 shadow-xs"
      style={{ backgroundColor: s.background }}
    >
      <div
        className="flex w-14 shrink-0 flex-col justify-between p-2"
        style={{ backgroundImage: `linear-gradient(180deg, ${s.sidebarFrom} 0%, ${s.sidebarTo} 100%)` }}
      >
        <div className="h-2.5 w-7 rounded bg-white/30" />
        <div className="space-y-1">
          <div className="h-1.5 w-9 rounded bg-white/60" />
          <div className="h-1.5 w-8 rounded bg-white/25" />
          <div className="h-1.5 w-7 rounded bg-white/25" />
        </div>
      </div>
      <div className="flex flex-1 flex-col">
        <div
          className="flex h-6 items-center justify-between border-b border-black/5 px-2.5"
          style={{ backgroundImage: `linear-gradient(90deg, ${s.headerFrom} 0%, ${s.headerTo} 100%)` }}
        >
          <div className="h-2 w-14 rounded bg-slate-300/70" />
          <div className="size-3 rounded-full" style={{ backgroundColor: s.primary }} />
        </div>
        <div className="grid flex-1 grid-cols-2 gap-1.5 p-2">
          <div className="rounded bg-white p-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="size-3 rounded-full" style={{ backgroundColor: s.accent }} />
            <div className="mt-1.5 h-1.5 w-8 rounded bg-slate-300" />
          </div>
          <div className="flex flex-col justify-between rounded bg-white p-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="h-1.5 w-10 rounded bg-slate-200" />
            <div className="h-3 w-full rounded" style={{ backgroundColor: s.primary }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PlatformThemes() {
  const { context } = useWorkspace();

  const settingsQ = useQuery({
    queryKey: ["platform", "settings"],
    queryFn: async () => unwrap(await supabase.from("platform_settings").select("*").eq("id", 1).single()),
  });

  const orgsQ = useQuery({
    queryKey: ["platform", "organizations"],
    queryFn: async () =>
      unwrap(
        await supabase
          .from("organizations")
          .select("id, name, slug, status, theme_key")
          .order("name"),
      ),
  });

  const keys = [["platform"], ["my-context"]];

  const setDefaultMut = useActionMutation(
    (args: { key: SectorThemeKey; applyAll: boolean }) =>
      supabase.rpc("platform_set_default_theme", {
        p_theme_key: args.key,
        p_apply_to_all: args.applyAll,
      }),
    {
      invalidate: keys,
      success: (d) => {
        const res = d as { default_theme_key?: string; applied_to_all?: boolean } | null;
        const label = getSectorTheme(res?.default_theme_key).shortLabel;
        return res?.applied_to_all
          ? `Applied "${label}" across platform & all organizations`
          : `Platform default theme set to "${label}"`;
      },
    },
  );

  const setOrgThemeMut = useActionMutation(
    (args: { orgId: string; key: SectorThemeKey }) =>
      supabase.rpc("platform_set_organization_theme", {
        p_org: args.orgId,
        p_theme_key: args.key,
      }),
    {
      invalidate: keys,
      success: "Organization theme updated",
    },
  );

  const currentDefault = (settingsQ.data?.default_theme_key ?? context?.platform_theme_key ?? "corporate_pg") as SectorThemeKey;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Palette}
        title="Sector Themes"
        description="Configure visual themes tailored to College Hostels, Coaching Institutes, Corporate Co-Living, Private Rooms, Government Hostels, and Private Residences."
      />

      {settingsQ.error && <QueryError error={settingsQ.error} />}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SECTOR_THEMES.map((t) => {
          const isDefault = currentDefault === t.key;
          return (
            <Card key={t.key} className={cn("flex flex-col", isDefault && "border-primary ring-2 ring-primary/20")}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="outline" className="mb-1.5 text-[11px]">{t.category}</Badge>
                    <CardTitle className="text-base">{t.name}</CardTitle>
                  </div>
                  {isDefault && (
                    <Badge className="shrink-0 gap-1">
                      <Check className="size-3" />Default
                    </Badge>
                  )}
                </div>
                <CardDescription className="text-xs leading-relaxed">{t.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex-1 space-y-2.5 pt-0">
                <ThemeMiniPreview theme={t} />
                <p className="text-xs text-muted-foreground">
                  <strong className="font-medium text-foreground">Best for:</strong> {t.audience}
                </p>
              </CardContent>
              <CardFooter className="flex flex-wrap gap-2 border-t pt-4">
                <Button
                  size="sm"
                  variant={isDefault ? "secondary" : "outline"}
                  className="flex-1"
                  disabled={setDefaultMut.isPending}
                  onClick={() => setDefaultMut.mutate({ key: t.key, applyAll: false })}
                >
                  {isDefault ? "Platform Default" : "Set Default"}
                </Button>
                <Button
                  size="sm"
                  className="flex-1"
                  disabled={setDefaultMut.isPending}
                  onClick={() => setDefaultMut.mutate({ key: t.key, applyAll: true })}
                >
                  <Sparkles className="size-3.5" />Apply to All
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Layers className="size-4" />Organization Theme Assignments</CardTitle>
          <CardDescription>Assign a specific sector theme per hostel organization; each tenant renders its assigned theme live.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {orgsQ.error ? (
            <div className="p-6"><QueryError error={orgsQ.error} /></div>
          ) : orgsQ.isLoading ? (
            <div className="p-6"><LoadingRows rows={4} /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Organization</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Current Theme</TableHead>
                  <TableHead className="text-right">Switch Sector Theme</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(orgsQ.data ?? []).map((o) => {
                  const th = getSectorTheme(o.theme_key);
                  return (
                    <TableRow key={o.id}>
                      <TableCell>
                        <p className="font-medium">{o.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">{o.slug}</p>
                      </TableCell>
                      <TableCell><StatusBadge status={o.status} /></TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span
                            className="size-3.5 rounded-full border border-black/10"
                            style={{ backgroundColor: th.swatches.primary }}
                          />
                          <span className="text-sm font-medium">{th.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-block w-60 text-left">
                          <Select
                            value={th.key}
                            disabled={setOrgThemeMut.isPending}
                            onValueChange={(val) => setOrgThemeMut.mutate({ orgId: o.id, key: val as SectorThemeKey })}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {SECTOR_THEMES.map((item) => (
                                <SelectItem key={item.key} value={item.key}>
                                  {item.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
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
    </div>
  );
}
