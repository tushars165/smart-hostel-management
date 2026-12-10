import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

interface Props {
  label: string;
  value: string | number;
  icon: LucideIcon;
  hint?: string;
  /** Usage against a plan limit; null limit = unlimited. */
  limit?: number | null;
  tone?: "default" | "success" | "warning" | "danger";
}

const tones = {
  default: "bg-primary/10 text-primary",
  success: "bg-green-100 text-success",
  warning: "bg-orange-100 text-warning",
  danger: "bg-red-100 text-destructive",
};

export function StatCard({ label, value, icon: Icon, hint, limit, tone = "default" }: Props) {
  const pct = typeof value === "number" && limit ? Math.min(100, (value / limit) * 100) : null;
  return (
    <Card className="gap-0 rounded-xl py-0 shadow-sm">
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {value}
              {limit !== undefined && (
                <span className="ml-1 text-sm font-normal text-muted-foreground">/ {limit === null ? "∞" : limit}</span>
              )}
            </p>
          </div>
          <div className={cn("flex size-10 items-center justify-center rounded-lg", tones[tone])}>
            <Icon className="size-5" />
          </div>
        </div>
        {pct !== null && <Progress value={pct} className={cn("mt-3 h-1.5", pct >= 90 && "[&>div]:bg-destructive")} />}
        {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
