// What the address bar shows for an open file's tab. A cloud file shows its own address, /<owner's handle>/<folders>/
// <name>[.<extension>] (the Files app's link), so a copied URL opens it on any device it is shared to (PathOpen); the
// app's page follows after "/-" (/simon/plans/q3.board/-/runs/3). Any other file shows /apps/<live file id>[/<page>],
// which only this device knows. A tab's address is learned once its frame opens; a URL of either kind names the tab.

const byId = new Map<string, { path: string; shown: string }>();

/** A path's segments decoded, to compare an address however a browser encoded it. */
const decoded = (p: string) => {
  try {
    return p.split("/").map(decodeURIComponent).join("/");
  } catch {
    return p;
  }
};

/** Live file `id` is the cloud file at `path`, shown as `shown` (with its app's extension); undefined: none. */
export function setFileAddress(id: string, address: { path: string; shown: string } | undefined): void {
  if (address) byId.set(id, address);
  else byId.delete(id);
}

/** The address live file `id`'s tab shows, percent-encoded, if it is a cloud file whose address is known. */
export function fileAddress(id: string): string | undefined {
  const a = byId.get(id);
  return a && a.shown.split("/").map(encodeURIComponent).join("/");
}

/** A file's address without its app's page (what the cloud resolves), from a pathname. */
export const addressPart = (pathname: string): string => {
  const cut = pathname.search(/\/-(\/|$)/);
  return cut >= 0 ? pathname.slice(0, cut) : pathname;
};

/**
 * The tab a pathname names and the app's page in it ("/runs/3"; undefined for the file's root): /apps/<id>[/<page>], or
 * an open cloud file's address [/-/<page>].
 */
export function tabAt(pathname: string): { id: string; page?: string } | undefined {
  const m = /^\/apps\/([^/]+)(\/.*)?$/.exec(pathname);
  if (m) return { id: m[1], page: m[2] };
  const base = addressPart(pathname);
  const page = pathname.slice(base.length + 2) || undefined;
  const want = decoded(base);
  for (const [id, a] of byId) if (a.path === want || a.shown === want) return { id, page: page && `/${page.replace(/^\//, "")}` };
  return undefined;
}
