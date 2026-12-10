import type { ComponentProps, ReactNode } from "react";
import type { Control, FieldPath, FieldValues } from "react-hook-form";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface Base<T extends FieldValues> {
  control: Control<T>;
  name: FieldPath<T>;
  label: ReactNode;
  description?: ReactNode;
  className?: string;
}

export function TextField<T extends FieldValues>({ control, name, label, description, className, ...props }:
  Base<T> & Omit<ComponentProps<typeof Input>, "name">) {
  return (
    <FormField control={control} name={name} render={({ field }) => (
      <FormItem className={className}>
        <FormLabel>{label}</FormLabel>
        <FormControl><Input {...props} {...field} value={field.value ?? ""} /></FormControl>
        {description && <FormDescription>{description}</FormDescription>}
        <FormMessage />
      </FormItem>
    )} />
  );
}

export function TextareaField<T extends FieldValues>({ control, name, label, description, className, ...props }:
  Base<T> & Omit<ComponentProps<typeof Textarea>, "name">) {
  return (
    <FormField control={control} name={name} render={({ field }) => (
      <FormItem className={className}>
        <FormLabel>{label}</FormLabel>
        <FormControl><Textarea {...props} {...field} value={field.value ?? ""} /></FormControl>
        {description && <FormDescription>{description}</FormDescription>}
        <FormMessage />
      </FormItem>
    )} />
  );
}

export function SelectField<T extends FieldValues>({ control, name, label, description, className, options, placeholder, disabled }:
  Base<T> & { options: { value: string; label: ReactNode; disabled?: boolean }[]; placeholder?: string; disabled?: boolean }) {
  return (
    <FormField control={control} name={name} render={({ field }) => (
      <FormItem className={className}>
        <FormLabel>{label}</FormLabel>
        <Select value={field.value ?? ""} onValueChange={field.onChange} disabled={disabled}>
          <FormControl><SelectTrigger className="w-full"><SelectValue placeholder={placeholder ?? "Select"} /></SelectTrigger></FormControl>
          <SelectContent>
            {options.map((o) => <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {description && <FormDescription>{description}</FormDescription>}
        <FormMessage />
      </FormItem>
    )} />
  );
}

export function SwitchField<T extends FieldValues>({ control, name, label, description, className }: Base<T>) {
  return (
    <FormField control={control} name={name} render={({ field }) => (
      <FormItem className={className ?? "flex items-center justify-between gap-4 rounded-lg border p-3"}>
        <div className="space-y-0.5">
          <FormLabel>{label}</FormLabel>
          {description && <FormDescription>{description}</FormDescription>}
        </div>
        <FormControl><Switch checked={!!field.value} onCheckedChange={field.onChange} /></FormControl>
      </FormItem>
    )} />
  );
}

/** Zod helpers for string inputs that become numbers or null. */
export const optionalNumberString = (opts: { min?: number; max?: number; integer?: boolean } = {}) =>
  (s: string | undefined) => {
    if (s === undefined || s.trim() === "") return true;
    const n = Number(s);
    if (!Number.isFinite(n)) return false;
    if (opts.integer && !Number.isInteger(n)) return false;
    if (opts.min !== undefined && n < opts.min) return false;
    if (opts.max !== undefined && n > opts.max) return false;
    return true;
  };

export const toNumberOrNull = (s: string | undefined | null) => (s === undefined || s === null || s.trim() === "" ? null : Number(s));
