import "server-only";
import { partnerKey, paymentTable, rowId, rowKey, type PaymentRow } from "@/lib/finance/core";
import { isJdaId } from "@/lib/jdas";
import { listRecords } from "./records";

// The Payment Table as the screen and the download both show it: sanctioned amounts against what CJI3 paid
// (owner, 2026-10-26), in the month it was paid (owner, 2026-12-08), for one JDA or all, one year or all.
// `byProject`: one row per project + partner + month, for the screen's JDA > project > partner layout (owner,
// 2026-12-08: "break it up by JDA, then project, then partner"); without it, one per partner + month, as the
// downloads have it.
export type PaymentFilter = { jda?: string; year?: string; byProject?: boolean };

export type PaymentLine = PaymentRow & {
  /** The MVPs or deliverables of the row's sanctioned amounts (owner, 2026-11-23). */
  mvp: string;
};

export async function paymentRows({
  jda,
  year,
  byProject = false,
}: PaymentFilter): Promise<{ rows: PaymentLine[]; years: string[] }> {
  const jdaId = jda && isJdaId(jda) ? jda : undefined;
  const [sanctioned, invoices] = await Promise.all([
    listRecords("sanctioned", { jdaId }),
    listRecords("entry", { jdaId }),
  ]);
  // every invoice: Total invoiced counts each live one in its own month, Paid counts what CJI3 paid in the month
  // it was paid (owner, 2026-12-08); paymentTable adds both up
  const every = paymentTable(sanctioned, invoices);
  const mvps = new Map<string, Set<string>>();
  for (const s of sanctioned)
    if (!s.deletedAt && s.mvp) mvps.set(rowKey(s), (mvps.get(rowKey(s)) ?? new Set()).add(s.mvp));
  const perProject: PaymentLine[] = every.map((r) => ({ ...r, mvp: [...(mvps.get(r.key) ?? [])].join("; ") }));
  const lines = byProject
    ? perProject.sort(
        (a, b) =>
          a.projectCode.localeCompare(b.projectCode) ||
          partnerKey(a.partner).localeCompare(partnerKey(b.partner)) ||
          a.month.localeCompare(b.month),
      )
    : byPartner(perProject);
  const years = [...new Set(lines.map((r) => r.month.slice(0, 4)))].sort();
  return { rows: /^\d{4}$/.test(year ?? "") ? lines.filter((r) => r.month.startsWith(year!)) : lines, years };
}

// One row per JDA + partner + month (owner, 2026-11-23: "replace the code with partners, the code never
// existed, it was just stand-ins"): the rows of a partner's projects in a month are added together, so the
// placeholder project codes (AA, CB…) disappear from the table. A partner is told apart ignoring case. Its
// id is the partner and the month: IBM-2608.
function byPartner(rows: PaymentLine[]): PaymentLine[] {
  const merged = new Map<string, PaymentLine>();
  for (const r of rows) {
    const key = [r.jdaId, partnerKey(r.partner), r.month].join("|");
    const was = merged.get(key);
    if (!was) {
      merged.set(key, {
        ...r,
        key,
        id: rowId("", r.partner, r.month),
        projectId: "",
        projectCode: "",
      });
      continue;
    }
    const mvp = [...new Set([was.mvp, r.mvp].flatMap((m) => m.split("; ")).filter(Boolean))].join("; ");
    const withTaxMinor = was.withTaxMinor + r.withTaxMinor;
    const actualMinor = was.actualMinor + r.actualMinor;
    const varianceMinor = actualMinor - withTaxMinor;
    merged.set(key, {
      ...was,
      sanctioned: [...was.sanctioned, ...r.sanctioned],
      invoices: [...was.invoices, ...r.invoices],
      ptMyrMinor: was.ptMyrMinor + r.ptMyrMinor,
      withTaxMinor,
      actualMinor,
      varianceMinor,
      invoicedMinor: was.invoicedMinor + r.invoicedMinor,
      flag: varianceMinor > 0 ? "over" : varianceMinor < 0 ? "under" : "within",
      mvp,
    });
  }
  return [...merged.values()].sort(
    (a, b) => partnerKey(a.partner).localeCompare(partnerKey(b.partner)) || a.month.localeCompare(b.month),
  );
}
