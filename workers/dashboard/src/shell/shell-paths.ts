// Which addresses of the shell name something, for the shell and the worker that answers the
// others with a 404 (the Worker's shellFile). Pure.
import { cleanHandle } from "../../../../packages/protocol/src/handles.ts";
import { LINKED, PAGE_NAMES } from "../../../../packages/protocol/src/shell-pages.ts";
import { miniAt } from "../mini/apps.ts";
import { GUEST_PAGES } from "./pages.ts";

/** Whether a path is one of GUEST_PAGES, or under it. */
export const isGuestPage = (pathname: string): boolean => GUEST_PAGES.includes(pathname.split("/").find(Boolean)?.toLowerCase() ?? "");

/** Whether a path can be a file's address: a handle, then at least a name. */
export function isAddress(pathname: string): boolean {
  const [handle, ...rest] = pathname.split("/").filter(Boolean);
  if (!rest.length) return false;
  try {
    cleanHandle(handle);
    return true;
  } catch {
    return false;
  }
}

/** The handle a path is alone, which is its person's page; undefined for any other path. */
export function handleAt(pathname: string): string | undefined {
  const [handle, ...rest] = pathname.split("/").filter(Boolean);
  if (rest.length) return undefined;
  try {
    return cleanHandle(handle);
  } catch {
    return undefined;
  }
}

/** `value`, when it is a page of this shell's that a link may open: Home, one of LINKED, a person's page, or a file's address. */
export function linkedPage(value: unknown): string | undefined {
  const url = typeof value === "string" && value.length <= 8192 ? URL.parse(value) : null;
  if (!url || url.origin !== location.origin || url.username || url.password) return undefined;
  const first = url.pathname.split("/").find(Boolean)?.toLowerCase();
  // An encoded dot or backslash is no link's.
  if (/%(2e|5c)/i.test(url.pathname)) return undefined;
  const may = first === undefined || (PAGE_NAMES.includes(first) ? LINKED.includes(first) : isAddress(url.pathname) || handleAt(url.pathname) !== undefined);
  return may ? url.href : undefined;
}

/** Whether nothing can be at a path: none of the shell's pages (which the router finds in any case), no person's, and no file's address. */
export function isNowhere(pathname: string): boolean {
  const first = pathname.split("/").find(Boolean);
  // An app by itself has a page of its own there, not the shell's.
  if (miniAt(pathname)) return false;
  return first !== undefined && !PAGE_NAMES.includes(first.toLowerCase()) && !isAddress(pathname) && handleAt(pathname) === undefined;
}
