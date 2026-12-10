import { useWorkspace } from "@/providers/WorkspaceProvider";
import OrgDashboard from "./OrgDashboard";
import RoleHome from "./RoleHome";
import PortalHome from "@/pages/portal/PortalHome";

/** Picks the dashboard for the signed-in user's role in the current organization. */
export default function Dashboard() {
  const { hasRole, org } = useWorkspace();
  if (hasRole("org_owner", "org_admin")) return <OrgDashboard />;
  // Resident and guardian accounts (no staff role) get their portal.
  if (org?.roles.length && org.roles.every((r) => r.key === "resident" || r.key === "guardian")) return <PortalHome />;
  return <RoleHome />;
}
