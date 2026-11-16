// Versions and builds, as on iOS and Android.
//
//   "version": "2.3.1"          what people see in App info; free-form
//   "appos": { "build": 42 }    a positive integer that goes up with every
//                               published build
//
// Ordering (anti-rollback, "is this an update?", the cloud's upgrade
// rules) compares builds, never display versions. Apps published before
// builds existed have only a dot-number version ("1.0.0"); they still
// order among themselves by those numbers. A bundle with a build is newer
// than any bundle without one: adopting builds is a one-way step, so the
// first build-numbered release (say "0.0.1", build 2) updates every
// legacy install, even "1.0.0", and a legacy bundle can never roll an app
// back once a build has run.
//
// No DOM, no network: the dashboard, the sandbox, the cloud and the tests
// share this file.

/** A bundle's place in its app's history. */
export interface Release {
  /** The manifest's "version": display only once `build` is set. */
  version?: string;
  /** appos.build. */
  build?: number;
}

/** Largest build number accepted (fits every store and header). */
export const MAX_BUILD = 2 ** 31 - 1;
/** Longest display version accepted. */
export const MAX_VERSION_LENGTH = 64;

/** "1.2.3" -> [1, 2, 3]. Undefined if it is not 1–4 dot-separated integers. */
export function parseVersion(v: string): number[] | undefined {
  if (!/^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){0,3}$/.test(v)) return undefined;
  return v.split(".").map(Number);
}

/** Compares versions; missing parts are 0 ("1" == "1.0"). */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** appos.build: a positive integer, or undefined. */
export function parseBuild(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_BUILD ? v : undefined;
}

/** A display version: 1–64 characters, no control characters. */
export function isDisplayVersion(v: unknown): v is string {
  // eslint-disable-next-line no-control-regex
  return typeof v === "string" && v.length >= 1 && v.length <= MAX_VERSION_LENGTH && !/[\u0000-\u001f\u007f]/.test(v);
}

/**
 * Why a bundle's release is not acceptable, or undefined. With a build the
 * version is display text; without one it must be a dot-number (missing
 * counts as "0"), because it is what orders the app.
 */
export function releaseError(r: Release): string | undefined {
  if (r.build !== undefined) {
    if (parseBuild(r.build) === undefined) return `appos.build must be a whole number from 1 to ${MAX_BUILD}.`;
    if (r.version !== undefined && !isDisplayVersion(r.version)) {
      return `The manifest version must be 1 to ${MAX_VERSION_LENGTH} characters.`;
    }
    return undefined;
  }
  const version = r.version ?? "0";
  if (!parseVersion(version)) {
    return `The manifest version "${version}" is not like 1.2.3. Add appos.build to use any version text.`;
  }
  return undefined;
}

/** A stored release: older records kept only the version string. */
export function asRelease(r: Release | string | undefined | null): Release {
  if (typeof r === "string") return { version: r };
  if (!r || typeof r !== "object") return {};
  return {
    ...(typeof r.version === "string" ? { version: r.version } : {}),
    ...(parseBuild(r.build) !== undefined ? { build: r.build } : {}),
  };
}

/**
 * -1, 0 or 1. Both with builds: by build. Neither: by dot-version (one
 * that doesn't parse counts as 0). Mixed: the one with a build is newer.
 */
export function compareReleases(a: Release, b: Release): number {
  const x = parseBuild(a.build);
  const y = parseBuild(b.build);
  if (x !== undefined && y !== undefined) return Math.sign(x - y);
  if (x !== undefined) return 1;
  if (y !== undefined) return -1;
  return compareVersions(parseVersion(a.version ?? "0") ?? [0], parseVersion(b.version ?? "0") ?? [0]);
}

export const releaseLess = (a: Release, b: Release) => compareReleases(a, b) < 0;

/** The same build: equal builds, or (no builds) the same version text. */
export function sameRelease(a: Release, b: Release): boolean {
  if (a.build !== undefined || b.build !== undefined) return a.build === b.build;
  return (a.version ?? "0") === (b.version ?? "0");
}

/** "2.3.1 (42)", or the version alone for apps without builds. */
export function releaseLabel(r: Release): string {
  const version = r.version ?? (r.build === undefined ? "0" : undefined);
  if (r.build === undefined) return version!;
  return version ? `${version} (${r.build})` : `build ${r.build}`;
}

/** The higher of two releases (ties keep `a`). */
export function maxRelease(a: Release, b: Release): Release {
  return compareReleases(b, a) > 0 ? b : a;
}
