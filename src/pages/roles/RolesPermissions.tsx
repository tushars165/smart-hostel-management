import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";

const SCOPE_LABEL = { organization: "Organization-wide", hostel: "Per branch", self: "Portal" } as const;

export default function RolesPermissions() {
  const data = useQuery({
    queryKey: ["role-matrix"],
    queryFn: async () => {
      const [roles, perms, links] = await Promise.all([
        supabase.from("roles").select("id, key, name, description, scope, rank").is("organization_id", null).order("rank"),
        supabase.from("permissions").select("id, key, module, name").order("module").order("key"),
        supabase.from("role_permissions").select("role_id, permission_id"),
      ]);
      return { roles: unwrap(roles), perms: unwrap(perms), links: new Set(unwrap(links).map((l) => `${l.role_id}:${l.permission_id}`)) };
    },
  });

  const modules = [...new Set(data.data?.perms.map((p) => p.module))];

  return (
    <>
      <PageHeader title="Roles & permissions"
        description="What each role can do. The database enforces these permissions on every request, not just this screen." />
      {data.error && <QueryError error={data.error} />}
      {!data.data ? <LoadingRows rows={6} /> : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.data.roles.map((r) => (
              <Card key={r.id} className="gap-2 py-4">
                <CardHeader className="px-4">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{r.name}</CardTitle>
                    <Badge variant="outline">{SCOPE_LABEL[r.scope]}</Badge>
                  </div>
                  <CardDescription>{r.description}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Permission matrix</CardTitle>
              <CardDescription>System roles are managed by HostelHub. Custom roles per organization can be added in a later release.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 min-w-56 bg-white">Permission</TableHead>
                    {data.data.roles.map((r) => <TableHead key={r.id} className="text-center text-xs whitespace-nowrap">{r.name}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {modules.map((mod) => (
                    <Fragment key={mod}>
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableCell colSpan={data.data.roles.length + 1} className="text-xs font-semibold tracking-wider uppercase text-muted-foreground">{mod}</TableCell>
                      </TableRow>
                      {data.data.perms.filter((p) => p.module === mod).map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="sticky left-0 bg-white text-sm">{p.name}</TableCell>
                          {data.data.roles.map((r) => (
                            <TableCell key={r.id} className="text-center">
                              {data.data.links.has(`${r.id}:${p.id}`) && <Check className="mx-auto size-4 text-success" />}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
