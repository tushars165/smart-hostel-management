import type { Enums, Tables } from "@/integrations/supabase/types";

export type RuleCategory = Enums<"rule_category">;
export type ViolationSeverity = Enums<"violation_severity">;
export type ViolationStatus = Enums<"violation_status">;
export type DisciplinaryActionType = Enums<"disciplinary_action_type">;
export type DisciplinaryStatus = Enums<"disciplinary_status">;
export type FineBillingStatus = Enums<"fine_billing_status">;
export type AnnouncementCategory = Enums<"announcement_category">;
export type AnnouncementPriority = Enums<"announcement_priority">;
export type AnnouncementAudience = Enums<"announcement_audience">;

export type HostelRule = Tables<"hostel_rules">;
export type RuleAcknowledgement = Tables<"rule_acknowledgements">;
export type RuleViolation = Tables<"rule_violations">;
export type ViolationEvidence = Tables<"violation_evidence">;
export type DisciplinaryAction = Tables<"disciplinary_actions">;
export type ViolationHistory = Tables<"violation_history">;
export type Announcement = Tables<"announcements">;

export const RULE_CATEGORIES: { value: RuleCategory; label: string }[] = [
  { value: "entry_exit", label: "Entry / Exit timings" },
  { value: "curfew", label: "Curfew" },
  { value: "visitors", label: "Visitors" },
  { value: "smoking", label: "Smoking" },
  { value: "alcohol", label: "Alcohol" },
  { value: "noise", label: "Noise" },
  { value: "cleanliness", label: "Cleanliness" },
  { value: "kitchen", label: "Kitchen usage" },
  { value: "food_timings", label: "Food timings" },
  { value: "room_maintenance", label: "Room maintenance" },
  { value: "guest_policy", label: "Guest policy" },
  { value: "other", label: "Other" },
];

export const SEVERITIES: { value: ViolationSeverity; label: string }[] = [
  { value: "minor", label: "Minor" },
  { value: "moderate", label: "Moderate" },
  { value: "major", label: "Major" },
  { value: "critical", label: "Critical" },
];

export const ACTION_TYPES: { value: DisciplinaryActionType; label: string }[] = [
  { value: "verbal_warning", label: "Verbal warning" },
  { value: "written_warning", label: "Written warning" },
  { value: "fine", label: "Monetary fine" },
  { value: "community_service", label: "Community service" },
  { value: "curfew_restriction", label: "Curfew restriction" },
  { value: "parent_meeting", label: "Guardian meeting" },
  { value: "suspension", label: "Suspension" },
  { value: "expulsion", label: "Expulsion" },
  { value: "other", label: "Other" },
];

export const ANNOUNCEMENT_CATEGORIES: { value: AnnouncementCategory; label: string }[] = [
  { value: "general", label: "General" },
  { value: "compliance", label: "Rules & compliance" },
  { value: "maintenance", label: "Maintenance" },
  { value: "mess", label: "Kitchen & mess" },
  { value: "event", label: "Event" },
  { value: "emergency", label: "Emergency" },
];

export const ANNOUNCEMENT_AUDIENCES: { value: AnnouncementAudience; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "residents", label: "Residents only" },
  { value: "guardians", label: "Guardians only" },
  { value: "staff", label: "Staff only" },
];

export const ruleCategoryLabel = (v: string) => RULE_CATEGORIES.find((c) => c.value === v)?.label ?? v.replace(/_/g, " ");
export const actionTypeLabel = (v: string) => ACTION_TYPES.find((a) => a.value === v)?.label ?? v.replace(/_/g, " ");
export const announcementCategoryLabel = (v: string) =>
  ANNOUNCEMENT_CATEGORIES.find((c) => c.value === v)?.label ?? v.replace(/_/g, " ");

export interface ComplianceSummary {
  active_rules: number;
  open_violations: number;
  repeat_offenders: number;
  pending_appeals: number;
  pending_fines_amount: number;
  by_severity: { severity: ViolationSeverity; count: number }[];
  repeat_register: {
    resident_id: string;
    full_name: string;
    resident_code: string;
    hostel_id: string;
    violation_count: number;
    latest_at: string;
    open_count: number;
  }[];
}

export interface ResidentCompliancePortal {
  organization_id: string;
  resident_id: string;
  rules: {
    id: string;
    title: string;
    description: string;
    category: RuleCategory;
    severity: ViolationSeverity;
    default_fine_amount: number;
    requires_acknowledgement: boolean;
    effective_from: string;
    effective_until: string | null;
    acknowledged_at: string | null;
  }[];
  violations: {
    id: string;
    violation_number: string;
    title: string;
    description: string;
    severity: ViolationSeverity;
    status: ViolationStatus;
    occurred_at: string;
    is_repeat_offense: boolean;
    actions: {
      id: string;
      action_number: string;
      action_type: DisciplinaryActionType;
      fine_amount: number;
      fine_status: FineBillingStatus;
      summary: string;
      status: DisciplinaryStatus;
      appeal_notes: string | null;
      appeal_decision_notes: string | null;
      issued_at: string;
    }[];
  }[];
  announcements: {
    id: string;
    title: string;
    body: string;
    category: AnnouncementCategory;
    priority: AnnouncementPriority;
    is_pinned: boolean;
    published_at: string;
  }[];
}

export interface GuardianCompliancePortal {
  resident_id: string;
  organization_id: string;
  full_name: string;
  violations: {
    id: string;
    violation_number: string;
    title: string;
    severity: ViolationSeverity;
    status: ViolationStatus;
    occurred_at: string;
    guardian_alerted_at: string | null;
    is_repeat_offense: boolean;
    actions: {
      id: string;
      action_number: string;
      action_type: DisciplinaryActionType;
      fine_amount: number;
      fine_status: FineBillingStatus;
      summary: string;
      status: DisciplinaryStatus;
    }[];
  }[];
  announcements: {
    id: string;
    title: string;
    body: string;
    category: AnnouncementCategory;
    priority: AnnouncementPriority;
    is_pinned: boolean;
    published_at: string;
  }[];
}
