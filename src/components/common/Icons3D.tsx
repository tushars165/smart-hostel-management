import { useId } from "react";
import {
  Activity, AlertTriangle, BarChart3, BedDouble, Bell, Building, Building2, CalendarClock,
  ClipboardCheck, ClipboardList, CreditCard, DoorOpen, FileText, Gavel, Globe, Landmark, Layers,
  LayoutDashboard, LogOut, MapPin, Megaphone, Package, QrCode, Receipt, ScrollText, Settings,
  ShieldCheck, Soup, Sparkles, Star, UserCheck, UserCog, Users, UsersRound, UtensilsCrossed,
  Wallet, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface Icon3DProps {
  className?: string;
}

/** Smooth duotone-solid treatment over Lucide icons for crisp sidebar & UI controls. */
export function SmoothSolidIcon({
  icon: Icon,
  className,
  filled = true,
}: {
  icon: LucideIcon;
  className?: string;
  filled?: boolean;
}) {
  return (
    <Icon
      className={cn("shrink-0 transition-transform duration-200", className)}
      strokeWidth={2.1}
      fill={filled ? "currentColor" : "none"}
      fillOpacity={filled ? 0.22 : 0}
    />
  );
}

/** 3D glossy Hostel Building icon */
export function Hostel3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-front`} x1="4" y1="4" x2="26" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="55%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
        <linearGradient id={`${id}-side`} x1="22" y1="9" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#312e81" />
          <stop offset="100%" stopColor="#1e1b4b" />
        </linearGradient>
        <linearGradient id={`${id}-roof`} x1="4" y1="3" x2="29" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#bae6fd" />
          <stop offset="100%" stopColor="#60a5fa" />
        </linearGradient>
      </defs>
      <ellipse cx="18" cy="32.5" rx="13" ry="2.2" fill="#0f172a" fillOpacity="0.16" />
      <path d="M23 9.5L31 12.5V30.5L23 32V9.5Z" fill={`url(#${id}-side)`} />
      <rect x="6" y="7" width="17" height="25" rx="3" fill={`url(#${id}-front)`} />
      <path d="M5.5 7.5C5.5 5.6 7 4.2 8.9 4.5L23 7L31 12.2L23 9.8L5.5 7.5Z" fill={`url(#${id}-roof)`} />
      <rect x="9.5" y="11" width="3.8" height="3.8" rx="1" fill="#e0f2fe" />
      <rect x="15.7" y="11" width="3.8" height="3.8" rx="1" fill="#fef08a" />
      <rect x="9.5" y="17" width="3.8" height="3.8" rx="1" fill="#fef08a" />
      <rect x="15.7" y="17" width="3.8" height="3.8" rx="1" fill="#e0f2fe" />
      <rect x="12" y="24" width="5" height="8" rx="1.4" fill="#1e3a8a" />
      <rect x="25.5" y="14.5" width="3" height="2.8" rx="0.8" fill="#818cf8" fillOpacity="0.8" />
      <rect x="25.5" y="19.5" width="3" height="2.8" rx="0.8" fill="#818cf8" fillOpacity="0.6" />
    </svg>
  );
}

