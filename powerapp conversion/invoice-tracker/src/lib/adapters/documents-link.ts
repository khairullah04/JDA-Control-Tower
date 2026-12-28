import { FinanceError } from "@/lib/data/base";
import { isWebLink } from "@/lib/finance/list";
import type { Documents } from "./types";

// Supporting documents, now: a link to where the document already is (SharePoint, OneDrive). The app
// keeps the address only, never the file. Only http(s) addresses are kept: anything else would not open,
// or could be harmful.
export const linkDocuments: Documents = {
  name: "link",
  link(url) {
    const address = String(url ?? "").trim();
    if (!isWebLink(address))
      throw new FinanceError("A supporting document must be a web link starting with http:// or https://.");
    return address;
  },
  upload: null,
};
