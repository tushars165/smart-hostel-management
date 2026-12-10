import { Link } from "react-router-dom";
import { AlertTriangle, BedDouble, Building2, ClipboardList, CreditCard, FileText, Layers, Receipt, ShieldCheck, Users, UsersRound, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/States";
import type { RoleKey } from "@/lib/app-types";
import { CURRENT_PHASE } from "@/lib/navigation";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { useBranch } from "@/providers/BranchProvider";
import { BranchOccupancyCard } from "./BranchOccupancyCard";
import { FinanceDashboardSection } from "@/pages/finance/FinanceSnapshot";

// What each role's dashboard will show, and the phase that delivers it.
const ROLE_WORKSPACE: Partial<Record<RoleKey, { what: string; phase: number }>> = {
  accountant: { what: "Monthly billing, collections, outstanding rent, overdue invoices and defaulters", phase: 4 },
  hostel_admin: { what: "Branch rooms, beds, residents, rent and reports", phase: 2 },
  warden: { what: "Residents inside/outside, pending approvals, late returns and violations", phase: 5 },
  security_guard: { what: "Live inside/outside list, QR scanning, outpasses and visitors", phase: 5 },
  kitchen_manager: { what: "Daily menus, meal counts and inventory", phase: 7 },
  maintenance_staff: { what: "Your assigned maintenance requests", phase: 7 },
  resident: { what: "Your room, rent, leave requests, menu and complaints", phase: 3 },
  guardian: { what: "Linked residents, attendance, leave approvals and rent status", phase: 3 },
};

export default function RoleHome() {
  const org = useOrg();
  const { context, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const branchName = (id: string | null) => hostels.find((h) => h.id === id)?.name;
  const links = [
    { to: "/hostels", label: "Hostel locations", icon: Building2, perm: "hostels.view" },
    { to: "/floors", label: "Floors", icon: Layers, perm: "rooms.view" },
    { to: "/rooms", label: "Rooms & beds", icon: BedDouble, perm: "rooms.view" },
    { to: "/allocations", label: "Bed allocation", icon: ClipboardList, perm: "allocations.manage" },
    { to: "/residents", label: "Residents", icon: Users, perm: "residents.view" },
    { to: "/guardians", label: "Guardians", icon: UsersRound, perm: "guardians.manage" },
    { to: "/finance", label: "Rent management", icon: Wallet, perm: "finance.view" },
    { to: "/invoices", label: "Invoices", icon: FileText, perm: "finance.view" },
    { to: "/payments", label: "Payments", icon: CreditCard, perm: "finance.view" },
    { to: "/defaulters", label: "Defaulters", icon: AlertTriangle, perm: "finance.view" },
    { to: "/expenses", label: "Expenses", icon: Receipt, perm: "expenses.manage" },
  ].filter((l) => can(l.perm));
  const firstName = context?.profile?.full_name?.split(" ")[0];

  return (
    <>
      <PageHeader title={firstName ? `Welcome, ${firstName}` : "Welcome"} description={org.name} />
      <Card>
        <CardHeader>
          <CardTitle>Your access</CardTitle>
          <CardDescription>Roles assigned to you in {org.name}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {org.roles.map((r) => (
              <Badge key={`${r.key}-${r.hostel_id}`} variant="secondary">
                {r.name}{r.hostel_id && branchName(r.hostel_id) ? ` · ${branchName(r.hostel_id)}` : ""}
              </Badge>
            ))}
          </div>
          {links.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {links.map((l) => <Button key={l.to} variant="outline" size="sm" asChild><Link to={l.to}><l.icon className="size-4" />{l.label}</Link></Button>)}
            </div>
          )}
          <div className="space-y-3">
            {org.roles.filter((r, i, all) => all.findIndex((x) => x.key === r.key) === i).map((r) => {
              const w = ROLE_WORKSPACE[r.key];
              return w && w.phase > CURRENT_PHASE ? (
                <EmptyState key={r.key} icon={ShieldCheck} title={`${r.name} workspace`}
                  description={`${w.what}. This workspace is delivered in phase ${w.phase}; your account and role are already set up.`} />
              ) : null;
            })}
          </div>
        </CardContent>
      </Card>
      {can("finance.view") && <FinanceDashboardSection hostelId={hostel?.id ?? null} />}
      {can("rooms.view") && <BranchOccupancyCard orgId={org.id} className="mt-6" />}
    </>
  );
}