/** 3D Dashboard Bento Grid icon */
export function Dashboard3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-a`} x1="4" y1="4" x2="17" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="19" y1="4" x2="32" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#a5b4fc" />
          <stop offset="100%" stopColor="#4f46e5" />
        </linearGradient>
        <linearGradient id={`${id}-c`} x1="19" y1="18" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="12.5" height="15.5" rx="3.5" fill={`url(#${id}-a)`} />
      <rect x="19.5" y="4" width="12.5" height="10.5" rx="3.5" fill={`url(#${id}-b)`} />
      <rect x="4" y="22.5" width="12.5" height="9.5" rx="3.5" fill={`url(#${id}-b)`} />
      <rect x="19.5" y="17.5" width="12.5" height="14.5" rx="3.5" fill={`url(#${id}-c)`} />
      <path d="M6.5 6.8H14" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M22 20.2H29.5" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** 3D Bed / Room Capacity icon */
export function Bed3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-frame`} x1="4" y1="14" x2="32" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
        <linearGradient id={`${id}-blanket`} x1="12" y1="15" x2="31" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="100%" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <ellipse cx="18" cy="31" rx="13" ry="2" fill="#0f172a" fillOpacity="0.14" />
      <rect x="5" y="8" width="4" height="21" rx="1.8" fill="#1e3a8a" />
      <rect x="27" y="17" width="4" height="12" rx="1.8" fill="#1e3a8a" />
      <rect x="6" y="19" width="25" height="7" rx="2.5" fill={`url(#${id}-frame)`} />
      <rect x="9" y="12.5" width="7.5" height="5" rx="2" fill="#f8fafc" />
      <path d="M15 14.5C15 13.4 15.9 12.5 17 12.5H27.5C29.4 12.5 31 14.1 31 16V20.5H15V14.5Z" fill={`url(#${id}-blanket)`} />
      <path d="M17.5 14.8H27" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** 3D Door / Rooms icon */
export function Door3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-door`} x1="8" y1="4" x2="26" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <ellipse cx="18" cy="32.5" rx="11" ry="1.8" fill="#0f172a" fillOpacity="0.15" />
      <rect x="7" y="4.5" width="22" height="27" rx="3.5" fill="#312e81" />
      <path d="M9.5 6.5L23.5 4.8C24.8 4.6 26 5.7 26 7V29.5C26 30.8 24.8 31.8 23.5 31.6L9.5 29.8V6.5Z" fill={`url(#${id}-door)`} />
      <circle cx="22" cy="18" r="1.8" fill="#fde047" />
      <path d="M12.5 9.5V26.5" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** 3D Residents / People icon */
export function Users3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-p1`} x1="6" y1="6" x2="22" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id={`${id}-p2`} x1="18" y1="10" x2="32" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5eead4" />
          <stop offset="100%" stopColor="#0d9488" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="13" r="4.2" fill={`url(#${id}-p2)`} />
      <path d="M17.5 28C17.5 23.6 20.5 20.5 24.5 20.5C28.5 20.5 31.5 23.6 31.5 28V29.5H17.5V28Z" fill={`url(#${id}-p2)`} />
      <circle cx="14" cy="11.5" r="5.2" fill={`url(#${id}-p1)`} />
      <path d="M4.5 29.5C4.5 23.8 8.7 19.5 14 19.5C19.3 19.5 23.5 23.8 23.5 29.5V31H4.5V29.5Z" fill={`url(#${id}-p1)`} />
      <path d="M11 8.6C12 7.8 13.5 7.6 14.8 8" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** 3D Wallet / Finance icon */
export function Wallet3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-w`} x1="4" y1="9" x2="31" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
        <linearGradient id={`${id}-coin`} x1="20" y1="4" x2="30" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="9.5" r="4.8" fill={`url(#${id}-coin)`} />
      <rect x="4.5" y="10" width="25" height="19.5" rx="4.5" fill={`url(#${id}-w)`} />
      <rect x="7" y="12.5" width="14" height="2" rx="1" fill="#ffffff" fillOpacity="0.45" />
      <rect x="21" y="17" width="10.5" height="6.5" rx="2.5" fill="#065f46" />
      <circle cx="24.5" cy="20.2" r="1.4" fill="#a7f3d0" />
    </svg>
  );
}

/** 3D Alert / Violation icon */
export function Alert3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-al`} x1="6" y1="5" x2="30" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fb7185" />
          <stop offset="55%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#b91c1c" />
        </linearGradient>
      </defs>
      <path d="M15.4 6.6C16.6 4.5 19.4 4.5 20.6 6.6L31 25C32.2 27.1 30.7 29.8 28.4 29.8H7.6C5.3 29.8 3.8 27.1 5 25L15.4 6.6Z" fill={`url(#${id}-al)`} />
      <rect x="16.7" y="12.5" width="2.6" height="8.5" rx="1.3" fill="#ffffff" />
      <circle cx="18" cy="24.6" r="1.6" fill="#ffffff" />
    </svg>
  );
}

/** 3D Gate / QR Security icon */
export function QrShield3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-qr`} x1="5" y1="4" x2="31" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect x="5" y="5" width="26" height="26" rx="6.5" fill={`url(#${id}-qr)`} />
      <rect x="9.5" y="9.5" width="6.5" height="6.5" rx="1.6" stroke="#ffffff" strokeWidth="2" />
      <rect x="20" y="9.5" width="6.5" height="6.5" rx="1.6" stroke="#ffffff" strokeWidth="2" />
      <rect x="9.5" y="20" width="6.5" height="6.5" rx="1.6" stroke="#ffffff" strokeWidth="2" />
      <rect x="20" y="20" width="2.8" height="2.8" rx="0.7" fill="#67e8f9" />
      <rect x="23.8" y="23.8" width="2.8" height="2.8" rx="0.7" fill="#ffffff" />
    </svg>
  );
}

/** 3D Kitchen / Dining icon */
export function Kitchen3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-dome`} x1="6" y1="10" x2="30" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fdba74" />
          <stop offset="100%" stopColor="#ea580c" />
        </linearGradient>
      </defs>
      <circle cx="18" cy="9.5" r="2.3" fill="#f97316" />
      <path d="M6.5 24C6.5 16.8 11.6 11.5 18 11.5C24.4 11.5 29.5 16.8 29.5 24H6.5Z" fill={`url(#${id}-dome)`} />
      <rect x="4.5" y="24.5" width="27" height="4" rx="2" fill="#9a3412" />
      <path d="M12 16.2C13.2 14.8 15 14 17 13.8" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** 3D Wrench / Maintenance icon */
export function Wrench3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-wr`} x1="5" y1="5" x2="31" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94a3b8" />
          <stop offset="100%" stopColor="#334155" />
        </linearGradient>
      </defs>
      <rect x="5" y="5" width="26" height="26" rx="7" fill={`url(#${id}-wr)`} />
      <path d="M22.5 11.5C20.6 10.6 18.2 11.1 16.8 12.8C15.6 14.3 15.5 16.3 16.3 17.8L10.6 23.5C9.9 24.2 9.9 25.3 10.6 26C11.3 26.7 12.4 26.7 13.1 26L18.8 20.3C20.3 21.1 22.3 21 23.8 19.8C25.5 18.4 26 16 25.1 14.1L22.3 16.9L19.7 14.3L22.5 11.5Z" fill="#f8fafc" />
    </svg>
  );
}

/** 3D Bell / Notifications icon */
export function Bell3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-6 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-bl`} x1="8" y1="5" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="60%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <circle cx="18" cy="28.5" r="2.8" fill="#b45309" />
      <path d="M18 6C13.3 6 9.8 9.6 9.8 14.3V19.2L7.5 23.4C7.1 24.2 7.7 25.2 8.6 25.2H27.4C28.3 25.2 28.9 24.2 28.5 23.4L26.2 19.2V14.3C26.2 9.6 22.7 6 18 6Z" fill={`url(#${id}-bl)`} />
      <path d="M13.5 10.5C14.4 9.3 15.8 8.7 17.3 8.6" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** 3D Location Pin icon */
export function Location3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-pin`} x1="8" y1="4" x2="28" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <ellipse cx="18" cy="31.5" rx="7" ry="1.8" fill="#0f172a" fillOpacity="0.16" />
      <path d="M18 4.5C12.2 4.5 7.5 9.1 7.5 14.8C7.5 22 18 30.5 18 30.5C18 30.5 28.5 22 28.5 14.8C28.5 9.1 23.8 4.5 18 4.5Z" fill={`url(#${id}-pin)`} />
      <circle cx="18" cy="14.5" r="4.2" fill="#ffffff" />
    </svg>
  );
}

/** 3D Compliance Shield icon */
export function Shield3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-sh`} x1="6" y1="4" x2="30" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <path d="M18 4.5L29 8.8V16.8C29 23.6 24.3 29.2 18 31.5C11.7 29.2 7 23.6 7 16.8V8.8L18 4.5Z" fill={`url(#${id}-sh)`} />
      <path d="M13.5 18L16.5 21L22.8 14.5" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 3D Analytics Chart icon */
export function Chart3DIcon({ className }: Icon3DProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-7 shrink-0 drop-shadow-sm", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-c1`} x1="6" y1="18" x2="12" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id={`${id}-c2`} x1="15" y1="12" x2="21" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id={`${id}-c3`} x1="24" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6ee7b7" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      <rect x="6" y="18" width="6" height="12" rx="2.2" fill={`url(#${id}-c1)`} />
      <rect x="15" y="12" width="6" height="18" rx="2.2" fill={`url(#${id}-c2)`} />
      <rect x="24" y="6" width="6" height="24" rx="2.2" fill={`url(#${id}-c3)`} />
    </svg>
  );
}

const DOMAIN_3D_MAP = new Map<LucideIcon, (props: Icon3DProps) => React.ReactElement>([
  [Building2, Hostel3DIcon],
  [Building, Hostel3DIcon],
  [Globe, Hostel3DIcon],
  [LayoutDashboard, Dashboard3DIcon],
  [BedDouble, Bed3DIcon],
  [Layers, Bed3DIcon],
  [DoorOpen, Door3DIcon],
  [ClipboardList, Door3DIcon],
  [Users, Users3DIcon],
  [UsersRound, Users3DIcon],
  [UserCheck, Users3DIcon],
  [UserCog, Users3DIcon],
  [Wallet, Wallet3DIcon],
  [CreditCard, Wallet3DIcon],
  [Receipt, Wallet3DIcon],
  [Landmark, Wallet3DIcon],
  [AlertTriangle, Alert3DIcon],
  [Gavel, Alert3DIcon],
  [QrCode, QrShield3DIcon],
  [Activity, QrShield3DIcon],
  [LogOut, QrShield3DIcon],
  [CalendarClock, QrShield3DIcon],
  [UtensilsCrossed, Kitchen3DIcon],
  [Soup, Kitchen3DIcon],
  [Package, Kitchen3DIcon],
  [Star, Kitchen3DIcon],
  [Wrench, Wrench3DIcon],
  [Sparkles, Wrench3DIcon],
  [Settings, Wrench3DIcon],
  [Bell, Bell3DIcon],
  [Megaphone, Bell3DIcon],
  [MapPin, Location3DIcon],
  [ShieldCheck, Shield3DIcon],
  [ClipboardCheck, Shield3DIcon],
  [ScrollText, Shield3DIcon],
  [BarChart3, Chart3DIcon],
  [FileText, Chart3DIcon],
]);

/** Renders a matching 3D domain icon when available, falling back to a smooth duotone-solid icon. */
export function DomainIcon3D({
  icon,
  className,
  fallbackClassName,
}: {
  icon: LucideIcon;
  className?: string;
  fallbackClassName?: string;
}) {
  const Icon3D = DOMAIN_3D_MAP.get(icon);
  if (Icon3D) {
    return <Icon3D className={className} />;
  }
  return <SmoothSolidIcon icon={icon} className={fallbackClassName} />;
}
