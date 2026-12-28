import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fileList } from "@/lib/adapters/list-file";
import { readCji3 } from "@/lib/finance/cji3";
import { readSheets } from "./workbooks";

// The weekly Markdown files read exactly like the spreadsheets they were made from (tests/fixtures/): the same
// invoices from the List, the same CJI3 lines.
const sample = (name: string) => readFileSync(`tests/fixtures/${name}`);

describe("weekly Markdown files", () => {
  it("give the same List rows as the CSV export", async () => {
    const csv = await fileList.rows({ name: "list.csv", bytes: sample("microsoft-list-sample.csv") });
    const md = await fileList.rows({ name: "list.md", bytes: sample("microsoft-list-week-47.md") });
    expect(md.headers).toEqual(csv.headers);
    // supporting documents are written as [label](url) in Markdown and "label | url" in the CSV: both read as links
    const plain = (rows: typeof csv.rows) =>
      rows.map((r) => ({
        ...r,
        "Supporting Documents": String(r["Supporting Documents"]).replace(/\[(.*?)\]\((.*?)\)/g, "$1 | $2"),
      }));
    expect(plain(md.rows)).toEqual(plain(csv.rows));
    expect(md.rows.length).toBe(5);
  });

  it("give the same CJI3 lines as the Excel file, week after week", async () => {
    for (const [xlsx, md] of [
      ["cji3-jda3-sample.xlsx", "cji3-jda3-week-47.md"],
      ["cji3-jda3-sample-changed.xlsx", "cji3-jda3-week-48.md"],
    ]) {
      const fromExcel = readCji3(await readSheets(xlsx, sample(xlsx)));
      const fromMd = readCji3(await readSheets(md, sample(md)));
      expect(fromMd.lines.length).toBeGreaterThanOrEqual(3); // week 48 holds only its new payments
      // the row numbers differ (the Markdown has no blank rows); they only number messages, never match a line
      const same = <T extends { line: number }>(xs: T[]) => xs.map((x) => ({ ...x, line: 0 }));
      expect(same(fromMd.lines)).toEqual(same(fromExcel.lines));
      expect(same(fromMd.malformed).length).toEqual(same(fromExcel.malformed).length);
    }
  });

  it("the CJI3 CSV samples give the same lines as their Excel files", async () => {
    for (const name of ["cji3-jda3-sample", "cji3-jda3-sample-changed"]) {
      const fromExcel = readCji3(await readSheets(`${name}.xlsx`, sample(`${name}.xlsx`)));
      const fromCsv = readCji3(await readSheets(`${name}.csv`, sample(`${name}.csv`)));
      expect(fromCsv.lines.length).toBeGreaterThanOrEqual(3);
      expect(fromCsv.lines).toEqual(fromExcel.lines);
      expect(fromCsv.malformed).toEqual(fromExcel.malformed);
    }
  });

  it("refuses a Markdown file with no table, saying what a table looks like", async () => {
    await expect(readSheets("notes.md", Buffer.from("# Notes\n\nNo table here."))).rejects.toThrow(/line of dashes/);
  });
});
