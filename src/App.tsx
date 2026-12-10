import { lazy, Suspense } from "react";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/providers/AuthProvider";
import { WorkspaceProvider } from "@/providers/WorkspaceProvider";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth, RequirePermission, RequirePlatformAdmin, RequireWorkspace } from "@/components/common/Guards";
import { isSupabaseConfigured } from "@/integrations/supabase/client";
import { FullPageLoader } from "@/components/common/States";

const SignIn = lazy(() => import("@/pages/auth/SignIn"));
const SignUp = lazy(() => import("@/pages/auth/SignUp"));
const ForgotPassword = lazy(() => import("@/pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("@/pages/auth/ResetPassword"));
const CreateOrganization = lazy(() => import("@/pages/onboarding/CreateOrganization"));
const AcceptInvitation = lazy(() => import("@/pages/invite/AcceptInvitation"));
const Dashboard = lazy(() => import("@/pages/dashboard/Dashboard"));
const UserManagement = lazy(() => import("@/pages/users/UserManagement"));
const RolesPermissions = lazy(() => import("@/pages/roles/RolesPermissions"));
const OrganizationSettings = lazy(() => import("@/pages/settings/OrganizationSettings"));
const Subscription = lazy(() => import("@/pages/subscription/Subscription"));
const AuditLogs = lazy(() => import("@/pages/audit/AuditLogs"));
const Profile = lazy(() => import("@/pages/account/Profile"));
const HostelLocations = lazy(() => import("@/pages/hostels/HostelLocations"));
const HostelManagement = lazy(() => import("@/pages/hostels/HostelManagement"));
const HostelDetail = lazy(() => import("@/pages/hostels/HostelDetail"));
const Floors = lazy(() => import("@/pages/floors/Floors"));
const RoomsBeds = lazy(() => import("@/pages/rooms/RoomsBeds"));
const BedAllocation = lazy(() => import("@/pages/allocations/BedAllocation"));
const Residents = lazy(() => import("@/pages/residents/Residents"));
const RegisterResident = lazy(() => import("@/pages/residents/RegisterResident"));
const ResidentProfile = lazy(() => import("@/pages/residents/ResidentProfile"));
const AgreementPrint = lazy(() => import("@/pages/residents/AgreementPrint"));
const Guardians = lazy(() => import("@/pages/guardians/Guardians"));
const RentManagement = lazy(() => import("@/pages/finance/RentManagement"));
const BillingSettings = lazy(() => import("@/pages/finance/BillingSettings"));
const Invoices = lazy(() => import("@/pages/finance/Invoices"));
const InvoiceDetail = lazy(() => import("@/pages/finance/InvoiceDetail"));
const InvoicePrint = lazy(() => import("@/pages/finance/FinancePrint").then((m) => ({ default: m.InvoicePrint })));
const ReceiptPrint = lazy(() => import("@/pages/finance/FinancePrint").then((m) => ({ default: m.ReceiptPrint })));
const Payments = lazy(() => import("@/pages/finance/Payments"));
const Deposits = lazy(() => import("@/pages/finance/Deposits"));
const Defaulters = lazy(() => import("@/pages/finance/Defaulters"));
const Expenses = lazy(() => import("@/pages/finance/Expenses"));
const PlatformOverview = lazy(() => import("@/pages/platform/PlatformOverview"));
const PlatformOrganizations = lazy(() => import("@/pages/platform/PlatformOrganizations"));
const PlatformPlans = lazy(() => import("@/pages/platform/PlatformPlans"));
const PlatformThemes = lazy(() => import("@/pages/platform/PlatformThemes"));
const Attendance = lazy(() => import("@/pages/attendance/Attendance"));
const LivePresence = lazy(() => import("@/pages/attendance/LivePresence"));
const LeaveOutpass = lazy(() => import("@/pages/leave/LeaveOutpass"));
const HostelRules = lazy(() => import("@/pages/compliance/HostelRules"));
const RuleViolations = lazy(() => import("@/pages/compliance/RuleViolations"));
const DisciplinaryActions = lazy(() => import("@/pages/compliance/DisciplinaryActions"));
const Announcements = lazy(() => import("@/pages/compliance/Announcements"));
const KitchenMess = lazy(() => import("@/pages/operations/KitchenMess"));
const FoodMenu = lazy(() => import("@/pages/operations/FoodMenu"));
const Inventory = lazy(() => import("@/pages/operations/Inventory"));
const FacilitiesAmenities = lazy(() => import("@/pages/operations/FacilitiesAmenities"));
const Maintenance = lazy(() => import("@/pages/operations/Maintenance"));
const Visitors = lazy(() => import("@/pages/operations/Visitors"));
const StaffManagement = lazy(() => import("@/pages/operations/StaffManagement"));
const Notifications = lazy(() => import("@/pages/system/Notifications"));
const ReportsAnalytics = lazy(() => import("@/pages/system/ReportsAnalytics"));
const PortalGuardianResidentsPage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalGuardianResidentsPage })));
const PortalGuardianFinancePage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalGuardianFinancePage })));
const PortalGuardianAttendancePage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalGuardianAttendancePage })));
const PortalGuardianLeavePage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalGuardianLeavePage })));
const PortalGuardianAlertsPage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalGuardianAlertsPage })));
const PortalResidentRoomPage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalResidentRoomPage })));
const PortalResidentFinancePage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalResidentFinancePage })));
const PortalResidentAttendancePage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalResidentAttendancePage })));
const PortalResidentOperationsPage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalResidentOperationsPage })));
const PortalResidentCompliancePage = lazy(() => import("@/pages/portal/PortalPages").then((m) => ({ default: m.PortalResidentCompliancePage })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

const guarded = (permission: string | string[], el: React.ReactNode) => (
  <RequirePermission permission={permission}>{el}</RequirePermission>
);

const router = createBrowserRouter([
  { path: "/auth/sign-in", element: <SignIn /> },
  { path: "/auth/sign-up", element: <SignUp /> },
  { path: "/auth/forgot-password", element: <ForgotPassword /> },
  { path: "/auth/reset-password", element: <ResetPassword /> },
  { path: "/invite/:token", element: <AcceptInvitation /> },
  {
    element: <RequireAuth />,
    children: [
      { path: "/onboarding", element: <CreateOrganization /> },
      {
        element: <RequireWorkspace />,
        children: [
          { path: "/residents/:id/agreements/:agreementId/print", element: guarded("residents.view", <AgreementPrint />) },
          { path: "/invoices/:id/print", element: guarded("finance.view", <InvoicePrint />) },
          { path: "/payments/:id/receipt", element: guarded("finance.view", <ReceiptPrint />) },
          {
            element: <AppShell />,
            children: [
              { path: "/", element: <Dashboard /> },
              { path: "/hostels", element: guarded("hostels.view", <HostelLocations />) },
              { path: "/hostels/manage", element: guarded("hostels.manage", <HostelManagement />) },
              { path: "/hostels/:id", element: guarded("hostels.view", <HostelDetail />) },
              { path: "/floors", element: guarded("rooms.view", <Floors />) },
              { path: "/rooms", element: guarded("rooms.view", <RoomsBeds />) },
              { path: "/allocations", element: guarded("allocations.manage", <BedAllocation />) },
              { path: "/residents", element: guarded("residents.view", <Residents />) },
              { path: "/residents/new", element: guarded("residents.manage", <RegisterResident />) },
              { path: "/residents/:id", element: guarded("residents.view", <ResidentProfile />) },
              { path: "/guardians", element: guarded("guardians.manage", <Guardians />) },
              { path: "/attendance", element: guarded("attendance.view", <Attendance />) },
              { path: "/presence", element: guarded("attendance.view", <LivePresence />) },
              { path: "/leave", element: guarded(["leave.approve", "outpass.verify"], <LeaveOutpass />) },
              { path: "/rules", element: guarded(["rules.manage", "violations.view"], <HostelRules />) },
              { path: "/violations", element: guarded("violations.view", <RuleViolations />) },
              { path: "/discipline", element: guarded("discipline.manage", <DisciplinaryActions />) },
              { path: "/announcements", element: guarded("announcements.manage", <Announcements />) },
              { path: "/visitors", element: guarded("visitors.manage", <Visitors />) },
              { path: "/kitchen", element: guarded("kitchen.manage", <KitchenMess />) },
              { path: "/menu", element: guarded("kitchen.manage", <FoodMenu />) },
              { path: "/inventory", element: guarded("inventory.manage", <Inventory />) },
              { path: "/facilities", element: guarded("hostels.manage", <FacilitiesAmenities />) },
              { path: "/maintenance", element: guarded("maintenance.view", <Maintenance />) },
              { path: "/staff", element: guarded("staff.manage", <StaffManagement />) },
              { path: "/notifications", element: <Notifications /> },
              { path: "/reports", element: guarded("reports.view", <ReportsAnalytics />) },
              { path: "/finance", element: guarded("finance.view", <RentManagement />) },
              { path: "/finance/settings", element: guarded("finance.view", <BillingSettings />) },
              { path: "/invoices", element: guarded("finance.view", <Invoices />) },
              { path: "/invoices/:id", element: guarded("finance.view", <InvoiceDetail />) },
              { path: "/payments", element: guarded("finance.view", <Payments />) },
              { path: "/deposits", element: guarded("finance.view", <Deposits />) },
              { path: "/defaulters", element: guarded("finance.view", <Defaulters />) },
              { path: "/expenses", element: guarded("expenses.manage", <Expenses />) },
              { path: "/users", element: guarded("members.view", <UserManagement />) },
              { path: "/roles", element: guarded("members.view", <RolesPermissions />) },
              { path: "/settings", element: guarded("settings.manage", <OrganizationSettings />) },
              { path: "/subscription", element: guarded("subscription.view", <Subscription />) },
              { path: "/audit", element: guarded("audit.view", <AuditLogs />) },
              { path: "/portal/residents", element: guarded("guardian.portal", <PortalGuardianResidentsPage />) },
              { path: "/portal/guardian-finance", element: guarded("guardian.portal", <PortalGuardianFinancePage />) },
              { path: "/portal/guardian-attendance", element: guarded("guardian.portal", <PortalGuardianAttendancePage />) },
              { path: "/portal/guardian-leave", element: guarded("guardian.portal", <PortalGuardianLeavePage />) },
              { path: "/portal/guardian-alerts", element: guarded("guardian.portal", <PortalGuardianAlertsPage />) },
              { path: "/portal/room", element: guarded("self.portal", <PortalResidentRoomPage />) },
              { path: "/portal/my-finance", element: guarded("self.portal", <PortalResidentFinancePage />) },
              { path: "/portal/my-attendance", element: guarded("self.portal", <PortalResidentAttendancePage />) },
              { path: "/portal/my-operations", element: guarded("self.portal", <PortalResidentOperationsPage />) },
              { path: "/portal/my-compliance", element: guarded("self.portal", <PortalResidentCompliancePage />) },
              { path: "/account", element: <Profile /> },
              {
                element: <RequirePlatformAdmin />,
                children: [
                  { path: "/platform", element: <PlatformOverview /> },
                  { path: "/platform/organizations", element: <PlatformOrganizations /> },
                  { path: "/platform/plans", element: <PlatformPlans /> },
                  { path: "/platform/themes", element: <PlatformThemes /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    path: "*",
    element: (
      <div className="flex min-h-svh flex-col items-center justify-center gap-2">
        <p className="text-lg font-medium">Page not found</p>
        <Link to="/" className="text-sm text-primary hover:underline">Go to dashboard</Link>
      </div>
    ),
  },
]);

function MissingConfig() {
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div className="max-w-md rounded-xl border bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold">Connect Supabase</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Copy <code>.env.example</code> to <code>.env</code> and set <code>VITE_SUPABASE_URL</code> and
          <code> VITE_SUPABASE_ANON_KEY</code>, then restart the dev server.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  if (!isSupabaseConfigured) return <MissingConfig />;
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WorkspaceProvider>
          <TooltipProvider>
            <Suspense fallback={<FullPageLoader />}>
              <RouterProvider router={router} />
            </Suspense>
            <Toaster richColors position="top-right" />
          </TooltipProvider>
        </WorkspaceProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
