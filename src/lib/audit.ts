const ENTITY_LABELS: Record<string, string> = {
  organizations: "Organization",
  organization_settings: "Organization settings",
  organization_members: "Member",
  member_roles: "Role assignment",
  subscriptions: "Subscription",
  organization_invitations: "Invitation",
  hostels: "Hostel branch",
  hostel_contacts: "Branch contact",
  hostel_operating_hours: "Operating hours",
  hostel_policies: "Branch policy",
  hostel_photos: "Branch photo",
  hostel_facilities: "Branch facility",
  floors: "Floor",
  room_types: "Room type",
  rooms: "Room",
  room_amenities: "Room amenity",
  room_photos: "Room photo",
  beds: "Bed",
  residents: "Resident",
  bed_allocations: "Bed allocation",
  bed_reservations: "Bed reservation",
  room_inspections: "Room inspection",
  room_change_requests: "Room change request",
  billing_settings: "Billing settings",
  tax_rates: "Tax rate",
  fee_categories: "Charge",
  rent_structures: "Recurring charge",
  invoices: "Invoice",
  invoice_items: "Invoice line",
  late_fees: "Late fee",
  security_deposits: "Security deposit",
  payments: "Payment",
  payment_allocations: "Payment applied",
  payment_refunds: "Refund",
  expense_categories: "Expense category",
  expenses: "Expense",
};

export const entityLabel = (t: string) => ENTITY_LABELS[t] ?? t.replace(/_/g, " ");

/** Short human description of an audit entry. */
export function describeAudit(row: { action: string; entity_type: string; new_data: unknown; old_data: unknown }) {
  const n = (row.new_data ?? {}) as Record<string, unknown>;
  const o = (row.old_data ?? {}) as Record<string, unknown>;
  const label = entityLabel(row.entity_type);
  if (row.entity_type === "organization_invitations") {
    if (row.action === "insert") return `Invited ${n.email}`;
    if (n.status !== o.status) return `Invitation for ${n.email} ${n.status}`;
  }
  if (row.entity_type === "organization_members" && row.action === "update" && n.status !== o.status) {
    return `Member ${n.status === "disabled" ? "disabled" : "re-enabled"}`;
  }
  if (row.entity_type === "member_roles") return row.action === "insert" ? "Role assigned" : row.action === "delete" ? "Role removed" : "Role changed";
  if (row.entity_type === "subscriptions" && row.action === "insert") return `Subscription started (${n.status})`;
  if (row.entity_type === "organizations" && n.status !== o.status && row.action === "update") return `Organization ${n.status}`;
  if (row.entity_type === "hostels" && row.action === "insert") return `Branch ${n.name} created`;
  if (row.entity_type === "rooms" && row.action === "insert") return `Room ${n.room_number} created`;
  if (row.entity_type === "beds" && row.action === "update" && n.status !== o.status) return `Bed marked ${n.status}`;
  if (row.entity_type === "bed_allocations") {
    if (row.action === "insert") return "Bed allocated";
    if (n.status === "ended" && o.status === "active") return "Allocation ended";
  }
  if (row.entity_type === "bed_reservations") {
    if (row.action === "insert") return "Bed reserved";
    if (n.status !== o.status) return `Reservation ${n.status}`;
  }
  if (row.entity_type === "residents" && row.action === "insert") return `Resident ${n.full_name} added`;
  if (row.entity_type === "invoices") {
    if (row.action === "update" && n.status !== o.status) {
      if (o.status === "draft") return `Invoice ${n.invoice_number} issued`;
      return `Invoice ${n.invoice_number} ${String(n.status).replace(/_/g, " ")}`;
    }
    if (row.action === "update") return `Invoice ${n.invoice_number} updated`;
  }
  if (row.entity_type === "payments") {
    if (row.action === "insert") return `Payment ${n.receipt_number} recorded`;
    if (n.status === "voided" && o.status !== "voided") return `Payment ${n.receipt_number} voided`;
  }
  if (row.entity_type === "payment_refunds" && row.action === "insert") return `Refund ${n.refund_number} recorded`;
  if (row.entity_type === "security_deposits" && row.action === "update" && n.status !== o.status) return `Deposit ${n.status}`;
  if (row.entity_type === "late_fees") return row.action === "insert" ? "Late fee added" : n.waived_at && !o.waived_at ? "Late fee waived" : "Late fee updated";
  const verb = row.action === "insert" ? "created" : row.action === "delete" ? "deleted" : "updated";
  return `${label} ${verb}`;
}
