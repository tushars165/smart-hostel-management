import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Building2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { slugify } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/providers/WorkspaceProvider";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your organization's name").max(120),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, "3–50 lowercase letters, numbers or hyphens"),
});

export default function CreateOrganization() {
  const navigate = useNavigate();
  const { refresh, switchOrg, context } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [planCode, setPlanCode] = useState("free_trial");

  const plans = useQuery({
    queryKey: ["plans", "public"],
    queryFn: async () =>
      unwrap(await supabase.from("plans").select("*").eq("is_active", true).eq("is_public", true).order("sort_order")),
  });

  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: "", slug: "" } });

  async function onSubmit(v: z.infer<typeof schema>) {
    setBusy(true);
    const { data, error } = await supabase.rpc("create_organization", { p_name: v.name, p_slug: v.slug, p_plan_code: planCode });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    await refresh();
    switchOrg(data as string);
    toast.success(`${v.name} is ready`);
    navigate("/", { replace: true });
  }

  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-sidebar text-white"><Building2 className="size-5" /></div>
          <div>
            <h1 className="text-2xl font-semibold">Set up your organization</h1>
            <p className="text-sm text-muted-foreground">
              {context?.profile?.full_name ? `Hi ${context.profile.full_name.split(" ")[0]}, ` : ""}
              an organization holds all your hostel branches, staff and residents.
            </p>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Organization name</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. Sunrise Hostels Pvt Ltd" {...field}
                      onChange={(e) => {
                        field.onChange(e);
                        if (!slugTouched) form.setValue("slug", slugify(e.target.value), { shouldValidate: true });
                      }} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="slug" render={({ field }) => (
                <FormItem>
                  <FormLabel>Organization ID</FormLabel>
                  <FormControl><Input {...field} onChange={(e) => { setSlugTouched(true); field.onChange(e.target.value.toLowerCase()); }} /></FormControl>
                  <FormDescription>A short unique identifier for your organization.</FormDescription>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            <div>
              <h2 className="mb-3 font-medium">Choose how to start</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {plans.data?.map((p) => {
                  const startable = p.trial_days > 0 || p.price_monthly === 0;
                  const selected = planCode === p.code;
                  return (
                    <button type="button" key={p.id} disabled={!startable} onClick={() => setPlanCode(p.code)}
                      className={cn("rounded-xl border bg-white p-4 text-left shadow-sm transition",
                        selected && "border-primary ring-2 ring-primary/20",
                        !startable && "cursor-not-allowed opacity-50")}>
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{p.name}</span>
                        {selected ? <Check className="size-4 text-primary" /> : p.trial_days > 0 && <Badge variant="secondary">{p.trial_days}-day trial</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
                      <p className="mt-3 text-xs text-muted-foreground">
                        {p.max_hostels ?? "Unlimited"} branches · {p.max_residents ?? "Unlimited"} residents · {p.max_staff ?? "Unlimited"} staff
                      </p>
                      {!startable && <p className="mt-2 text-xs">Available as an upgrade later</p>}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              {context && context.organizations.length > 0 && (
                <Button type="button" variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
              )}
              <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create organization"}</Button>
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
}
