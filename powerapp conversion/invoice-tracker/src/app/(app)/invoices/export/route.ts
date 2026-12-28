import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { listRecords } from "@/lib/data/records";
import { writeWorkbook } from "@/lib/files/workbooks";
import { entrySheet } from "@/lib/finance/sheets";

// Invoice history as a file: /invoices/export?jda=jda1&partner=IBM&status=pending (each filter optional), from the
// Tools menu's "Download this table" (owner, 2026-12-09). The invoices that are not deleted, one per row, in the
// columns the register is read in. Signed-in people only, and never cached; it stays inside the company.
export async function GET(request: NextRequest) {
  await requireUser();
  const q = request.nextUrl.searchParams;
  const jda = q.get("jda") ?? "";
  const partner = q.get("partner") ?? "";
  const status = q.get("status") ?? "";
  const rows = (await listRecords("entry", { jdaId: jda || undefined }))
    .filter((i) => (!partner || i.partner === partner) && (!status || i.status === status))
    .sort((a, b) => (a.documentDate ?? "").localeCompare(b.documentDate ?? ""));
  const name = ["invoices", jda, status].filter((p) => /^[a-z0-9]+$/.test(p)).join("-");
  const body = new Uint8Array(await writeWorkbook([{ name: "Invoices", rows: entrySheet(rows) }]));
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
