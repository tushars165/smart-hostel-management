import type { Enums, Tables } from "@/integrations/supabase/types";

export type Hostel = Tables<"hostels">;
export type Floor = Tables<"floors">;
export type Room = Tables<"rooms">;
export type Bed = Tables<"beds">;
export type RoomType = Tables<"room_types">;
export type Resident = Tables<"residents">;
export type BedStatus = Enums<"bed_status">;
export type RoomSharing = Enums<"room_sharing">;
export type HostelType = Enums<"hostel_type">;
export type WashroomType = Enums<"washroom_type">;

export const HOSTEL_TYPES: { value: HostelType; label: string }[] = [
  { value: "boys", label: "Boys" },
  { value: "girls", label: "Girls" },
  { value: "co_living", label: "Co-living" },
  { value: "working_professionals", label: "Working professionals" },
  { value: "other", label: "Other" },
];
export const hostelTypeLabel = (t: string) => HOSTEL_TYPES.find((x) => x.value === t)?.label ?? t;

/** Sharing types and the bed count each implies (null = any). */
export const SHARING: { value: RoomSharing; label: string; capacity: number | null }[] = [
  { value: "single", label: "Single occupancy", capacity: 1 },
  { value: "double", label: "Double sharing", capacity: 2 },
  { value: "triple", label: "Triple sharing", capacity: 3 },
  { value: "four", label: "Four sharing", capacity: 4 },
  { value: "dormitory", label: "Dormitory", capacity: null },
  { value: "private", label: "Private room", capacity: null },
];
export const sharingLabel = (s: string) => SHARING.find((x) => x.value === s)?.label ?? s;

export const WASHROOMS: { value: WashroomType; label: string }[] = [
  { value: "attached", label: "Attached" },
  { value: "common", label: "Common" },
  { value: "shared", label: "Shared" },
];

export const BED_STATUS: Record<BedStatus, { label: string; dot: string; chip: string }> = {
  available: { label: "Available", dot: "bg-green-500", chip: "border-green-200 bg-green-50 text-green-700" },
  reserved: { label: "Reserved", dot: "bg-orange-400", chip: "border-orange-200 bg-orange-50 text-orange-700" },
  occupied: { label: "Occupied", dot: "bg-blue-600", chip: "border-blue-200 bg-blue-50 text-blue-700" },
  blocked: { label: "Blocked", dot: "bg-slate-400", chip: "border-slate-200 bg-slate-100 text-slate-600" },
  maintenance: { label: "Maintenance", dot: "bg-red-500", chip: "border-red-200 bg-red-50 text-red-700" },
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface OccupancyRow {
  hostel_id: string;
  name: string;
  code: string;
  city: string | null;
  status: string;
  rooms: number;
  beds: number;
  occupied: number;
  reserved: number;
  available: number;
  unavailable: number;
}

export const occupancyPct = (o: { beds: number; occupied: number }) => (o.beds ? Math.round((o.occupied / o.beds) * 100) : 0);

/** Empty strings from forms become null for the database. */
export function nullify<T extends Record<string, unknown>>(v: T): T {
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" && x.trim() === "" ? null : x])) as T;
}
