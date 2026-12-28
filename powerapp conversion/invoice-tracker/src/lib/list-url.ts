// A Microsoft List's link, as it opens in the browser or as SharePoint's Share button gives it, read into
// the SharePoint host, the site's path and the List's name. Pure: the settings check and the List reader
// both use it.
//   https://contoso.sharepoint.com/sites/Finance/Lists/Invoices/AllItems.aspx
//   https://contoso.sharepoint.com/teams/JDA%201/Lists/Invoice%20Approvals
//   https://petronas-my.sharepoint.com/:l:/r/personal/aina_petronas_com/Lists/Master%20List?e=lOPIux
//     (a List in someone's OneDrive; ":l:/r/" is how a shared link is written)
export type ListLocation = { host: string; sitePath: string; listName: string };

export function parseListUrl(link: string): ListLocation | null {
  let u: URL;
  try {
    u = new URL(String(link ?? "").trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !/^[\w-]+\.sharepoint\.com$/i.test(u.hostname)) return null;
  let path: string;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  path = path.replace(/^\/:[a-z]:\/[rsg]\//i, "/"); // a shared link: /:l:/r/sites/... -> /sites/...
  const m = /^\/((?:sites|teams|personal)\/[^/]+)\/Lists\/([^/]+)/i.exec(path);
  return m ? { host: u.hostname.toLowerCase(), sitePath: m[1], listName: m[2] } : null;
}
