import "server-only";
import ExcelJS from "exceljs";
import { parseCsv, parseMarkdownTables, type Cell, type OutCell, type Sheet } from "@/lib/finance/sheets";
import { FinanceError } from "@/lib/data/base";

// Spreadsheet files in and out, on the server: a file becomes rows of text, and rows become a workbook.
// What the cells mean is decided by the finance rules (src/lib/finance/sheets.ts, cji3.ts).

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // under Vercel's limit of about 4.5 MB for a request

// What a cell says, as text: a date as YYYY-MM-DD, a formula as its result, a link or rich text as its words.
export function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "object") return String(v);
  const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
  if (o.result !== undefined) return cellText(o.result);
  if (o.text !== undefined) return String(o.text);
  return (o.richText ?? []).map((r) => r.text).join("");
}

// A .xlsx, .csv or Markdown (.md) file -> its sheets (a Markdown file's tables). A workbook with macros is refused even when it is named .xlsx
// (macros never run here, but a renamed .xlsm should not pass silently: reviews SEC, uploads).
export async function readSheets(name: string, bytes: Buffer): Promise<Sheet[]> {
  if (bytes.length > MAX_UPLOAD_BYTES)
    throw new FinanceError("The file is larger than 4 MB. Please export a shorter period.");
  if (/\.csv$/i.test(name)) return [{ name, rows: parseCsv(bytes.toString("utf8")) }];
  if (/\.(md|markdown)$/i.test(name)) {
    const tables = parseMarkdownTables(bytes.toString("utf8"));
    if (!tables.length)
      throw new FinanceError(
        "No table was found in this Markdown file. It needs a table: a row of column names, a line of dashes (| --- | --- |), then one row per line.",
      );
    return tables;
  }
  if (!/\.xlsx$/i.test(name))
    throw new FinanceError(
      "Use a Markdown file (.md), an Excel workbook (.xlsx) or a CSV file. Save an older .xls file as .xlsx first.",
    );
  if (bytes.includes("xl/vbaProject.bin"))
    throw new FinanceError(
      "This workbook contains macros. Save it as a plain .xlsx workbook (no macros), then upload it.",
    );
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    throw new FinanceError("This file could not be read as an Excel workbook.");
  }
  // A number formatted as a percentage is read as Excel shows it: 0.7 shown as 70% reads "70%" (review, 2026-12-09).
  const asShown = (v: unknown, numFmt: string | undefined): Cell => {
    const n =
      typeof v === "number"
        ? v
        : typeof (v as { result?: unknown })?.result === "number"
          ? (v as { result: number }).result
          : null;
    return n !== null && numFmt?.includes("%") ? `${Number((n * 100).toFixed(6))}%` : cellText(v);
  };
  return wb.worksheets.map((ws) => {
    const rows: Cell[][] = [];
    for (let i = 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      const values = row.values;
      rows.push(Array.isArray(values) ? values.slice(1).map((v, j) => asShown(v, row.getCell(j + 1).numFmt)) : []);
    }
    return { name: ws.name, rows };
  });
}

// Sheets -> a workbook. A cell given as { n: '813000.00' } becomes a number, shown with its decimals.
export async function writeWorkbook(sheets: { name: string; rows: OutCell[][] }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const { name, rows } of sheets) {
    const ws = wb.addWorksheet(name.replace(/[\\/*?:[\]]/g, " ").slice(0, 31) || "Sheet");
    rows.forEach((cells, i) => {
      const row = ws.addRow(cells.map((c) => (c && typeof c === "object" ? Number(c.n) : (c ?? ""))));
      if (!i) row.font = { bold: true };
      cells.forEach((c, j) => {
        if (c && typeof c === "object") row.getCell(j + 1).numFmt = /\.\d{2}$/.test(c.n) ? "#,##0.00" : "0.########";
      });
    });
    ws.columns.forEach((col) => {
      let longest = 0;
      col.eachCell?.((c) => {
        longest = Math.max(longest, cellText(c.value).length);
      });
      col.width = Math.min(Math.max(12, longest + 2), 44);
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
