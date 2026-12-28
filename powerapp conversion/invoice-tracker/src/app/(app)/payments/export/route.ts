import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { paymentRows } from "@/lib/data/payment-table";
import { writeWorkbook } from "@/lib/files/workbooks";
import { paymentSheet, toCsv } from "@/lib/finance/sheets";

// The Payment Table as a file: /payments/export?jda=jda1&year=2026&format=xlsx (or csv). The same rows as
// the screen, one line per invoice. Signed-in people only, and never cached.
export async function GET(request: NextRequest) {
  await requireUser();
  const q = request.nextUrl.searchParams;
  const jda = q.get("jda") ?? "";
  const year = q.get("year") ?? "";
  const { rows } = await paymentRows({ jda, year });
  const sheet = paymentSheet(rows);
  const name = ["payment-table", jda, year].filter((p) => /^[a-z0-9]+$/.test(p) || p === "payment-table").join("-");
  const csv = q.get("format") === "csv";
  // "﻿" tells Excel the CSV is UTF-8
  const body = csv ? "﻿" + toCsv(sheet) : new Uint8Array(await writeWorkbook([{ name: "Payment table", rows: sheet }]));
  return new Response(body, {
    headers: {
      "Content-Type": csv
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.${csv ? "csv" : "xlsx"}"`,
      "Cache-Control": "no-store",
    },
  });
}
