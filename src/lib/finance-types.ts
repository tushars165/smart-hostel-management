import type { Database } from "@/integrations/supabase/types";

type Enums = Database["public"]["Enums"];
export type InvoiceStatus = Enums["invoice_status"];
export type PaymentMethod = Enums["payment_method"];
export type FeeKind = Enums["fee_kind"];
export type DepositStatus = Enums["deposit_status"];
export type LateFeeType = Enums["late_fee_type"];
export type Escalation = Enums["escalation_level"];

export const INVOICE_STATUSES: { value: InvoiceStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "issued", label: "Issued" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "paid", label: "Paid" },
  { value: "overdue", label: "Overdue" },
  { value: "cancelled", label: "Cancelled" },
];

/** Methods staff can choose when recording money in or out. */
export const PAYMENT_METHODS: { value: Exclude<PaymentMethod, "deposit_adjustment">; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "razorpay", label: "Razorpay (recorded manually)" },
];
const METHOD_LABEL: Record<PaymentMethod, string> = {
  ...Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label])),
  razorpay: "Razorpay",
  deposit_adjustment: "From deposit",
} as Record<PaymentMethod, string>;
export const methodLabel = (m: PaymentMethod | string | null | undefined) => (m ? METHOD_LABEL[m as PaymentMethod] ?? m : "—");
/** The database refuses these without a transaction reference. */
export const needsReference = (m: string) => ["upi", "bank_transfer", "cheque", "razorpay"].includes(m);

export const FEE_KIND_LABEL: Record<FeeKind, string> = {
  rent: "Rent", electricity: "Electricity", water: "Water", food: "Food / mess", laundry: "Laundry",
  maintenance: "Maintenance", misc: "Miscellaneous", late_fee: "Late fee", discount: "Discount",
};

export const REMINDER_CHANNELS = [
  { value: "call", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp (sent manually)" },
  { value: "sms", label: "SMS (sent manually)" },
  { value: "email", label: "Email (sent manually)" },
  { value: "in_person", label: "In person" },
];

export const ESCALATION_LABEL: Record<Escalation, string> = {
  none: "Not escalated", accountant: "Accountant (7+ days)", admin: "Admin (15+ days)",
};

export interface MonthlyPoint { month: string; billed: number; collected: number; expenses: number | null; late_payers: number }
export interface FinanceSummary {
  month_billed: number;
  month_collected: number;
  outstanding: number;
  overdue_amount: number;
  overdue_invoices: number;
  defaulters: number;
  draft_invoices: number;
  deposits_held: number;
  deposits_pending: number;
  upcoming_dues: { invoice_id: string; invoice_number: string; resident_id: string; resident_name: string; due_date: string; balance: number }[];
  monthly: MonthlyPoint[];
}

export interface Defaulter {
  resident_id: string;
  full_name: string;
  resident_code: string;
  phone: string | null;
  photo_path: string | null;
  hostel_id: string;
  hostel_name: string;
  room: string | null;
  pending: number;
  overdue_invoices: number;
  oldest_invoice_id: string;
  oldest_invoice_number: string;
  due_date: string;
  days_overdue: number;
  last_reminder_at: string | null;
  reminders: number;
  escalation: Escalation;
  guardian: { full_name: string; phone: string | null; relationship: string | null; verified: boolean } | null;
  last_payment: { amount: number; paid_on: string; receipt_number: string } | null;
}

export interface ResidentFinance {
  organization_id: string;
  outstanding: number;
  overdue: number;
  next_due: { invoice_number: string; due_date: string; balance: number } | null;
  invoices: { id: string; invoice_number: string; status: InvoiceStatus; issue_date: string | null; due_date: string; total: number; balance: number; period_start: string | null }[];
  payments: { id: string; receipt_number: string; amount: number; method: PaymentMethod; paid_on: string; purpose: string; status: string }[];
  deposit: { required: number; collected: number; status: DepositStatus } | null;
}

export interface GuardianDueInvoice {
  id: string;
  invoice_number: string;
  status: InvoiceStatus;
  issue_date: string | null;
  due_date: string;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  late_fee_total: number;
  total: number;
  amount_paid: number;
  balance: number;
  days_overdue: number;
  escalation: Escalation;
  last_reminder_at: string | null;
  reminder_count: number;
  items: { description: string; kind: FeeKind; amount: number }[];
}

export interface GuardianFinance {
  resident_id: string;
  organization_id?: string;
  full_name: string;
  hostel_name?: string | null;
  outstanding: number;
  overdue: number;
  late_fees_due?: number;
  late_fees_all_time?: number;
  overdue_invoices_count?: number;
  days_overdue?: number;
  is_defaulter?: boolean;
  escalation?: Escalation;
  last_reminder_at?: string | null;
  reminder_count?: number;
  next_due_date: string | null;
  last_payment: { amount: number; paid_on: string; receipt_number?: string } | null;
  due_invoices?: GuardianDueInvoice[];
}

/** One line on the invoice form; strings because they come from inputs. */
export interface DraftLine {
  fee_category_id: string;
  description: string;
  quantity: string;
  unit_price: string;
  discount: string;
  /** A tax rate id, "none", or "" for the category default. */
  tax_rate_id: string;
}

export const toItemsJson = (lines: DraftLine[]) =>
  lines.map((l) => ({
    fee_category_id: l.fee_category_id,
    description: l.description.trim() || undefined,
    quantity: Number(l.quantity || 1),
    unit_price: Number(l.unit_price),
    discount: Number(l.discount || 0),
    ...(l.tax_rate_id ? { tax_rate_id: l.tax_rate_id } : {}),
  }));

export const round2 = (n: number) => Math.round(n * 100) / 100;
