import { useMemo, useState } from "react";
import { BarChart3, Download, FileSpreadsheet, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { useReportDataset } from "@/hooks/use-system-data";
import { useBranch } from "@/providers/BranchProvider";
import { exportCsv, exportExcel, exportPdfPrint } from "@/lib/export";

const REPORTS = [
  { key: "occupancy", label: "Hostel occupancy" },
  { key: "available_rooms", label: "Available rooms" },
  { key: "resident_directory", label: "Resident directory" },
  { key: "attendance", label: "Attendance logs" },
  { key: "leave_history", label: "Leave history" },
  { key: "late_returns", label: "Late returns" },
  { key: "rent_collection", label: "Rent collection" },
  { key: "defaulters", label: "Defaulters" },
  { key: "revenue", label: "Revenue (invoices)" },
  { key: "expenses", label: "Expenses" },
  { key: "deposits", label: "Security deposits" },
  { key: "violations", label: "Rule violations" },
  { key: "maintenance", label: "Maintenance" },
  { key: "kitchen_expenses", label: "Kitchen expenses" },
  { key: "visitors", label: "Visitors" },
  { key: "staff_attendance", label: "Staff attendance" },
];

export default function ReportsAnalytics() {
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;

  const [reportKey, setReportKey] = useState("occupancy");
  const [startDate, setStartDate] = useState(() => new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const q = useReportDataset(reportKey, scope, startDate, endDate);
  const rows = q.data ?? [];
  const columns = useMemo(() => (rows.length > 0 ? Object.keys(rows[0]) : []), [rows]);

  const currentLabel = REPORTS.find((r) => r.key === reportKey)?.label ?? reportKey;
  const branchLabel = hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches";

  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        description={`${branchLabel} · export operational, compliance and financial reports as CSV, Excel or PDF`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={rows.length === 0} onClick={() => exportCsv(`hostelhub-${reportKey}`, columns, rows)}>
              <Download className="size-4" />CSV
            </Button>
            <Button variant="outline" disabled={rows.length === 0} onClick={() => exportExcel(`hostelhub-${reportKey}`, currentLabel, columns, rows)}>
              <FileSpreadsheet className="size-4" />Excel
            </Button>
            <Button disabled={rows.length === 0} onClick={() => exportPdfPrint(currentLabel, `${branchLabel} · ${startDate} to ${endDate}`, columns, rows)}>
              <Printer className="size-4" />PDF / Print
            </Button>
          </div>
        }
      />

      <Card className="mb-6">
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Report type</Label>
            <Select value={reportKey} onValueChange={setReportKey}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {REPORTS.map((r) => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rep-start">Start date</Label>
            <Input id="rep-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rep-end">End date</Label>
            <Input id="rep-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{currentLabel}</CardTitle>
          <CardDescription>{rows.length} record(s) found</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {q.isLoading ? <div className="p-6"><LoadingRows rows={5} /></div> :
            q.error ? <div className="p-6"><QueryError error={q.error} /></div> :
            rows.length === 0 ? <EmptyState icon={BarChart3} title="No records in this range" description="Try widening the date range or switching branches." /> : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {columns.map((c) => <TableHead key={c} className="capitalize whitespace-nowrap">{c.replace(/_/g, " ")}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(0, 200).map((row, idx) => (
                    <TableRow key={idx}>
                      {columns.map((c) => (
                        <TableCell key={c} className="max-w-xs truncate text-sm">
                          {row[c] === null || row[c] === undefined ? "—" : String(row[c])}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
