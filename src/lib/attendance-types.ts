import type { Enums, Tables } from "@/integrations/supabase/types";

export type PresenceStatus = Enums<"presence_status">;
export type AttendanceEventType = Enums<"attendance_event_type">;
export type RecordingMethod = Enums<"attendance_recording_method">;
export type DeviceType = Enums<"entry_exit_device_type">;
export type ExceptionType = Enums<"attendance_exception_type">;
export type ExceptionSeverity = Enums<"exception_severity">;
export type ExceptionStatus = Enums<"exception_status">;
export type LeaveType = Enums<"leave_type">;
export type LeaveStatus = Enums<"leave_status">;
export type OutpassStatus = Enums<"outpass_status">;

export type EntryExitDevice = Tables<"entry_exit_devices">;
export type AttendanceLog = Tables<"attendance_logs">;
export type ResidentPresence = Tables<"resident_presence">;
export type LeaveRequest = Tables<"leave_requests">;
export type LeaveApproval = Tables<"leave_approvals">;
export type Outpass = Tables<"outpasses">;
export type LeaveReturnRecord = Tables<"leave_return_records">;
export type AttendanceException = Tables<"attendance_exceptions">;
export type AttendanceCorrection = Tables<"attendance_corrections">;

export const LEAVE_TYPES: { value: LeaveType; label: string }[] = [
  { value: "home_visit", label: "Home visit" },
  { value: "overnight", label: "Overnight" },
  { value: "academic", label: "Academic / internship" },
  { value: "medical", label: "Medical" },
  { value: "personal", label: "Personal" },
  { value: "emergency", label: "Emergency" },
  { value: "other", label: "Other" },
];

export const DEVICE_TYPES: { value: DeviceType; label: string }[] = [
  { value: "qr_scanner", label: "QR Scanner" },
  { value: "kiosk", label: "Gate Kiosk" },
  { value: "manual_desk", label: "Security Desk" },
  { value: "biometric", label: "Biometric" },
];

export const EXCEPTION_TYPES: { value: ExceptionType; label: string }[] = [
  { value: "curfew_breach", label: "Curfew breach" },
  { value: "unapproved_exit", label: "Unapproved exit" },
  { value: "late_return", label: "Late return" },
  { value: "overdue_return", label: "Overdue return" },
  { value: "invalid_transition", label: "Invalid transition" },
  { value: "other", label: "Other" },
];

export const leaveTypeLabel = (v: string) => LEAVE_TYPES.find((t) => t.value === v)?.label ?? v.replace(/_/g, " ");
export const deviceTypeLabel = (v: string) => DEVICE_TYPES.find((t) => t.value === v)?.label ?? v.replace(/_/g, " ");
export const exceptionTypeLabel = (v: string) => EXCEPTION_TYPES.find((t) => t.value === v)?.label ?? v.replace(/_/g, " ");

export function methodLabel(m: string) {
  if (m === "qr_scan") return "Resident QR";
  if (m === "outpass_qr") return "Outpass QR";
  if (m === "manual") return "Manual";
  return "System";
}

export interface AttendanceSummary {
  inside: number;
  outside: number;
  today_check_ins: number;
  today_check_outs: number;
  pending_guardian: number;
  pending_warden: number;
  active_outpasses: number;
  overdue_returns: number;
  open_exceptions: number;
  daily_trend: { day: string; check_ins: number; check_outs: number }[];
}

export interface GateScanResult {
  log_id: string;
  resident_id: string;
  hostel_id: string;
  event_type: AttendanceEventType;
  event_time: string;
  presence_status: PresenceStatus;
  was_late: boolean;
  late_minutes: number;
  completed_outpass_id: string | null;
  scan_kind: "resident_qr" | "outpass_qr";
  outpass_code: string | null;
  resident_name: string;
  resident_code: string;
  photo_path: string | null;
  room: string | null;
}

export interface ResidentAttendancePortal {
  organization_id: string;
  resident_id: string;
  qr_token: string | null;
  has_verified_guardian: boolean;
  presence: {
    status: PresenceStatus;
    last_event_type: AttendanceEventType | null;
    last_event_at: string | null;
    expected_return_at: string | null;
  } | null;
  logs: {
    id: string;
    event_type: AttendanceEventType;
    event_time: string;
    recording_method: RecordingMethod;
    remarks: string | null;
  }[];
  leave_requests: {
    id: string;
    request_number: string;
    leave_type: LeaveType;
    reason: string;
    destination: string;
    departure_time: string;
    expected_return: string;
    contact_during_leave: string;
    supporting_doc_path: string | null;
    status: LeaveStatus;
    rejected_reason: string | null;
    created_at: string;
    outside_default_timings?: boolean;
    timing_note?: string | null;
    guardian_timing_approved?: boolean;
    approvals: { stage: "guardian" | "warden"; decision: "approved" | "rejected"; remarks: string | null; decided_at: string }[];
    outpass: {
      id: string;
      outpass_code: string;
      qr_token: string;
      status: OutpassStatus;
      valid_from: string;
      valid_until: string;
      exit_logged_at: string | null;
      return_logged_at: string | null;
    } | null;
  }[];
}

export interface GuardianAttendancePortal {
  resident_id: string;
  organization_id: string;
  hostel_id?: string;
  hostel_name?: string | null;
  full_name: string;
  presence: {
    status: PresenceStatus;
    last_event_type: AttendanceEventType | null;
    last_event_at: string | null;
    expected_return_at: string | null;
  } | null;
  operating_hours?: {
    day_of_week: number;
    opens_at: string | null;
    closes_at: string | null;
    curfew_at: string | null;
    is_closed: boolean;
  }[];
  attendance_summary?: {
    check_ins_30d: number;
    check_outs_30d: number;
    late_returns_30d: number;
    open_exceptions: number;
  };
  recent_logs: {
    id: string;
    event_type: AttendanceEventType;
    event_time: string;
    recording_method: RecordingMethod;
    remarks?: string | null;
  }[];
  attendance_exceptions?: {
    id: string;
    exception_type: ExceptionType;
    status: ExceptionStatus;
    details: string;
    resolution_notes: string | null;
    occurred_at: string;
  }[];
  leave_requests: {
    id: string;
    request_number: string;
    leave_type: LeaveType;
    reason: string;
    destination: string;
    departure_time: string;
    expected_return: string;
    contact_during_leave: string;
    supporting_doc_path: string | null;
    outside_default_timings?: boolean;
    timing_note?: string | null;
    guardian_timing_approved?: boolean;
    status: LeaveStatus;
    rejected_reason: string | null;
    created_at: string;
    outpass_code: string | null;
    outpass_status: OutpassStatus | null;
  }[];
}
