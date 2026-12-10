export type SectorThemeKey =
  | "college_hostel"
  | "coaching_hostel"
  | "corporate_pg"
  | "private_rooms"
  | "government_hostel"
  | "private_residence";

export interface SectorTheme {
  key: SectorThemeKey;
  name: string;
  category: string;
  shortLabel: string;
  description: string;
  audience: string;
  swatches: {
    sidebarFrom: string;
    sidebarTo: string;
    headerFrom: string;
    headerTo: string;
    primary: string;
    background: string;
    accent: string;
    accentForeground: string;
    sidebar: string;
    sidebarPrimary: string;
  };
}

export const SECTOR_THEMES: SectorTheme[] = [
  {
    key: "college_hostel",
    name: "College & University Hostels",
    category: "Educational",
    shortLabel: "College Hostel",
    description: "Academic royal indigo sidebar, crisp campus sky header, and high-contrast attendance & guardian workflows.",
    audience: "Universities, Engineering & Degree Colleges, Campus Dormitories",
    swatches: {
      sidebarFrom: "#2e2a72",
      sidebarTo: "#4338ca",
      headerFrom: "#ffffff",
      headerTo: "#eaecff",
      primary: "#4f46e5",
      background: "#f2f4fb",
      accent: "#e8ebff",
      accentForeground: "#3730a3",
      sidebar: "#312e81",
      sidebarPrimary: "#a5b4fc",
    },
  },
  {
    key: "coaching_hostel",
    name: "Coaching Institutes Hostel",
    category: "Educational · Coaching",
    shortLabel: "Coaching Hostel",
    description: "Focused pine-teal sidebar and calm mint-tinted workspace tailored for JEE/NEET & exam-prep residential batches.",
    audience: "IIT-JEE / NEET Coaching Hostels, Study Centers, Test-Prep Campuses",
    swatches: {
      sidebarFrom: "#0f3330",
      sidebarTo: "#115e59",
      headerFrom: "#ffffff",
      headerTo: "#e6f6f3",
      primary: "#0f766e",
      background: "#f2f8f7",
      accent: "#e4f5f2",
      accentForeground: "#115e59",
      sidebar: "#134e4a",
      sidebarPrimary: "#5eead4",
    },
  },
  {
    key: "corporate_pg",
    name: "Corporate & Working Professionals",
    category: "Professional Co-Living",
    shortLabel: "Corporate Hostel",
    description: "Paces periwinkle-indigo linear gradient sidebar and airy executive slate canvas for IT & corporate staff housing.",
    audience: "Tech Parks, Corporate Staff Hostels, Executive Co-Living Spaces",
    swatches: {
      sidebarFrom: "#394072",
      sidebarTo: "#51598f",
      headerFrom: "#ffffff",
      headerTo: "#f1f4ff",
      primary: "#5b6be1",
      background: "#f1f4f9",
      accent: "#eef1fd",
      accentForeground: "#3b47a8",
      sidebar: "#3d4476",
      sidebarPrimary: "#818cf8",
    },
  },
  {
    key: "private_rooms",
    name: "Private Rooms & Studios",
    category: "Private Rooms",
    shortLabel: "Private Rooms",
    description: "Boutique plum-violet gradient navigation and soft lavender canvas crafted for single rooms & studio suites.",
    audience: "Private Single/Double Suites, Studio Apartments, Boutique PGs",
    swatches: {
      sidebarFrom: "#271c45",
      sidebarTo: "#4c2e85",
      headerFrom: "#ffffff",
      headerTo: "#f1ebff",
      primary: "#7c3aed",
      background: "#f6f4fb",
      accent: "#f0e9fe",
      accentForeground: "#5b21b6",
      sidebar: "#2e1f54",
      sidebarPrimary: "#c4b5fd",
    },
  },
  {
    key: "government_hostel",
    name: "Government Employees Hostel",
    category: "Government & Civic",
    shortLabel: "Govt. Hostel",
    description: "Formal civic deep-navy gradient sidebar and structured cobalt surfaces designed for public-sector & cadre quarters.",
    audience: "State/Central Govt Staff Quarters, Training Academies, PSU Hostels",
    swatches: {
      sidebarFrom: "#0b1c3d",
      sidebarTo: "#1e3a8a",
      headerFrom: "#ffffff",
      headerTo: "#e8effc",
      primary: "#1d4ed8",
      background: "#f3f5f9",
      accent: "#e7efff",
      accentForeground: "#1e40af",
      sidebar: "#0f234c",
      sidebarPrimary: "#60a5fa",
    },
  },
  {
    key: "private_residence",
    name: "Private Residences & Managed Living",
    category: "Private Residences",
    shortLabel: "Private Residence",
    description: "Warm alabaster stone canvas paired with deep forest-sage gradient navigation for private residential estates.",
    audience: "Private Residences, Managed Family Hostels, Senior/Guest Residences",
    swatches: {
      sidebarFrom: "#152b20",
      sidebarTo: "#234e38",
      headerFrom: "#ffffff",
      headerTo: "#ecf5ef",
      primary: "#15803d",
      background: "#f7f6f2",
      accent: "#e8f5ec",
      accentForeground: "#166534",
      sidebar: "#193326",
      sidebarPrimary: "#6ee7b7",
    },
  },
];

export const SECTOR_THEME_MAP = new Map<SectorThemeKey, SectorTheme>(
  SECTOR_THEMES.map((t) => [t.key, t]),
);

export function getSectorTheme(key?: string | null): SectorTheme {
  if (key && SECTOR_THEME_MAP.has(key as SectorThemeKey)) {
    return SECTOR_THEME_MAP.get(key as SectorThemeKey)!;
  }
  return SECTOR_THEME_MAP.get("corporate_pg")!;
}

/** Applies the selected sector theme tokens live onto documentElement CSS variables. */
export function applySectorTheme(key?: string | null): SectorTheme {
  const theme = getSectorTheme(key);
  if (typeof document === "undefined") return theme;
  const s = theme.swatches;
  const root = document.documentElement.style;
  root.setProperty("--background", s.background);
  root.setProperty("--primary", s.primary);
  root.setProperty("--ring", s.primary);
  root.setProperty("--accent", s.accent);
  root.setProperty("--accent-foreground", s.accentForeground);
  root.setProperty("--sidebar", s.sidebar);
  root.setProperty("--sidebar-primary", s.sidebarPrimary);
  root.setProperty("--sidebar-ring", s.sidebarPrimary);
  root.setProperty(
    "--sidebar-gradient",
    `linear-gradient(180deg, ${s.sidebarFrom} 0%, ${s.sidebar} 55%, ${s.sidebarTo} 100%)`,
  );
  root.setProperty(
    "--header-gradient",
    `linear-gradient(90deg, ${s.headerFrom} 0%, #fafbff 58%, ${s.headerTo} 100%)`,
  );
  return theme;
}
