import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STYLES: Record<string, string> = {
  active: "bg-green-100 text-green-700 border-green-200",
  accepted: "bg-green-100 text-green-700 border-green-200",
  trialing: "bg-blue-100 text-blue-700 border-blue-200",
  pending: "bg-orange-100 text-orange-700 border-orange-200",
  past_due: "bg-orange-100 text-orange-700 border-orange-200",
  suspended: "bg-red-100 text-red-700 border-red-200",
  disabled: "bg-slate-100 text-slate-600 border-slate-200",
  cancelled: "bg-slate-100 text-slate-600 border-slate-200",
  revoked: "bg-slate-100 text-slate-600 border-slate-200",
  expired: "bg-red-100 text-red-700 border-red-200",
  available: "bg-green-100 text-green-700 border-green-200",
  occupied: "bg-blue-100 text-blue-700 border-blue-200",
  reserved: "bg-orange-100 text-orange-700 border-orange-200",
  blocked: "bg-slate-100 text-slate-600 border-slate-200",
  maintenance: "bg-red-100 text-red-700 border-red-200",
  under_setup: "bg-orange-100 text-orange-700 border-orange-200",
  inactive: "bg-slate-100 text-slate-600 border-slate-200",
  ended: "bg-slate-100 text-slate-600 border-slate-200",
  left: "bg-slate-100 text-slate-600 border-slate-200",
  converted: "bg-green-100 text-green-700 border-green-200",
  completed: "bg-green-100 text-green-700 border-green-200",
  rejected: "bg-red-100 text-red-700 border-red-200",
  pass: "bg-green-100 text-green-700 border-green-200",
  minor_issues: "bg-orange-100 text-orange-700 border-orange-200",
  fail: "bg-red-100 text-red-700 border-red-200",
  draft: "bg-orange-100 text-orange-700 border-orange-200",
  verified: "bg-green-100 text-green-700 border-green-200",
  unverified: "bg-orange-100 text-orange-700 border-orange-200",
  issued: "bg-blue-100 text-blue-700 border-blue-200",
  partially_paid: "bg-orange-100 text-orange-700 border-orange-200",
  paid: "bg-green-100 text-green-700 border-green-200",
  overdue: "bg-red-100 text-red-700 border-red-200",
  voided: "bg-slate-100 text-slate-600 border-slate-200",
  held: "bg-blue-100 text-blue-700 border-blue-200",
  settled: "bg-slate-100 text-slate-600 border-slate-200",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("capitalize", STYLES[status] ?? "bg-slate-100 text-slate-700", className)}>
      {status.replace(/_/g, " ")}
    </Badge>
  );
}
