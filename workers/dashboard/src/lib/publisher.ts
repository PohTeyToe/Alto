// Who an app is by, as appOS checked it: never a name the app gives itself. App info, Home and the tab say it; so do
// appOS's dialogs that ask the person something for an app (PermissionPrompts), under the app's name.

import type { AppSummary } from "./apps";
import { parseDid } from "./swbn/identity.ts";
import { hostedBy } from "./remote.ts";
import { readMintDid } from "../../../cloud/mint-did.ts";

/** What publisherLabel reads: the app's record, as installed (InstalledApp has every field). */
export type PublisherOf = Pick<AppSummary, "bundleId" | "signedHere" | "source" | "sandbox" | "provenance" | "trust"> & { verifiedId?: string; remote?: unknown };

interface PublisherInfo {
  text: string;
  verified: boolean;
  /** Imported unsigned: signed on this device only so it can run. */
  unsigned?: boolean;
  /** A did:web or did:plc app's publisher, as text: its DID's host, or the DID. */
  who?: string;
}

/**
 * Who an app is by: "by simonfarshid.com ✓" (did:web) or "by did:plc:… ✓"
 * once its sandbox verified the DID, "Made on this device" for did:key apps
 * whose key is here (or came from `appos push` here), else "Unverified
 * publisher".
 */
export function publisherLabel(app: PublisherOf, mintHost: string = globalThis.location?.host ?? ""): PublisherInfo {
  if (app.remote) return { text: hostedBy(app.bundleId), verified: false };
  const did = parseDid(app.bundleId);
  if (did && did.method !== "key") {
    // The sandbox's report of the DID it checked, or the trust the boot page confirmed it with.
    const verified = (app.verifiedId ?? app.sandbox?.identity?.id ?? app.trust?.identity?.id) === app.bundleId;
    // A Mint app's DID is on the host that runs Mint, this shell's (workers/cloud/mint-did.ts): its publisher is the
    // store, not that host, which would read as appOS's own. A /mint/ path on any other host is that host's.
    let who = did.id;
    if (did.method === "web") {
      const mint = readMintDid(did.id, mintHost);
      who = mint ? `${mint.store} (a Mint store on ${did.host})` : did.host;
    }
    return { text: `by ${who}${verified ? " ✓" : ""}`, verified, who };
  }
  const provenance =
    app.provenance ??
    // Older installs: a local key on a file or URL means it came in unsigned.
    (app.source?.kind === "push" || app.source?.kind === "dev"
      ? "created"
      : app.signedHere
        ? "imported"
        : undefined);
  if (provenance === "created") return { text: "Made on this device", verified: false };
  if (provenance === "imported") return { text: "Unsigned", verified: false, unsigned: true };
  return { text: "Unverified publisher", verified: false };
}

/**
 * The line under an app's name in appOS's dialogs: "By simonfarshid.com ✓" once appOS checked the publisher's DID,
 * "By simonfarshid.com, not verified" before, "Made on this device", "Unsigned, by an unknown publisher", or "By an
 * unverified publisher".
 */
export function authorLine(app: PublisherOf): string {
  const p = publisherLabel(app);
  if (p.who) return p.verified ? `By ${p.who} ✓` : `By ${p.who}, not verified`;
  if (p.unsigned) return "Unsigned, by an unknown publisher";
  if (p.text === "Unverified publisher") return "By an unverified publisher";
  return p.text;
}
