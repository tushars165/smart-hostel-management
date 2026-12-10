import { differenceInCalendarDays, format, formatDistanceToNow } from "date-fns";

export const fmtDate = (d: string | null | undefined) => (d ? format(new Date(d), "dd MMM yyyy") : "—");
export const fmtDateTime = (d: string | null | undefined) => (d ? format(new Date(d), "dd MMM yyyy, HH:mm") : "—");
export const fromNow = (d: string) => formatDistanceToNow(new Date(d), { addSuffix: true });
export const daysUntil = (d: string) => differenceInCalendarDays(new Date(d), new Date());

export function fmtMoney(amount: number | null | undefined, currency = "INR") {
  if (amount === null || amount === undefined) return "Not set";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
}

export const initials = (name: string | null | undefined, fallback = "?") =>
  (name || fallback)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
