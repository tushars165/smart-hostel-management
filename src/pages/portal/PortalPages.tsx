import { AlertTriangle, BedDouble, DoorOpen, Megaphone, ScrollText, UserCheck, UsersRound, UtensilsCrossed, Wallet } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { useOrg } from "@/providers/WorkspaceProvider";
import { GuardianPortal, ResidentPortal } from "./PortalHome";
import { GuardianFinanceAlertsSection, ResidentRentCard } from "./PortalFinance";
import { GuardianAttendanceLeaveSection, ResidentAttendanceLeaveSection } from "./PortalAttendanceLeave";
import { GuardianComplianceSection, ResidentComplianceSection } from "./PortalCompliance";
import { ResidentOperationsSection } from "./PortalOperations";

export function PortalGuardianResidentsPage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={UsersRound} title="Linked Residents" description={`Verified resident profiles, room placements & office contacts in ${org.name}`} />
      <GuardianPortal orgId={org.id} onlyResidents />
    </>
  );
}

export function PortalGuardianFinancePage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={AlertTriangle} title="Dues & Defaulter Alerts" description="Pending rent invoices, applied late fees, and defaulter escalations" />
      <GuardianFinanceAlertsSection orgId={org.id} />
    </>
  );
}

export function PortalGuardianAttendancePage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={UserCheck} title="Resident Attendance" description="Live inside/outside status, default gate timings, movement logs, and alerts" />
      <GuardianAttendanceLeaveSection orgId={org.id} view="attendance" />
    </>
  );
}

export function PortalGuardianLeavePage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={DoorOpen} title="Out & Leave Approvals" description="Approve or reject leave and outside-default-timing hostel out requests" />
      <GuardianAttendanceLeaveSection orgId={org.id} view="leave" />
    </>
  );
}

export function PortalGuardianAlertsPage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={Megaphone} title="Alerts & Announcements" description="Hostel announcements, rule violations, and disciplinary actions" />
      <GuardianComplianceSection orgId={org.id} />
    </>
  );
}

export function PortalResidentRoomPage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={BedDouble} title="My Room & Documents" description={`Your room allocation, agreement, contacts, and documents in ${org.name}`} />
      <ResidentPortal orgId={org.id} onlyOverview />
    </>
  );
}

export function PortalResidentFinancePage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={Wallet} title="My Rent & Payments" description="Due invoices, online payment checkout, receipts, and security deposit" />
      <div className="grid gap-6 lg:grid-cols-3">
        <ResidentRentCard orgId={org.id} />
      </div>
    </>
  );
}

export function PortalResidentAttendancePage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={UserCheck} title="My Attendance & Leave" description="Gate QR pass, movement register, leave requests, and digital outpasses" />
      <div className="grid gap-6 lg:grid-cols-3">
        <ResidentAttendanceLeaveSection orgId={org.id} />
      </div>
    </>
  );
}

export function PortalResidentOperationsPage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={UtensilsCrossed} title="Mess & Maintenance" description="Daily food menu, dietary preferences, meal ratings, and complaints" />
      <div className="grid gap-6 lg:grid-cols-3">
        <ResidentOperationsSection orgId={org.id} />
      </div>
    </>
  );
}

export function PortalResidentCompliancePage() {
  const org = useOrg();
  return (
    <>
      <PageHeader icon={ScrollText} title="Rules & Notices" description="Hostel announcements, digital rule acknowledgements, and appeals" />
      <div className="grid gap-6 lg:grid-cols-3">
        <ResidentComplianceSection orgId={org.id} />
      </div>
    </>
  );
}
