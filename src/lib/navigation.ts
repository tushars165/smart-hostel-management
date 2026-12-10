import {
  AlertTriangle, BarChart3, BedDouble, Bell, Building, Building2, ClipboardCheck, ClipboardList, CreditCard,
  DoorOpen, FileText, Gavel, Layers, LayoutDashboard, Megaphone, MapPin, Package, Receipt, ScrollText, Settings,
  ShieldCheck, Soup, UserCheck, UserCog, Users, UsersRound, UtensilsCrossed, Wallet, Wrench, Activity, Landmark,
  CalendarClock, Sparkles, Globe, Boxes, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  /** Route for implemented modules. */
  to?: string;
  /** Shown when the user holds ANY of these permissions. Omit = everyone in the org. */
  permissions?: string[];
  /** Delivery phase. Items from later phases are listed but not clickable. */
  phase: number;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const CURRENT_PHASE = 4;

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", icon: LayoutDashboard, to: "/", phase: 1 },
      { label: "Hostel Locations", icon: MapPin, to: "/hostels", permissions: ["hostels.view"], phase: 2 },
    ],
  },
  {
    label: "Hostel Operations",
    items: [
      { label: "Hostel Management", icon: Building2, to: "/hostels/manage", permissions: ["hostels.manage"], phase: 2 },
      { label: "Floors", icon: Layers, to: "/floors", permissions: ["rooms.view"], phase: 2 },
      { label: "Rooms & Beds", icon: BedDouble, to: "/rooms", permissions: ["rooms.view"], phase: 2 },
      { label: "Bed Allocation", icon: ClipboardList, to: "/allocations", permissions: ["allocations.manage"], phase: 2 },
      { label: "Residents", icon: Users, to: "/residents", permissions: ["residents.view"], phase: 3 },
      { label: "Guardians", icon: UsersRound, to: "/guardians", permissions: ["guardians.manage"], phase: 3 },
      { label: "Attendance", icon: UserCheck, permissions: ["attendance.view"], phase: 5 },
      { label: "Live Inside / Outside", icon: Activity, permissions: ["attendance.view"], phase: 5 },
      { label: "Leave & Outpass", icon: DoorOpen, permissions: ["leave.approve", "outpass.verify"], phase: 5 },
      { label: "Visitors", icon: CalendarClock, permissions: ["visitors.manage"], phase: 7 },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Rent Management", icon: Wallet, to: "/finance", permissions: ["finance.view"], phase: 4 },
      { label: "Invoices", icon: FileText, to: "/invoices", permissions: ["finance.view"], phase: 4 },
      { label: "Payments", icon: CreditCard, to: "/payments", permissions: ["finance.view"], phase: 4 },
      { label: "Security Deposits", icon: Landmark, to: "/deposits", permissions: ["finance.view"], phase: 4 },
      { label: "Defaulter Management", icon: AlertTriangle, to: "/defaulters", permissions: ["finance.view"], phase: 4 },
      { label: "Expenses", icon: Receipt, to: "/expenses", permissions: ["expenses.manage"], phase: 4 },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Kitchen & Mess", icon: UtensilsCrossed, permissions: ["kitchen.manage"], phase: 7 },
      { label: "Food Menu", icon: Soup, permissions: ["kitchen.manage"], phase: 7 },
      { label: "Inventory", icon: Package, permissions: ["inventory.manage"], phase: 7 },
      { label: "Facilities & Amenities", icon: Sparkles, permissions: ["hostels.manage"], phase: 7 },
      { label: "Maintenance", icon: Wrench, permissions: ["maintenance.view"], phase: 7 },
      { label: "Staff Management", icon: UserCog, permissions: ["staff.manage"], phase: 7 },
    ],
  },
  {
    label: "Compliance",
    items: [
      { label: "Hostel Rules", icon: ScrollText, permissions: ["rules.manage"], phase: 6 },
      { label: "Rule Violations", icon: ClipboardCheck, permissions: ["violations.view"], phase: 6 },
      { label: "Disciplinary Actions", icon: Gavel, permissions: ["discipline.manage"], phase: 6 },
      { label: "Announcements", icon: Megaphone, permissions: ["announcements.manage"], phase: 6 },
    ],
  },
  {
    label: "System",
    items: [
      { label: "Notifications", icon: Bell, permissions: ["notifications.manage"], phase: 8 },
      { label: "Reports & Analytics", icon: BarChart3, permissions: ["reports.view"], phase: 8 },
      { label: "User Management", icon: Users, to: "/users", permissions: ["members.view"], phase: 1 },
      { label: "Roles & Permissions", icon: ShieldCheck, to: "/roles", permissions: ["members.view"], phase: 1 },
      { label: "Organization Settings", icon: Settings, to: "/settings", permissions: ["settings.manage"], phase: 1 },
      { label: "Subscription", icon: CreditCard, to: "/subscription", permissions: ["subscription.view"], phase: 1 },
      { label: "Audit Logs", icon: FileText, to: "/audit", permissions: ["audit.view"], phase: 1 },
    ],
  },
];

export const PLATFORM_NAV: NavGroup = {
  label: "Platform",
  items: [
    { label: "Platform Overview", icon: Globe, to: "/platform", phase: 1 },
    { label: "Organizations", icon: Building, to: "/platform/organizations", phase: 1 },
    { label: "Plans", icon: Boxes, to: "/platform/plans", phase: 1 },
  ],
};
