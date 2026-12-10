import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/PageHeader";
import { LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";
import { useOrg, useWorkspace } from "@/providers/WorkspaceProvider";

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"];
const CURRENCIES = ["INR", "USD", "AED", "SGD", "GBP", "EUR"];

const optional = z.string().trim().max(200).optional().or(z.literal(""));
const schema = z.object({
  name: z.string().trim().min(2).max(120),
  legal_name: optional,
  timezone: z.string(),
  currency: z.string(),
  contact_email: z.string().email("Enter a valid email").or(z.literal("")),
  contact_phone: optional,
  address_line: optional,
  city: optional,
  state: optional,
  pin_code: z.string().regex(/^\d{6}$/, "PIN code has 6 digits").or(z.literal("")),
  tax_id: z.string().trim().regex(/^[0-9A-Z]{15}$/, "GSTIN has 15 characters").or(z.literal("")),
  invoice_prefix: z.string().trim().regex(/^[A-Z0-9-]{1,10}$/, "Up to 10 capital letters, digits or hyphens"),
});
type Values = z.infer<typeof schema>;

export default function OrganizationSettings() {
  const org = useOrg();
  const { refresh } = useWorkspace();
  const qc = useQueryClient();

  const settings = useQuery({
    queryKey: ["org", org.id, "settings"],
    queryFn: async () => {
      const [o, s] = await Promise.all([
        supabase.from("organizations").select("name, legal_name").eq("id", org.id).single(),
        supabase.from("organization_settings").select("*").eq("organization_id", org.id).single(),
      ]);
      return { org: unwrap(o), settings: unwrap(s) };
    },
  });

  const form = useForm<Values>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (!settings.data) return;
    const { org: o, settings: s } = settings.data;
    form.reset({
      name: o.name, legal_name: o.legal_name ?? "", timezone: s.timezone, currency: s.currency,
      contact_email: s.contact_email ?? "", contact_phone: s.contact_phone ?? "", address_line: s.address_line ?? "",
      city: s.city ?? "", state: s.state ?? "", pin_code: s.pin_code ?? "", tax_id: s.tax_id ?? "", invoice_prefix: s.invoice_prefix,
    });
  }, [settings.data, form]);

  async function onSubmit(v: Values) {
    const nul = (x?: string) => (x ? x : null);
    const profile = await supabase.rpc("update_organization_profile", { p_org: org.id, p_name: v.name, p_legal_name: v.legal_name ?? "" });
    if (profile.error) return toast.error(errorMessage(profile.error));
    const { error } = await supabase.from("organization_settings").update({
      timezone: v.timezone, currency: v.currency, contact_email: nul(v.contact_email), contact_phone: nul(v.contact_phone),
      address_line: nul(v.address_line), city: nul(v.city), state: nul(v.state), pin_code: nul(v.pin_code),
      tax_id: nul(v.tax_id), invoice_prefix: v.invoice_prefix,
    }).eq("organization_id", org.id);
    if (error) return toast.error(errorMessage(error));
    toast.success("Settings saved");
    await Promise.all([qc.invalidateQueries({ queryKey: ["org", org.id, "settings"] }), refresh()]);
  }

  const text = (name: keyof Values, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem><FormLabel>{label}</FormLabel><FormControl><Input {...props} {...field} value={field.value ?? ""} /></FormControl><FormMessage /></FormItem>
    )} />
  );
  const select = (name: "timezone" | "currency", label: string, options: string[]) => (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <Select value={field.value} onValueChange={field.onChange}>
          <FormControl><SelectTrigger className="w-full"><SelectValue /></SelectTrigger></FormControl>
          <SelectContent>{options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
        </Select>
        <FormMessage />
      </FormItem>
    )} />
  );

  return (
    <>
      <PageHeader title="Organization settings" description="Details used across invoices, notifications and reports." />
      {settings.error ? <QueryError error={settings.error} /> : !settings.data ? <LoadingRows rows={6} /> : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Organization</CardTitle><CardDescription>How your organization appears to staff and residents.</CardDescription></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                {text("name", "Display name")}
                {text("legal_name", "Registered business name")}
                {text("tax_id", "GSTIN", { placeholder: "22AAAAA0000A1Z5" })}
                {text("invoice_prefix", "Invoice number prefix")}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Regional</CardTitle><CardDescription>Used for due dates, reminders and amounts.</CardDescription></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                {select("timezone", "Time zone", TIMEZONES)}
                {select("currency", "Currency", CURRENCIES)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Contact & address</CardTitle></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                {text("contact_email", "Contact email", { type: "email" })}
                {text("contact_phone", "Contact phone", { type: "tel" })}
                <div className="sm:col-span-2">{text("address_line", "Address")}</div>
                {text("city", "City")}
                {text("state", "State")}
                {text("pin_code", "PIN code", { inputMode: "numeric" })}
              </CardContent>
              <CardFooter className="justify-end border-t pt-4">
                <Button type="submit" disabled={form.formState.isSubmitting || !form.formState.isDirty}>
                  {form.formState.isSubmitting ? "Saving…" : "Save changes"}
                </Button>
              </CardFooter>
            </Card>
          </form>
        </Form>
      )}
    </>
  );
}
