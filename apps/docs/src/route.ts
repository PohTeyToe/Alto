// Hash routes: #/<page> or #/<page>/<heading>, where a page in a folder is
// <folder>/<name> (#/spec/signing). Shared by the reader and its tests.

/**
 * The page and heading a hash route (`#/spec/signing/keys`) shows, or the
 * route to redirect to for an old flat link (`#/signing/keys`). Anything
 * unknown shows the first page.
 */
export function resolveRoute(
  hash: string,
  pages: { slug: string }[],
  redirects: Record<string, string>,
): { index: number; section: string; redirect?: string } {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const find = (slug: string) => pages.findIndex((p) => p.slug === slug);
  for (const n of [2, 1]) {
    const index = find(parts.slice(0, n).join("/"));
    if (parts.length >= n && index >= 0) return { index, section: parts[n] ?? "" };
  }
  const moved = parts[0] && Object.hasOwn(redirects, parts[0]) ? redirects[parts[0]] : undefined;
  if (moved) {
    const section = parts[1] ?? "";
    return { index: find(moved), section, redirect: `#/${moved}${section ? `/${section}` : ""}` };
  }
  // A section name alone opens its first page.
  const first = parts[0] ? pages.findIndex((p) => p.slug.startsWith(`${parts[0]}/`)) : -1;
  return { index: Math.max(0, first), section: "" };
}
