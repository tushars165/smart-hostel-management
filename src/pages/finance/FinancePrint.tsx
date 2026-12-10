import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullPageLoader, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { fmtDate } from "@/lib/format";
import { methodLabel } from "@/lib/finance-types";
import { useMoney, useResidentDirectory } from "@/hooks/use-finance-data";
import { useOrg } from "@/providers/WorkspaceProvider";
import { useInvoice } from "./InvoiceDetail";

type Addr = { address_line: string | null; city: string | null; state: string | null; pin_code: string | null };
const addr = (x: Addr | null | undefined) => (x ? [x.address_line, x.city, x.state, x.pin_code].filter(Boolean).join(", ") : "");

function useIssuer() {
  const org = useOrg();
  return useQuery({
    queryKey: ["org", org.id, "issuer"],
    queryFn: async () => {
      const o = unwrap(await supabase.from("organizations").select("name, legal_name").eq("id", org.id).single());
      const s = unwrap(await supabase.from("organization_settings").select("tax_id, contact_email, contact_phone").eq("organization_id", org.id).maybeSingle());
      return { name: o.legal_name || o.name, tax_id: s?.tax_id ?? null, email: s?.contact_email ?? null, phone: s?.contact_phone ?? null };
    },
  });
}

function Sheet({ back, children, stamp }: { back: string; children: ReactNode; stamp?: string }) {
  return (
    <div className="min-h-svh bg-muted/40 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl justify-between px-4 print:hidden">
        <Button variant="ghost" size="sm" asChild><Link to={back}><ArrowLeft className="size-4" />Back</Link></Button>
        <Button size="sm" onClick={() => window.print()}><Printer className="size-4" />Print</Button>
      </div>
      <article className="relative mx-auto max-w-3xl bg-white px-12 py-12 text-[13.5px] leading-relaxed text-slate-900 shadow-sm print:max-w-none print:px-0 print:py-0 print:shadow-none">
        {stamp && <p className="absolute top-6 right-8 rounded border border-red-300 px-2 py-0.5 text-xs font-semibold tracking-wide text-red-700 uppercase">{stamp}</p>}
        {children}
      </article>
    </div>
  );
}

export function InvoicePrint() {
  const { id } = useParams();
  const money = useMoney();
  const q = useInvoice(id);
  const issuer = useIssuer();
  const dir = useResidentDirectory([q.data?.resident_id]);
  if (q.isLoading || issuer.isLoading) return <FullPageLoader />;
  if (q.error || !q.data || !issuer.data) return <div className="p-6"><QueryError error={q.error ?? new Error("Invoice not found")} /></div>;
  const inv = q.data;
  const i = issuer.data;
  const res = dir.get(inv.resident_id);
  const items = [...inv.invoice_items].sort((a, b) => a.sort_order - b.sort_order);
  const stamp = inv.status === "cancelled" ? "Cancelled" : inv.status === "paid" ? "Paid" : inv.status === "draft" ? "Draft" : undefined;

  return (
    <Sheet back={`/invoices/${inv.id}`} stamp={stamp}>
      <header className="mb-8 flex items-start justify-between gap-6">
        <div>
          <h1 className="text-lg font-bold">{i.name}</h1>
          <p className="text-slate-600">{inv.hostel?.name}{addr(inv.hostel) ? `, ${addr(inv.hostel)}` : ""}</p>
          {(inv.hostel?.contact_phone || i.phone || i.email) && <p className="text-slate-600">{[inv.hostel?.contact_phone ?? i.phone, i.email].filter(Boolean).join(" · ")}</p>}
          {i.tax_id && <p className="text-slate-600">Tax ID: {i.tax_id}</p>}
        </div>
        <div className="text-right">
          <p className="text-xl font-bold tracking-tight uppercase">Invoice</p>
          <p className="font-mono">{inv.invoice_number}</p>
        </div>
      </header>

      <section className="mb-6 grid grid-cols-2 gap-6">
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase">Billed to</p>
          <p className="font-medium">{res?.full_name}</p>
          <p className="font-mono text-xs text-slate-600">{res?.resident_code}</p>
          {addr(res) && <p className="text-slate-600">{addr(res)}</p>}
          {res?.phone && <p className="text-slate-600">{res.phone}</p>}
        </div>
        <dl className="space-y-0.5 text-right">
          <div><dt className="inline text-slate-500">Issued: </dt><dd className="inline">{fmtDate(inv.issue_date)}</dd></div>
          <div><dt className="inline text-slate-500">Due: </dt><dd className="inline font-medium">{fmtDate(inv.due_date)}</dd></div>
          {inv.period_start && <div><dt className="inline text-slate-500">Period: </dt><dd className="inline">{fmtDate(inv.period_start)} – {fmtDate(inv.period_end)}</dd></div>}
        </dl>
      </section>

      <table className="w-full border-collapse">
        <thead><tr className="border-b-2 border-slate-800 text-left text-xs uppercase">
          <th className="py-2">Description</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Rate</th>
          <th className="py-2 text-right">Discount</th><th className="py-2 text-right">Tax</th><th className="py-2 text-right">Amount</th>
        </tr></thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id} className="border-b border-slate-200">
              <td className="py-2">{it.description}</td>
              <td className="py-2 text-right tabular-nums">{Number(it.quantity)}</td>
              <td className="py-2 text-right tabular-nums">{money(it.unit_price)}</td>
              <td className="py-2 text-right tabular-nums">{Number(it.discount) ? money(it.discount) : "—"}</td>
              <td className="py-2 text-right tabular-nums">{Number(it.tax_amount) ? `${money(it.tax_amount)} (${Number(it.tax_rate_percent)}%)` : "—"}</td>
              <td className="py-2 text-right tabular-nums">{money(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-4 ml-auto w-64 space-y-1">
        <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(inv.subtotal)}</dd></div>
        {Number(inv.discount_total) > 0 && <div className="flex justify-between"><dt>Discounts</dt><dd className="tabular-nums">−{money(inv.discount_total)}</dd></div>}
        {Number(inv.tax_total) > 0 && <div className="flex justify-between"><dt>Tax</dt><dd className="tabular-nums">{money(inv.tax_total)}</dd></div>}
        <div className="flex justify-between border-t border-slate-800 pt-1 font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(inv.total)}</dd></div>
        <div className="flex justify-between"><dt>Paid</dt><dd className="tabular-nums">{money(inv.amount_paid)}</dd></div>
        <div className="flex justify-between font-semibold"><dt>Balance due</dt><dd className="tabular-nums">{money(inv.balance)}</dd></div>
      </dl>
      {inv.notes && <p className="mt-8 text-slate-600">{inv.notes}</p>}
      <p className="mt-12 text-xs text-slate-500">This is a computer-generated invoice.</p>
    </Sheet>
  );
}

