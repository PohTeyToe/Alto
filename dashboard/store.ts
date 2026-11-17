// Who sees the App Store (dashboard/worker.ts): members of the assistant-ui
// organization. The catalog and the apps only the store lists answer 401
// signed out and 403 to anyone else; the dashboard hides the store when the
// catalog does not load (src/lib/catalog.ts).
import type { Session } from "aui-auth";

/** The organizations whose members see the App Store, by slug (APPOS_STORE_ORGS overrides). */
export const STORE_ORGS = ["assistant-ui"];

/**
 * App folders under /apps/ that only the App Store lists. Docs and Draw are
 * not here: their install links and update feeds predate the store, and
 * everyone's installed copies update from them.
 */
export const STORE_ONLY_DIRS = new Set(["riff"]);

/** Bound on asking accounts for the rest of someone's organizations (past twenty). */
const ORG_LOOKUP_TIMEOUT_MS = 5000;

/** The path as the static assets would resolve it: decoded, no repeated slashes, any case. */
function normalize(pathname: string) {
  let p = pathname;
  try {
    p = decodeURIComponent(p);
  } catch {
    /* left encoded */
  }
  return p.replace(/[\\/]+/g, "/").toLowerCase();
}

/** The catalog, and everything in a store-only app's folder. */
export function isStorePath(pathname: string) {
  const p = normalize(pathname);
  if (p === "/apps/catalog.json") return true;
  const m = /^\/apps\/([^/]+)(\/|$)/.exec(p);
  return !!m && STORE_ONLY_DIRS.has(m[1]!);
}

type OrgRef = { id: string; slug: string };

/**
 * The person's organizations: the token lists up to twenty; past that
 * (`orgs_more`) the rest come from accounts' GET /api/oidc/organizations.
 * A failed lookup falls back to what the token lists.
 */
async function organizations(session: Session, issuer: string | undefined, fetchFn: typeof fetch): Promise<OrgRef[]> {
  if (!session.principal.orgsMore || !issuer) return session.orgs;
  try {
    const res = await fetchFn(new URL("/api/oidc/organizations", issuer), {
      headers: { authorization: `Bearer ${session.accessToken}` },
      signal: AbortSignal.timeout(ORG_LOOKUP_TIMEOUT_MS),
    });
    const rows = res.ok ? ((await res.json()) as unknown) : [];
    const listed = Array.isArray(rows)
      ? rows.filter((r): r is OrgRef => typeof r?.id === "string" && typeof r?.slug === "string")
      : [];
    return [...session.orgs, ...listed];
  } catch {
    return session.orgs;
  }
}

/**
 * A member of one of `orgs` (by slug, from the access token's `orgs` claim),
 * or assistant-ui staff (accounts' `staff` claim).
 */
export async function isStoreMember(
  session: Session,
  { issuer, orgs = STORE_ORGS, fetch: fetchFn = fetch }: { issuer?: string; orgs?: string[]; fetch?: typeof fetch } = {},
): Promise<boolean> {
  if (session.staff) return true;
  const allowed = new Set(orgs.map((o) => o.toLowerCase()));
  return (await organizations(session, issuer, fetchFn)).some((o) => allowed.has(o.slug.toLowerCase()));
}
