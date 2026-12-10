import {
  AlertTriangle, BarChart3, BedDouble, Bell, Building, Building2, ClipboardCheck, ClipboardList, CreditCard,
  DoorOpen, FileText, Gavel, Layers, LayoutDashboard, Megaphone, MapPin, Package, Receipt, ScrollText, Settings,
  ShieldCheck, Soup, UserCheck, UserCog, Users, UsersRound, UtensilsCrossed, Wallet, Wrench, Activity, Landmark,
  CalendarClock, Sparkles, Globe, Boxes, Palette, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  /** Route for leaf modules. */
  to?: string;
  /** Nested workflow sub-items. */
  children?: NavItem[];
  /** Shown when the user holds ANY of these permissions. Omit = everyone in the org. */
  permissions?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", icon: LayoutDashboard, to: "/" },
      { label: "Hostel Locations", icon: MapPin, to: "/hostels", permissions: ["hostels.view"] },
    ],
  },
  {
    label: "Hostel Operations",
    items: [
      {
        label: "Property & Capacity",
        icon: Building2,
        children: [
          { label: "Hostel Management", icon: Building2, to: "/hostels/manage", permissions: ["hostels.manage"] },
          { label: "Floors", icon: Layers, to: "/floors", permissions: ["rooms.view"] },
          { label: "Rooms & Beds", icon: BedDouble, to: "/rooms", permissions: ["rooms.view"] },
          { label: "Bed Allocation", icon: ClipboardList, to: "/allocations", permissions: ["allocations.manage"] },
        ],
      },
      {
        label: "Residents & Guardians",
        icon: Users,
        children: [
          { label: "Residents", icon: Users, to: "/residents", permissions: ["residents.view"] },
          { label: "Guardians", icon: UsersRound, to: "/guardians", permissions: ["guardians.manage"] },
        ],
      },
      {
        label: "Gate & Attendance",
        icon: UserCheck,
        children: [
          { label: "Attendance", icon: UserCheck, to: "/attendance", permissions: ["attendance.view"] },
          { label: "Live Inside / Outside", icon: Activity, to: "/presence", permissions: ["attendance.view"] },
          { label: "Leave & Outpass", icon: DoorOpen, to: "/leave", permissions: ["leave.approve", "outpass.verify"] },
          { label: "Visitors", icon: CalendarClock, to: "/visitors", permissions: ["visitors.manage"] },
        ],
      },
    ],
  },
  {
    label: "Finance",
    items: [
      {
        label: "Billing & Dues",
        icon: Wallet,
        children: [
          { label: "Rent Management", icon: Wallet, to: "/finance", permissions: ["finance.view"] },
          { label: "Invoices", icon: FileText, to: "/invoices", permissions: ["finance.view"] },
        ],
      },
      {
        label: "Collections & Recovery",
        icon: CreditCard,
        children: [
          { label: "Payments", icon: CreditCard, to: "/payments", permissions: ["finance.view"] },
          { label: "Security Deposits", icon: Landmark, to: "/deposits", permissions: ["finance.view"] },
          { label: "Defaulter Management", icon: AlertTriangle, to: "/defaulters", permissions: ["finance.view"] },
        ],
      },
      { label: "Expenses", icon: Receipt, to: "/expenses", permissions: ["expenses.manage"] },
    ],
  },
  {
    label: "Operations",
    items: [
      {
        label: "Mess & Dining",
        icon: UtensilsCrossed,
        children: [
          { label: "Kitchen & Mess", icon: UtensilsCrossed, to: "/kitchen", permissions: ["kitchen.manage"] },
          { label: "Food Menu", icon: Soup, to: "/menu", permissions: ["kitchen.manage"] },
          { label: "Inventory", icon: Package, to: "/inventory", permissions: ["inventory.manage"] },
        ],
      },
      {
        label: "Building & Team",
        icon: Wrench,
        children: [
          { label: "Facilities & Amenities", icon: Sparkles, to: "/facilities", permissions: ["hostels.manage"] },
          { label: "Maintenance", icon: Wrench, to: "/maintenance", permissions: ["maintenance.view"] },
          { label: "Staff Management", icon: UserCog, to: "/staff", permissions: ["staff.manage"] },
        ],
      },
    ],
  },
  {
    label: "Compliance",
    items: [
      {
        label: "Rules & Discipline",
        icon: ScrollText,
        children: [
          { label: "Hostel Rules", icon: ScrollText, to: "/rules", permissions: ["rules.manage", "violations.view"] },
          { label: "Rule Violations", icon: ClipboardCheck, to: "/violations", permissions: ["violations.view"] },
          { label: "Disciplinary Actions", icon: Gavel, to: "/discipline", permissions: ["discipline.manage"] },
        ],
      },
      { label: "Announcements", icon: Megaphone, to: "/announcements", permissions: ["announcements.manage"] },
    ],
  },
  {
    label: "System",
    items: [
      {
        label: "Alerts & Insights",
        icon: BarChart3,
        children: [
          { label: "Notifications", icon: Bell, to: "/notifications" },
          { label: "Reports & Analytics", icon: BarChart3, to: "/reports", permissions: ["reports.view"] },
        ],
      },
      {
        label: "Access & Workspace",
        icon: Settings,
        children: [
          { label: "User Management", icon: Users, to: "/users", permissions: ["members.view"] },
          { label: "Roles & Permissions", icon: ShieldCheck, to: "/roles", permissions: ["members.view"] },
          { label: "Organization Settings", icon: Settings, to: "/settings", permissions: ["settings.manage"] },
          { label: "Subscription", icon: CreditCard, to: "/subscription", permissions: ["subscription.view"] },
          { label: "Audit Logs", icon: FileText, to: "/audit", permissions: ["audit.view"] },
        ],
      },
    ],
  },
  {
    label: "Guardian Portal",
    items: [
      { label: "Linked Residents", icon: UsersRound, to: "/portal/residents", permissions: ["guardian.portal"] },
      { label: "Dues & Defaulter Alerts", icon: AlertTriangle, to: "/portal/guardian-finance", permissions: ["guardian.portal"] },
      { label: "Attendance & Movements", icon: UserCheck, to: "/portal/guardian-attendance", permissions: ["guardian.portal"] },
      { label: "Out & Leave Approvals", icon: DoorOpen, to: "/portal/guardian-leave", permissions: ["guardian.portal"] },
      { label: "Alerts & Announcements", icon: Megaphone, to: "/portal/guardian-alerts", permissions: ["guardian.portal"] },
    ],
  },
  {
    label: "Resident Portal",
    items: [
      { label: "My Room & Documents", icon: BedDouble, to: "/portal/room", permissions: ["self.portal"] },
      { label: "My Rent & Payments", icon: Wallet, to: "/portal/my-finance", permissions: ["self.portal"] },
      { label: "My Attendance & Leave", icon: UserCheck, to: "/portal/my-attendance", permissions: ["self.portal"] },
      { label: "Mess & Complaints", icon: UtensilsCrossed, to: "/portal/my-operations", permissions: ["self.portal"] },
      { label: "Rules & Notices", icon: ScrollText, to: "/portal/my-compliance", permissions: ["self.portal"] },
    ],
  },
];

export const PLATFORM_NAV: NavGroup = {
  label: "Platform",
  items: [
    { label: "Platform Overview", icon: Globe, to: "/platform" },
    { label: "Organizations", icon: Building, to: "/platform/organizations" },
    { label: "Plans", icon: Boxes, to: "/platform/plans" },
    { label: "Themes & Sectors", icon: Palette, to: "/platform/themes" },
  ],
};
