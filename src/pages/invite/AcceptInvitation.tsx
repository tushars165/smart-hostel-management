import { useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { MailOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FullPageLoader, QueryError } from "@/components/common/States";
import { StatusBadge } from "@/components/common/StatusBadge";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";

interface Preview { email: string; status: string; expires_at: string; organization_name: string; role_name: string }

export default function AcceptInvitation() {
  const { token = "" } = useParams();
  const { session, loading, signOut } = useAuth();
  const { refresh, switchOrg } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const preview = useQuery({
    queryKey: ["invitation", token],
    enabled: !!session,
    queryFn: async () => unwrap(await supabase.rpc("get_invitation_preview", { p_token: token })) as unknown as Preview | null,
  });

  if (loading) return <FullPageLoader />;
  if (!session) return <Navigate to={`/auth/sign-in?next=${encodeURIComponent(location.pathname)}`} replace />;

  const myEmail = session.user.email?.toLowerCase();
  const inv = preview.data;

  async function accept() {
    setBusy(true);
    const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    await refresh();
    switchOrg(data as string);
    toast.success(`You joined ${inv?.organization_name}`);
    navigate("/", { replace: true });
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10"><MailOpen className="size-5 text-primary" /></div>
          <CardTitle>Invitation</CardTitle>
          <CardDescription>
            {preview.isLoading ? "Checking your invitation…" : !inv ? "This invitation link is not valid." :
              <>You've been invited to join <strong>{inv.organization_name}</strong> as <strong>{inv.role_name}</strong>.</>}
          </CardDescription>
        </CardHeader>
        {preview.error ? <CardContent><QueryError error={preview.error} /></CardContent> : null}
        {inv && (
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Sent to</span><span>{inv.email}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Status</span><StatusBadge status={inv.status} /></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Expires</span><span>{fmtDateTime(inv.expires_at)}</span></div>
            {inv.email !== myEmail && (
              <p className="rounded-md bg-orange-50 p-3 text-orange-800">
                You're signed in as {myEmail}. Sign in with {inv.email} to accept this invitation.
              </p>
            )}
          </CardContent>
        )}
        <CardFooter className="justify-end gap-2">
          {inv && inv.email !== myEmail ? (
            <Button variant="outline" onClick={async () => { await signOut(); navigate(`/auth/sign-in?next=${encodeURIComponent(location.pathname)}`); }}>
              Switch account
            </Button>
          ) : (
            <Button variant="outline" onClick={() => navigate("/")}>Not now</Button>
          )}
          <Button onClick={accept} disabled={busy || !inv || inv.status !== "pending" || inv.email !== myEmail}>
            {busy ? "Joining…" : "Accept invitation"}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
