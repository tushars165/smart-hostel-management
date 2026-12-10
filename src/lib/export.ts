/** Client-side CSV, Excel (SpreadsheetML), and PDF-print exporters for HostelHub reports. */

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const cellStr = (v: unknown) => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

export function exportCsv(filename: string, columns: string[], rows: Record<string, unknown>[]) {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [
    columns.map(esc).join(","),
    ...rows.map((r) => columns.map((c) => esc(cellStr(r[c]))).join(",")),
  ];
  downloadBlob(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" }), `${filename}.csv`);
}

export function exportExcel(filename: string, sheetName: string, columns: string[], rows: Record<string, unknown>[]) {
  const escXml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const headerCells = columns.map((c) => `<Cell><Data ss:Type="String">${escXml(c.replace(/_/g, " "))}</Data></Cell>`).join("");
  const bodyRows = rows
    .map((r) => {
      const cells = columns
        .map((c) => {
          const val = r[c];
          const isNum = typeof val === "number" && Number.isFinite(val);
          return `<Cell><Data ss:Type="${isNum ? "Number" : "String"}">${escXml(cellStr(val))}</Data></Cell>`;
        })
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("");

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escXml(sheetName.slice(0, 31))}">
  <Table>
   <Row>${headerCells}</Row>
   ${bodyRows}
  </Table>
 </Worksheet>
</Workbook>`;
  downloadBlob(new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" }), `${filename}.xls`);
}

export function exportPdfPrint(title: string, subtitle: string, columns: string[], rows: Record<string, unknown>[]) {
  const win = window.open("", "_blank", "width=1024,height=768");
  if (!win) return;
  const escHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const ths = columns.map((c) => `<th>${escHtml(c.replace(/_/g, " "))}</th>`).join("");
  const trs = rows
    .map((r) => `<tr>${columns.map((c) => `<td>${escHtml(cellStr(r[c]))}</td>`).join("")}</tr>`)
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
  <title>${escHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p { font-size: 12px; color: #64748b; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; text-transform: capitalize; font-weight: 600; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>${escHtml(title)}</h1>
  <p>${escHtml(subtitle)} · Generated ${escHtml(new Date().toLocaleString())}</p>
  <table>
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs}</tbody>
  </table>
  <script>window.onload = () => window.print();</script>
</body>
</html>`);
  win.document.close();
}
