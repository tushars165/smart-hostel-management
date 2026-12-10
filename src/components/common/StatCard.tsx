import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { DomainIcon3D } from "@/components/common/Icons3D";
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
  default: "bg-[#eef1fd] text-[#5b6be1]",
  success: "bg-[#e7f8ef] text-[#10b981]",
  warning: "bg-[#fff5e6] text-[#f59e0b]",
  danger: "bg-[#ffecee] text-[#ef4444]",
};

export function StatCard({ label, value, icon: Icon, hint, limit, tone = "default" }: Props) {
  const pct = typeof value === "number" && limit ? Math.min(100, (value / limit) * 100) : null;
  return (
    <Card className="group gap-0 rounded-xl border-border/80 bg-white py-0 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-4">
          <div
            className={cn(
              "flex size-12 shrink-0 items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-105",
              tones[tone],
            )}
          >
            <DomainIcon3D icon={Icon} className="size-7" fallbackClassName="size-5" />
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[22px] leading-tight font-semibold tracking-tight tabular-nums text-slate-800">
              {value}
              {limit !== undefined && (
                <span className="ml-1 text-sm font-normal text-muted-foreground">/ {limit === null ? "∞" : limit}</span>
              )}
            </p>
            <p className="mt-1 truncate text-[13px] font-medium text-muted-foreground">{label}</p>
          </div>
        </div>
        {pct !== null && <Progress value={pct} className={cn("mt-3.5 h-1.5", pct >= 90 && "[&>div]:bg-destructive")} />}
        {hint && <p className="mt-2 text-right text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
