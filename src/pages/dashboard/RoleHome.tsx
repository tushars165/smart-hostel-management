import { Link } from "react-router-dom";
import { Activity, AlertTriangle, BarChart3, BedDouble, Building2, CalendarClock, ClipboardCheck, ClipboardList, CreditCard, DoorOpen, FileText, Gavel, Layers, Megaphone, Package, Receipt, ScrollText, Soup, Sparkles, UserCheck, UserCog, Users, UsersRound, UtensilsCrossed, Wallet, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";
import { useBranch } from "@/providers/BranchProvider";
import { BranchOccupancyCard } from "./BranchOccupancyCard";
import { FinanceDashboardSection } from "@/pages/finance/FinanceSnapshot";
import { SecurityDashboardSection, WardenDashboardSection } from "./WardenSecurityDashboards";
import { KitchenDashboardSection, MaintenanceDashboardSection } from "./KitchenMaintenanceDashboards";

export default function RoleHome() {
  const org = useOrg();
  const { context, can, hasRole } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const branchName = (id: string | null) => hostels.find((h) => h.id === id)?.name;
  const links = [
    { to: "/hostels", label: "Hostel locations", icon: Building2, perm: "hostels.view" },
    { to: "/floors", label: "Floors", icon: Layers, perm: "rooms.view" },
    { to: "/rooms", label: "Rooms & beds", icon: BedDouble, perm: "rooms.view" },
    { to: "/allocations", label: "Bed allocation", icon: ClipboardList, perm: "allocations.manage" },
    { to: "/residents", label: "Residents", icon: Users, perm: "residents.view" },
    { to: "/guardians", label: "Guardians", icon: UsersRound, perm: "guardians.manage" },
    { to: "/attendance", label: "Attendance & QR", icon: UserCheck, perm: "attendance.view" },
    { to: "/presence", label: "Live inside / outside", icon: Activity, perm: "attendance.view" },
    { to: "/leave", label: "Leave & outpass", icon: DoorOpen, perm: "leave.approve" },
    { to: "/visitors", label: "Visitors", icon: CalendarClock, perm: "visitors.manage" },
    { to: "/kitchen", label: "Kitchen & mess", icon: UtensilsCrossed, perm: "kitchen.manage" },
    { to: "/menu", label: "Food menu", icon: Soup, perm: "kitchen.manage" },
    { to: "/inventory", label: "Inventory", icon: Package, perm: "inventory.manage" },
    { to: "/facilities", label: "Facilities & amenities", icon: Sparkles, perm: "hostels.manage" },
    { to: "/maintenance", label: "Maintenance", icon: Wrench, perm: "maintenance.view" },
    { to: "/staff", label: "Staff management", icon: UserCog, perm: "staff.manage" },
    { to: "/rules", label: "Hostel rules", icon: ScrollText, perm: "rules.manage" },
    { to: "/violations", label: "Rule violations", icon: ClipboardCheck, perm: "violations.view" },
    { to: "/discipline", label: "Disciplinary actions", icon: Gavel, perm: "discipline.manage" },
    { to: "/announcements", label: "Announcements", icon: Megaphone, perm: "announcements.manage" },
    { to: "/finance", label: "Rent management", icon: Wallet, perm: "finance.view" },
    { to: "/invoices", label: "Invoices", icon: FileText, perm: "finance.view" },
    { to: "/payments", label: "Payments", icon: CreditCard, perm: "finance.view" },
    { to: "/defaulters", label: "Defaulters", icon: AlertTriangle, perm: "finance.view" },
    { to: "/expenses", label: "Expenses", icon: Receipt, perm: "expenses.manage" },
    { to: "/reports", label: "Reports & analytics", icon: BarChart3, perm: "reports.view" },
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
        </CardContent>
      </Card>
      {hasRole("warden", "hostel_admin") && <WardenDashboardSection hostelId={hostel?.id ?? null} />}
      {hasRole("security_guard") && !hasRole("warden", "hostel_admin") && <SecurityDashboardSection hostelId={hostel?.id ?? null} />}
      {hasRole("kitchen_manager") && <KitchenDashboardSection hostelId={hostel?.id ?? null} />}
      {hasRole("maintenance_staff") && <MaintenanceDashboardSection hostelId={hostel?.id ?? null} />}
      {can("finance.view") && <FinanceDashboardSection hostelId={hostel?.id ?? null} />}
      {can("rooms.view") && <BranchOccupancyCard orgId={org.id} className="mt-6" />}
    </>
  );
}
