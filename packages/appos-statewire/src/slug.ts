// appOS's slug rule, one copy: the cloud's workspace names its files with it (workers/cloud/workspace.ts) and
// Switchboard its connections (apps/switchboard/backend/src/store.ts), so an agent sees both spelled alike.

/**
 * `name` in lowercase letters, digits and dashes (accents dropped), at most `max` characters, and unique among
 * `taken` with -2, -3, …. `fallback` when nothing is left of it.
 */
export function slugFor(name: string, taken: ReadonlySet<string>, { max, fallback }: { max: number; fallback: string }): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/, "") || fallback;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const s = `${base.slice(0, max - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!taken.has(s)) return s;
  }
}
