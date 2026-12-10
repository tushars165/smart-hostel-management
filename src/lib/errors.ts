/** Turn a Supabase/Postgres error into a sentence a user can act on. */
export function errorMessage(error: unknown): string {
  if (!error) return "Something went wrong";
  const e = error as { message?: string; code?: string };
  if (e.code === "42501" && /permission denied/i.test(e.message ?? "")) {
    return "You don't have permission to do this.";
  }
  if (e.code === "PGRST301" || /JWT expired/i.test(e.message ?? "")) {
    return "Your session has expired. Please sign in again.";
  }
  if (e.code === "23505") {
    if (/hostels_organization_id_code_key/.test(e.message ?? "")) return "Another branch already uses that branch code.";
    if (/rooms_hostel_id_room_number_key/.test(e.message ?? "")) return "That room number already exists in this branch.";
    if (/floors_hostel_id_floor_number_key/.test(e.message ?? "")) return "That floor number already exists in this branch.";
    if (/residents_org_phone_uq/.test(e.message ?? "")) return "A resident with that phone number already exists.";
    if (/room_types_organization_id_name_key/.test(e.message ?? "")) return "A room type with that name already exists.";
    if (/guardians_organization_id_phone_key/.test(e.message ?? "")) return "A guardian with that phone number already exists. Link them under \"Already on file\".";
    if (/resident_agreements_one_active/.test(e.message ?? "")) return "This resident already has an active agreement. End it first.";
    if (/resident_guardians_one_primary/.test(e.message ?? "")) return "This resident already has a primary guardian.";
    if (/payments_unique_reference/.test(e.message ?? "")) return "A payment with this transaction reference is already recorded. Check the payments list before recording it again.";
    if (/invoices_one_monthly_per_period/.test(e.message ?? "")) return "This resident already has a monthly invoice for that month.";
    if (/security_deposits_one_open/.test(e.message ?? "")) return "This resident already has an open deposit.";
    if (/tax_rates_organization_id_name_key/.test(e.message ?? "")) return "A tax rate with that name already exists.";
    if (/fee_categories_organization_id_name_key/.test(e.message ?? "")) return "A charge with that name already exists.";
    if (/expense_categories_organization_id_name_key/.test(e.message ?? "")) return "An expense category with that name already exists.";
    return "That already exists.";
  }
  if (e.code === "23503") return "This is still in use by other records, so it can't be removed. Mark it inactive instead.";
  if (e.code === "23514") {
    if (/sharing_capacity/.test(e.message ?? "")) return "The number of beds doesn't match the sharing type.";
    if (/receipt_prefix/.test(e.message ?? "")) return "The receipt prefix can use capital letters, digits and dashes (up to 10).";
    return "Some values are outside the allowed range.";
  }
  if (e.code === "42501" && /row-level security/i.test(e.message ?? "")) {
    return "You don't have permission to do this in this branch.";
  }
  return e.message || "Something went wrong";
}

/** Throw Supabase `{ error }` results so TanStack Query treats them as failures. */
export function unwrap<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw result.error;
  return result.data as NonNullable<T>;
}
