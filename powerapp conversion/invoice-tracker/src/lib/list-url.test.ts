import { describe, expect, it } from "vitest";
import { parseListUrl } from "./list-url";

// A Microsoft List's link, as people copy it: from the address bar or from SharePoint's Share button.
describe("a Microsoft List's link", () => {
  it("is read from the address bar, a team site, or a shared link to a List in someone's OneDrive", () => {
    expect(parseListUrl("https://contoso.sharepoint.com/sites/Finance/Lists/Invoices/AllItems.aspx?view=1")).toEqual({
      host: "contoso.sharepoint.com",
      sitePath: "sites/Finance",
      listName: "Invoices",
    });
    expect(parseListUrl("https://contoso.sharepoint.com/teams/JDA%201/Lists/Invoice%20Approvals")).toEqual({
      host: "contoso.sharepoint.com",
      sitePath: "teams/JDA 1",
      listName: "Invoice Approvals",
    });
    // the owner's link (2026-11-18): a List in a personal OneDrive, shared
    expect(
      parseListUrl(
        "https://petronas-my.sharepoint.com/:l:/r/personal/wannurfarrairdina_wa_petronas_com/Lists/Master%20List?e=lOPIux",
      ),
    ).toEqual({
      host: "petronas-my.sharepoint.com",
      sitePath: "personal/wannurfarrairdina_wa_petronas_com",
      listName: "Master List",
    });
  });

  it("refuses anything that is not a List on SharePoint", () => {
    for (const bad of [
      "http://contoso.sharepoint.com/sites/F/Lists/I", // not https
      "https://evil.com/sites/F/Lists/I", // not SharePoint
      "https://contoso.sharepoint.com.evil.com/sites/F/Lists/I",
      "https://contoso.sharepoint.com/sites/F/Shared%20Documents/a.xlsx", // a file, not a List
      "https://contoso.sharepoint.com/sites/F/Lists/%E0%A4%A", // a broken address
      "not a link",
      "",
    ])
      expect(parseListUrl(bad), bad).toBeNull();
  });
});
