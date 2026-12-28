import "server-only";
import { FinanceError } from "@/lib/data/base";
import type { ListRow } from "@/lib/finance/list";
import { parseListUrl } from "@/lib/list-url";
import type { Graph } from "./microsoft";
import type { ListSource } from "./types";

// The List, later: read where it lives, through Microsoft Graph. Rows come back by the columns' display
// names (a column shown as "Vendor" may be called "field_1" inside), so they look exactly like an
// export's rows and the same column mapping reads both.
const MAX_ITEMS = 5000;
// What SharePoint adds to every item, which is not a column of the List.
const NOT_COLUMNS = new Set([
  "ContentType",
  "Edit",
  "LinkTitle",
  "LinkTitleNoMenu",
  "ItemChildCount",
  "FolderChildCount",
  "AppAuthor",
  "AppEditor",
]);
type Columns = { value?: { name: string; displayName?: string }[] };
type Items = { value?: { id: string; fields?: ListRow }[]; "@odata.nextLink"?: string };

type Where = { siteId?: string; listId?: string; listUrl?: string };
type Lists = { value?: { id: string; name?: string; displayName?: string; webUrl?: string }[] };

// The List's address in Graph: from its ids when they are given, otherwise looked up once from its link.
async function listBase(graph: Graph, where: Where): Promise<string> {
  if (where.siteId && where.listId)
    return `/sites/${encodeURIComponent(where.siteId)}/lists/${encodeURIComponent(where.listId)}`;
  const at = parseListUrl(where.listUrl ?? "");
  if (!at)
    throw new FinanceError("The List's link (MS_LIST_URL) cannot be read. Please copy it again from the browser.", 502);
  const site = await graph.call<{ id?: string }>(
    `/sites/${at.host}:/${at.sitePath.split("/").map(encodeURIComponent).join("/")}`,
  );
  if (!site.id) throw new FinanceError("The List's site could not be found. Please check its link.", 502);
  // the link names the List by its address, which can differ from its title: look it up among the site's lists
  const all =
    (await graph.call<Lists>(`/sites/${encodeURIComponent(site.id)}/lists?$select=id,name,displayName,webUrl`)).value ??
    [];
  const wanted = at.listName.toLowerCase();
  const list =
    all.find((l) => {
      try {
        return decodeURIComponent(new URL(l.webUrl ?? "").pathname)
          .toLowerCase()
          .endsWith(`/lists/${wanted}`);
      } catch {
        return false;
      }
    }) ?? all.find((l) => l.displayName?.toLowerCase() === wanted || l.name?.toLowerCase() === wanted);
  if (!list) throw new FinanceError(`The List "${at.listName}" could not be found on its site. Check its link.`, 502);
  return `/sites/${encodeURIComponent(site.id)}/lists/${encodeURIComponent(list.id)}`;
}

export function graphList(graph: Graph, where: Where): ListSource {
  let found: Promise<string> | null = null; // looked up once, then kept
  return {
    name: "graph",
    needsFile: false,
    async rows() {
      found ??= listBase(graph, where).catch((e) => {
        found = null; // a failed look-up is tried again next time
        throw e;
      });
      const base = await found;
      const columns = (await graph.call<Columns>(`${base}/columns?$select=name,displayName`)).value ?? [];
      const shown = new Map(columns.map((c) => [c.name, c.displayName || c.name]));
      const rows: ListRow[] = [];
      let next: string | undefined = `${base}/items?expand=fields&$top=500`;
      while (next) {
        const page: Items = await graph.call<Items>(next);
        for (const item of page.value ?? []) {
          const fields = Object.entries(item.fields ?? {})
            .filter(([k]) => !k.startsWith("@") && !k.startsWith("_") && !NOT_COLUMNS.has(k))
            .map(([k, v]) => [shown.get(k) ?? k, v] as const);
          rows.push({ ID: String(item.id), ...Object.fromEntries(fields) });
        }
        next = page["@odata.nextLink"];
        // Never a silent cut: invoices left out without a word would simply go unapproved.
        if (next && rows.length >= MAX_ITEMS)
          throw new FinanceError(
            `The List holds more than ${MAX_ITEMS.toLocaleString("en")} items. Archive the settled ones in the List, then read it again.`,
          );
      }
      return { headers: [...new Set(rows.flatMap((r) => Object.keys(r)))], rows };
    },
  };
}
