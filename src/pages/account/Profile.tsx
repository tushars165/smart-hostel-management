import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common/PageHeader";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { useWorkspace } from "@/providers/WorkspaceProvider";

export default function Profile() {
  const { context, refresh } = useWorkspace();
  const profile = context?.profile;
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFullName(profile?.full_name ?? "");
    setPhone(profile?.phone ?? "");
  }, [profile]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) return toast.error("Enter your full name");
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ full_name: fullName.trim(), phone: phone.trim() || null }).eq("id", profile!.id);
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Profile updated");
    refresh();
  }

  return (
    <>
      <PageHeader title="My profile" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <form onSubmit={save}>
            <CardHeader><CardTitle>Personal details</CardTitle><CardDescription>Your email is managed by your sign-in account.</CardDescription></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="fn">Full name</Label><Input id="fn" value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="ph">Phone</Label><Input id="ph" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Email</Label><Input value={profile?.email ?? ""} disabled /></div>
            </CardContent>
            <CardFooter className="mt-4 justify-end"><Button disabled={busy}>{busy ? "Saving…" : "Save"}</Button></CardFooter>
          </form>
        </Card>
        <Card>
          <CardHeader><CardTitle>Your organizations</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {context?.organizations.map((o) => (
              <div key={o.id}>
                <p className="font-medium">{o.name}</p>
                <div className="mt-1 flex flex-wrap gap-1">{o.roles.map((r) => <Badge key={`${r.key}${r.hostel_id}`} variant="secondary">{r.name}</Badge>)}</div>
              </div>
            ))}
            {context?.is_platform_admin && <Badge>Platform administrator</Badge>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
