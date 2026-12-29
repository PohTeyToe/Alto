import type { InstalledApp } from "../../lib/apps";
import { declares, notDeclared, type Api } from "../../../../../packages/app-bundle/src/swbn/manifest";

// The requests the @alto-os/sdk SDK in an app's frame makes of the shell that cloudRequest answers (sdk-handler.ts): launch()
// forwards exactly these to it, so a new one is added here once, and cloudRequest answers each.
export const SDK_REQUESTS: ReadonlySet<string> = new Set([
  "alto:hello",
  "alto:removed-done",
  "alto:new-grain",
  "alto:open-grain",
  "alto:files-open",
  "alto:files-links",
  "alto:files-new",
  "alto:files-save",
  "alto:move-file",
  "alto:files-list",
  "alto:files-recent",
  "alto:files-open-address",
  "alto:files-all",
  "alto:files-open-in",
  "alto:open-web",
  "alto:install",
  // The Explore app's own (apps/explore/src/shell.ts): the SDK has no call for them.
  "alto:store-rows",
  "alto:store-tools",
  "alto:store-show",
  "alto:storage",
  "alto:files-close-open-web",
  "alto:files-do",
  "alto:set-title",
  "alto:share-sheet",
  "alto:share-file",
  "alto:sign-in",
  "alto:check-update",
  "alto:dbat-broker",
  "alto:dbat-build",
  "alto:dbat-connect",
  "alto:agents-start",
  "alto:agents-list",
  "alto:agents-end",
  "alto:agents-attach",
  "alto:agents-detach",
  "alto:agents-watch",
  "alto:agents-unwatch",
  "alto:agents-show",
  "alto:sign",
  "alto:old-chats",
  "alto:drafts-create",
  "alto:drafts-read",
  "alto:drafts-write",
  "alto:drafts-open",
  "alto:drafts-logs",
]);

/**
 * The requests that are an API alto.apis lists (swbn/manifest.ts APIS), by message: refused at once ("not-declared")
 * for an app whose manifest has alto.apis without it. "ai" and "microphone" are their ports' (alto:ai, alto:voice)
 * and the permission prompt's (requestPermission).
 */
export const API_OF: Record<string, Api> = {
  "alto:files-list": "files",
  "alto:files-recent": "files",
  "alto:files-open": "files",
  "alto:files-links": "files",
  "alto:files-new": "files",
  "alto:files-save": "files",
  "alto:files-open-address": "files",
  "alto:files-all": "files",
  "alto:files-open-in": "files",
  "alto:files-do": "files",
  "alto:files-close-open-web": "files",
  "alto:new-grain": "files",
  "alto:open-grain": "files",
  "alto:share-file": "files",
  "alto:install": "install",
  "alto:store-rows": "install",
  "alto:store-tools": "install",
  "alto:store-show": "install",
  "alto:agents-start": "agents",
  "alto:agents-list": "agents",
  "alto:agents-end": "agents",
  "alto:agents-attach": "agents",
  "alto:agents-detach": "agents",
  "alto:agents-watch": "agents",
  "alto:agents-unwatch": "agents",
  "alto:agents-show": "agents",
  "alto:sign": "agents",
  "alto:drafts-create": "drafts",
  "alto:drafts-read": "drafts",
  "alto:drafts-write": "drafts",
  "alto:drafts-open": "drafts",
  "alto:drafts-logs": "drafts",
};

/** Throws `refuse(message)` when the app's manifest has alto.apis without `api`. */
export function mustDeclare<E extends Error>(app: Pick<InstalledApp, "apis">, api: Api | undefined, refuse: (message: string) => E): void {
  if (api && !declares(app.apis, api)) throw refuse(notDeclared(api));
}

/** What a read-only frame (a file another app shows, alto.embedFile) may ask its shell: to start, its tokens, and reads. */
export const READ_ONLY_ASKS = new Set([
  "alto:hello",
  "alto:removed-done",
  "alto:dbat-broker",
  "alto:dbat-connect",
  "alto:dbat-build",
  "alto:files-list",
  "alto:files-recent",
  "alto:check-update",
]);
export const READ_ONLY = "This file is shown inside another app, read-only. Open it to change it.";
