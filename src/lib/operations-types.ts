import type { Enums, Tables } from "@/integrations/supabase/types";

export type MealSlot = Enums<"meal_slot">;
export type DietType = Enums<"diet_type">;
export type InventoryCategory = Enums<"inventory_category">;
export type InventoryTxnType = Enums<"inventory_txn_type">;
export type FoodExpenseCategory = Enums<"food_expense_category">;
export type MaintenanceCategory = Enums<"maintenance_category">;
export type MaintenancePriority = Enums<"maintenance_priority">;
export type MaintenanceStatus = Enums<"maintenance_status">;
export type StaffDepartment = Enums<"staff_department">;
export type ShiftName = Enums<"shift_name">;
export type ShiftAttendanceStatus = Enums<"shift_attendance_status">;

export type MealPlan = Tables<"meal_plans">;
export type ResidentMealSubscription = Tables<"resident_meal_subscriptions">;
export type FoodMenu = Tables<"food_menus">;
export type InventoryItem = Tables<"inventory_items">;
export type InventoryTransaction = Tables<"inventory_transactions">;
export type FoodExpense = Tables<"food_expenses">;
export type MaintenanceRequest = Tables<"maintenance_requests">;
export type MaintenanceUpdate = Tables<"maintenance_updates">;
export type Visitor = Tables<"visitors">;
export type VisitorLog = Tables<"visitor_logs">;
export type StaffProfile = Tables<"staff_profiles">;
export type StaffShift = Tables<"staff_shifts">;

export const MEAL_SLOTS: { value: MealSlot; label: string }[] = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "snacks", label: "Snacks" },
  { value: "dinner", label: "Dinner" },
];

export const DIET_TYPES: { value: DietType; label: string }[] = [
  { value: "veg", label: "Vegetarian" },
  { value: "non_veg", label: "Non-vegetarian" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "vegan", label: "Vegan" },
  { value: "jain", label: "Jain" },
];

export const INVENTORY_CATEGORIES: { value: InventoryCategory; label: string }[] = [
  { value: "grains", label: "Grains & pulses" },
  { value: "vegetables", label: "Vegetables & fruits" },
  { value: "dairy", label: "Dairy" },
  { value: "spices", label: "Spices & oil" },
  { value: "beverages", label: "Beverages" },
  { value: "cleaning", label: "Cleaning" },
  { value: "packaging", label: "Packaging" },
  { value: "other", label: "Other" },
];

export const FOOD_EXPENSE_CATEGORIES: { value: FoodExpenseCategory; label: string }[] = [
  { value: "groceries", label: "Groceries" },
  { value: "vegetables", label: "Vegetables" },
  { value: "dairy", label: "Dairy" },
  { value: "gas_fuel", label: "Gas & fuel" },
  { value: "catering", label: "Catering" },
  { value: "utensils", label: "Utensils" },
  { value: "other", label: "Other" },
];

export const MAINTENANCE_CATEGORIES: { value: MaintenanceCategory; label: string }[] = [
  { value: "electrical", label: "Electrical" },
  { value: "plumbing", label: "Plumbing" },
  { value: "furniture", label: "Furniture" },
  { value: "cleaning", label: "Cleaning" },
  { value: "internet", label: "Internet / Wi-Fi" },
  { value: "ac", label: "AC / Cooling" },
  { value: "washroom", label: "Washroom" },
  { value: "other", label: "Other" },
];

export const MAINTENANCE_PRIORITIES: { value: MaintenancePriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

export const STAFF_DEPARTMENTS: { value: StaffDepartment; label: string }[] = [
  { value: "administration", label: "Administration" },
  { value: "warden", label: "Warden" },
  { value: "security", label: "Security" },
  { value: "kitchen", label: "Kitchen & Mess" },
  { value: "maintenance", label: "Maintenance" },
  { value: "housekeeping", label: "Housekeeping" },
  { value: "accounts", label: "Accounts" },
  { value: "other", label: "Other" },
];

export const SHIFT_NAMES: { value: ShiftName; label: string }[] = [
  { value: "morning", label: "Morning" },
  { value: "evening", label: "Evening" },
  { value: "night", label: "Night" },
  { value: "general", label: "General" },
];

export const mealSlotLabel = (v: string) => MEAL_SLOTS.find((s) => s.value === v)?.label ?? v;
export const dietTypeLabel = (v: string) => DIET_TYPES.find((d) => d.value === v)?.label ?? v;
export const invCategoryLabel = (v: string) => INVENTORY_CATEGORIES.find((c) => c.value === v)?.label ?? v;
export const maintCategoryLabel = (v: string) => MAINTENANCE_CATEGORIES.find((c) => c.value === v)?.label ?? v;
export const deptLabel = (v: string) => STAFF_DEPARTMENTS.find((d) => d.value === v)?.label ?? v;

export interface OperationsSummary {
  low_stock_items: number;
  today_meals_served: number;
  open_maintenance: number;
  resolved_maintenance: number;
  visitors_inside: number;
  today_visitors: number;
  today_shifts: number;
}

export interface ResidentOperationsPortal {
  organization_id: string;
  resident_id: string;
  hostel_id: string;
  room_id: string | null;
  food_preference: { diet_type: DietType; allergies: string | null; spice_level: string | null; notes: string | null } | null;
  meal_subscription: { plan_name: string; monthly_charge: number; status: string } | null;
  menus: {
    id: string;
    menu_date: string;
    meal_slot: MealSlot;
    items: string;
    veg_items: string | null;
    non_veg_items: string | null;
    is_special: boolean;
  }[];
  maintenance: {
    id: string;
    request_number: string;
    category: MaintenanceCategory;
    priority: MaintenancePriority;
    title: string;
    description: string;
    status: MaintenanceStatus;
    resolution_summary: string | null;
    created_at: string;
    updates: { status_to: MaintenanceStatus; notes: string; photo_path: string | null; created_at: string }[];
  }[];
}
