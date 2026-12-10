import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { DomainIcon3D } from "@/components/common/Icons3D";

export function PageHeader({
  title,
  description,
  actions,
  icon,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        {icon && (
          <div className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-[#eef1fd] sm:flex">
            <DomainIcon3D icon={icon} className="size-6" fallbackClassName="size-5 text-primary" />
          </div>
        )}
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-slate-800">{title}</h1>
          {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        <nav aria-label="Breadcrumb" className="hidden items-center gap-1 text-xs text-muted-foreground lg:flex">
          <Link to="/" className="hover:text-primary">HostelHub</Link>
          <ChevronRight className="size-3.5 opacity-60" />
          <span className="font-medium text-slate-600">{title}</span>
        </nav>
      </div>
    </div>
  );
}
