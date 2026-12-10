import type { Database } from "@/integrations/supabase/types";
import type { SectorThemeKey } from "@/lib/themes";

export type RoleKey =
  | "org_owner" | "org_admin" | "accountant" | "hostel_admin" | "warden"
  | "security_guard" | "kitchen_manager" | "maintenance_staff" | "resident" | "guardian";

export type RoleScope = Database["public"]["Enums"]["role_scope"];
export type OrganizationStatus = Database["public"]["Enums"]["organization_status"];
export type SubscriptionStatus = Database["public"]["Enums"]["subscription_status"];

export interface RoleAssignment {
  key: RoleKey;
  name: string;
  scope: RoleScope;
  hostel_id: string | null;
}

export interface OrgMembership {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  status_reason: string | null;
  theme_key?: SectorThemeKey;
  member_id: string;
  subscription_active: boolean;
  roles: RoleAssignment[];
  permissions: string[];
}

export interface MyContext {
  user_id: string;
  is_platform_admin: boolean;
  platform_theme_key?: SectorThemeKey;
  profile: Database["public"]["Tables"]["profiles"]["Row"] | null;
  organizations: OrgMembership[];
}

export interface OrgUsage {
  hostels: number;
  rooms: number;
  residents: number;
  beds: number;
  occupied_beds: number;
  staff: number;
  pending_staff_invitations: number;
  storage_mb: number;
}

export interface OrgOverview {
  usage: OrgUsage;
  subscription: null | {
    status: SubscriptionStatus;
    trial_ends_at: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    plan: {
      code: string; name: string;
      max_hostels: number | null; max_rooms: number | null; max_residents: number | null;
      max_staff: number | null; max_storage_mb: number | null;
    };
  };
  members_by_role: { role: string; count: number }[];
  pending_invitations: number;
}

export interface PlatformOverview {
  organizations: number;
  active_subscriptions?: number;
  organizations_by_status: Record<string, number>;
  users: number;
  subscriptions_by_plan: { plan: string; status: string; count: number }[];
  signups_by_month: { month: string; count: number }[];
}
