import "server-only";
import { FinanceError } from "@/lib/data/base";
import { readSheets } from "@/lib/files/workbooks";
import { rowsFromSheet } from "@/lib/finance/list";
import type { ListSource } from "./types";

// The List, now: uploaded weekly as a Markdown file with a table of the invoices (owner, 2026-11-18), or
// an export of the List (Export -> Export to Excel or CSV). Nothing is asked of IT. The file is checked like every upload (size, type, no macros).
export const fileList: ListSource = {
  name: "file",
  needsFile: true,
  async rows(upload) {
    if (!upload?.bytes.length)
      throw new FinanceError("Please select the List file first (Markdown .md, .xlsx or .csv).");
    const found = rowsFromSheet(await readSheets(upload.name, upload.bytes));
    if (!found.rows.length)
      throw new FinanceError(
        "No invoices were found in this file. It needs a row of column names with the invoices under it.",
      );
    return found;
  },
};
