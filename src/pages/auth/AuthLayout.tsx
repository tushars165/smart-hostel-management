import type { ReactNode } from "react";
import { Building2, CheckCircle2 } from "lucide-react";

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2 text-white">
          <div className="flex size-9 items-center justify-center rounded-lg bg-sidebar-primary">
            <Building2 className="size-5" />
          </div>
          <span className="text-lg font-semibold">HostelHub</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-3xl font-semibold leading-tight text-white">Run every hostel branch from one place.</h2>
          <ul className="mt-6 space-y-3 text-sm">
            {["Separate, secure data for every organization", "Roles for owners, wardens, accountants and guards",
              "Branch-level access you control"].map((t) => (
              <li key={t} className="flex items-center gap-2"><CheckCircle2 className="size-4 text-sidebar-primary" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-sidebar-foreground/50">© {new Date().getFullYear()} HostelHub</p>
      </div>
      <div className="flex items-center justify-center bg-white p-6">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