export function ReceiptPrint() {
  const { id } = useParams();
  const org = useOrg();
  const money = useMoney();
  const issuer = useIssuer();
  const q = useQuery({
    queryKey: ["org", org.id, "finance", "receipt", id],
    queryFn: async () => unwrap(await supabase.from("payments")
      .select("*, hostel:hostels(name, address_line, city, state, pin_code, contact_phone), payment_allocations(amount, invoice:invoices(invoice_number))")
      .eq("id", id!).maybeSingle()),
  });
  const dir = useResidentDirectory([q.data?.resident_id]);
  if (q.isLoading || issuer.isLoading) return <FullPageLoader />;
  if (q.error || !q.data || !issuer.data) return <div className="p-6"><QueryError error={q.error ?? new Error("Receipt not found")} /></div>;
  const p = q.data;
  const i = issuer.data;
  const res = dir.get(p.resident_id);

  return (
    <Sheet back="/payments" stamp={p.status === "voided" ? "Void" : undefined}>
      <header className="mb-8 flex items-start justify-between gap-6">
        <div>
          <h1 className="text-lg font-bold">{i.name}</h1>
          <p className="text-slate-600">{p.hostel?.name}{addr(p.hostel) ? `, ${addr(p.hostel)}` : ""}</p>
          {i.tax_id && <p className="text-slate-600">Tax ID: {i.tax_id}</p>}
        </div>
        <div className="text-right">
          <p className="text-xl font-bold tracking-tight uppercase">Payment receipt</p>
          <p className="font-mono">{p.receipt_number}</p>
        </div>
      </header>
      <p>Received with thanks from <strong>{res?.full_name}</strong> (<span className="font-mono">{res?.resident_code}</span>) the sum of <strong>{money(p.amount)}</strong>
        {p.purpose === "deposit" ? " towards the security deposit" : ""} on {fmtDate(p.paid_on)}.</p>
      <dl className="mt-6 grid grid-cols-2 gap-y-1">
        <dt className="text-slate-500">Method</dt><dd>{methodLabel(p.method)}</dd>
        {p.reference && <><dt className="text-slate-500">Reference</dt><dd className="font-mono">{p.reference}</dd></>}
        {p.payment_allocations.length > 0 && <>
          <dt className="text-slate-500">Applied to</dt>
          <dd>{p.payment_allocations.map((a, k) => <div key={k}><span className="font-mono">{a.invoice?.invoice_number}</span> · {money(a.amount)}</div>)}</dd>
        </>}
        {Number(p.unallocated) > 0 && <><dt className="text-slate-500">Kept as credit</dt><dd>{money(p.unallocated)}</dd></>}
        {p.status === "voided" && <><dt className="text-slate-500">Voided</dt><dd>{p.void_reason}</dd></>}
      </dl>
      <p className="mt-16 text-xs text-slate-500">This is a computer-generated receipt and needs no signature.</p>
    </Sheet>
  );
}

export default InvoicePrint;
