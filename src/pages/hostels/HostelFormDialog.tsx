import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { SelectField, TextField, TextareaField, optionalNumberString, toNumberOrNull } from "@/components/common/FormFields";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errors";
import { HOSTEL_TYPES, type Hostel } from "@/lib/hostel-types";
import { useOrg } from "@/providers/WorkspaceProvider";
import { useBranch } from "@/providers/BranchProvider";

const opt = z.string().trim().max(200).optional();
const schema = z.object({
  name: z.string().trim().min(2, "At least 2 characters").max(120),
  code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9-]{1,19}$/, "2–20 letters, digits or hyphens"),
  hostel_type: z.enum(["boys", "girls", "co_living", "working_professionals", "other"]),
  status: z.enum(["active", "under_setup", "inactive"]),
  address_line: opt,
  city: opt,
  state: opt,
  pin_code: z.string().trim().regex(/^\d{6}$/, "PIN code has 6 digits").or(z.literal("")).optional(),
  latitude: z.string().optional().refine(optionalNumberString({ min: -90, max: 90 }), "Between -90 and 90"),
  longitude: z.string().optional().refine(optionalNumberString({ min: -180, max: 180 }), "Between -180 and 180"),
  total_floors: z.string().optional().refine(optionalNumberString({ min: 0, max: 200, integer: true }), "A whole number up to 200"),
  contact_phone: opt,
  contact_email: z.string().trim().email("Enter a valid email").or(z.literal("")).optional(),
  description: z.string().trim().max(2000).optional(),
});
type Values = z.infer<typeof schema>;

const blank: Values = {
  name: "", code: "", hostel_type: "co_living", status: "active", address_line: "", city: "", state: "", pin_code: "",
  latitude: "", longitude: "", total_floors: "1", contact_phone: "", contact_email: "", description: "",
};

export function HostelFormDialog({ open, onOpenChange, hostel }: {
  open: boolean; onOpenChange: (o: boolean) => void; hostel?: Hostel | null;
}) {
  const org = useOrg();
  const qc = useQueryClient();
  const { setHostelId } = useBranch();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: blank });

  useEffect(() => {
    if (!open) return;
    form.reset(hostel ? {
      name: hostel.name, code: hostel.code, hostel_type: hostel.hostel_type, status: hostel.status,
      address_line: hostel.address_line ?? "", city: hostel.city ?? "", state: hostel.state ?? "", pin_code: hostel.pin_code ?? "",
      latitude: hostel.latitude?.toString() ?? "", longitude: hostel.longitude?.toString() ?? "",
      total_floors: hostel.total_floors?.toString() ?? "", contact_phone: hostel.contact_phone ?? "",
      contact_email: hostel.contact_email ?? "", description: hostel.description ?? "",
    } : blank);
  }, [open, hostel, form]);

  async function onSubmit(v: Values) {
    const n = (s?: string) => (s && s.trim() ? s.trim() : null);
    const row = {
      name: v.name, code: v.code.toUpperCase(), hostel_type: v.hostel_type, status: v.status,
      address_line: n(v.address_line), city: n(v.city), state: n(v.state), pin_code: n(v.pin_code),
      latitude: toNumberOrNull(v.latitude), longitude: toNumberOrNull(v.longitude),
      total_floors: toNumberOrNull(v.total_floors), contact_phone: n(v.contact_phone), contact_email: n(v.contact_email),
      description: n(v.description),
    };
    const res = hostel
      ? await supabase.from("hostels").update(row).eq("id", hostel.id).select("id").single()
      : await supabase.from("hostels").insert({ ...row, organization_id: org.id }).select("id").single();
    if (res.error) return toast.error(errorMessage(res.error));
    toast.success(hostel ? "Branch updated" : "Branch created");
    await qc.invalidateQueries({ queryKey: ["org", org.id] });
    if (!hostel) setHostelId(res.data.id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{hostel ? `Edit ${hostel.name}` : "Add a hostel branch"}</DialogTitle>
          <DialogDescription>
            {hostel ? "Changes apply immediately for all staff of this branch."
              : "Floors are created from the number you enter; you can rename or add floors later."}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form id="hostel-form" onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-6">
            <TextField control={form.control} name="name" label="Hostel name" className="sm:col-span-4" placeholder="Chandigarh Hostel" />
            <TextField control={form.control} name="code" label="Branch code" className="sm:col-span-2" placeholder="CHD-1"
              style={{ textTransform: "uppercase" }} />
            <SelectField control={form.control} name="hostel_type" label="Hostel type" className="sm:col-span-3"
              options={HOSTEL_TYPES} />
            <SelectField control={form.control} name="status" label="Status" className="sm:col-span-3" options={[
              { value: "active", label: "Active" }, { value: "under_setup", label: "Under setup" }, { value: "inactive", label: "Inactive" },
            ]} />
            <TextField control={form.control} name="address_line" label="Address" className="sm:col-span-6" />
            <TextField control={form.control} name="city" label="City" className="sm:col-span-2" />
            <TextField control={form.control} name="state" label="State" className="sm:col-span-2" />
            <TextField control={form.control} name="pin_code" label="PIN code" className="sm:col-span-2" inputMode="numeric" />
            <TextField control={form.control} name="latitude" label="Latitude" className="sm:col-span-2" placeholder="30.7333" inputMode="decimal" />
            <TextField control={form.control} name="longitude" label="Longitude" className="sm:col-span-2" placeholder="76.7794" inputMode="decimal" />
            <TextField control={form.control} name="total_floors" label="Total floors" className="sm:col-span-2" inputMode="numeric"
              description={hostel ? "Informational" : "Ground floor counts as one"} />
            <TextField control={form.control} name="contact_phone" label="Contact number" className="sm:col-span-3" />
            <TextField control={form.control} name="contact_email" label="Email" className="sm:col-span-3" type="email" />
            <TextareaField control={form.control} name="description" label="Description" className="sm:col-span-6" rows={3} />
          </form>
        </Form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="hostel-form" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving…" : hostel ? "Save changes" : "Create branch"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
