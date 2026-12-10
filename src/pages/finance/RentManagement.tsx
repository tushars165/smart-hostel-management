import { useState } from "react";
import { Link } from "react-router-dom";
import { CreditCard, FilePlus2, Settings2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/common/PageHeader";
import { useBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { FinanceStats, LatePayersChart, RevenueChart, UpcomingDues } from "./FinanceSnapshot";
import { CreateInvoiceDialog, GenerateInvoicesDialog, RecordPaymentDialog } from "./FinanceDialogs";

export default function RentManagement() {
  const { can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const [generate, setGenerate] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [payment, setPayment] = useState(false);
  const scope = hostel?.id ?? null;

  return (
    <>
      <PageHeader title="Rent Management"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · billing, collections and dues`}
        actions={<>
          {can("invoices.manage") && <Button variant="outline" asChild><Link to="/finance/settings"><Settings2 className="size-4" />Billing settings</Link></Button>}
          {can("invoices.manage") && <Button variant="outline" onClick={() => setInvoice(true)}><FilePlus2 className="size-4" />New invoice</Button>}
          {can("payments.record") && <Button variant="outline" onClick={() => setPayment(true)}><CreditCard className="size-4" />Record payment</Button>}
          {can("invoices.manage") && <Button onClick={() => setGenerate(true)}><Sparkles className="size-4" />Generate monthly invoices</Button>}
        </>} />

      <FinanceStats hostelId={scope} />
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <RevenueChart hostelId={scope} className="lg:col-span-2" />
        <UpcomingDues hostelId={scope} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <LatePayersChart hostelId={scope} className="lg:col-span-2" />
        <div className="space-y-2 rounded-xl border bg-white p-5 text-sm">
          <p className="font-medium">How billing runs</p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            <li>Invoices past their due date turn overdue every night.</li>
            <li>The late fee in billing settings is added once, after the grace period.</li>
            <li>Overdue 7 days: escalated to the accountant. 15 days: to the admin.</li>
            <li>Automatic monthly invoices run on the billing day if turned on in settings (needs the automations feature on your plan).</li>
          </ul>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button variant="outline" size="sm" asChild><Link to="/invoices">Invoices</Link></Button>
            <Button variant="outline" size="sm" asChild><Link to="/payments">Payments</Link></Button>
            <Button variant="outline" size="sm" asChild><Link to="/defaulters">Defaulters</Link></Button>
          </div>
        </div>
      </div>

      <GenerateInvoicesDialog open={generate} onOpenChange={setGenerate} />
      <CreateInvoiceDialog open={invoice} onOpenChange={setInvoice} />
      <RecordPaymentDialog open={payment} onOpenChange={setPayment} />
    </>
  );
}
