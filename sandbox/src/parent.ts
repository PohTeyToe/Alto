import { ALLOWED_PARENTS } from "./config";

/** The embedding appOS origin, if it is allowed. */
export function allowedParentOrigin(): string | undefined {
  if (window.parent === window) return undefined;
  let origin: string | undefined = location.ancestorOrigins?.[0];
  if (!origin) {
    try {
      origin = document.referrer ? new URL(document.referrer).origin : undefined;
    } catch {
      origin = undefined;
    }
  }
  return origin && ALLOWED_PARENTS.includes(origin) ? origin : undefined;
}
