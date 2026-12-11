// Who may be an app frame's shell, and on which origin the app runs there. Two kinds of parent:
//
//   shells     appOS itself (ALLOWED_PARENTS in config.ts): the whole protocol,
//              including updates, apps from a URL, erase and takeover.
//   embedders  any other https site, or http on localhost or 127.0.0.1 for
//              dev (@assistant-ui/appos-host), and other apps: open and load a
//              bundle, nothing else.
//
// What keeps an app's data safe is not the parent's identity: a parent can
// only run what the app's keys signed (or, unsigned, what its own URL
// serves), and browsers partition a framed origin's storage by the top-level
// site, so a website only ever sees its own copy of the app. Inside appOS,
// that alone isn't enough: appOS → app A → app B would run B on the
// person's real copy of B (appOS's storage) with A as its shell. So an app
// runs on its own origin (labelForId) only right under appOS, or in a site
// that is itself the top. Anywhere deeper (appOS → A → B, a site in a site,
// appOS → A → a site → B, any depth) it runs on an origin of its own for
// that exact chain of pages (labelIn in src/lib/swbn/identity.ts, of the
// app's id and `nested`): its own storage, which starts empty, like a
// website's embed. The boot page and the service worker check that this
// origin's label is the one for the app's id and these ancestors; the
// threat model is in frame-policy.md.
//
// An embed must show its whole ancestor chain (location.ancestorOrigins).
// Browsers without it only get apps from shells.
//
// Self-contained (no imports, no outer names): the injected agent
// (inject.ts) runs a stringified copy inside every app document.

export type FrameParent =
  /** `nested`: the app runs on the origin of this chain, nearest first (labelIn), not its own. */
  | { origin: string; trusted: boolean; nested?: string[] }
  /** `appAncestor`: an app or appOS is around the frame; the app's page stops (inject.ts). */
  | { refused: string; origin?: string; appAncestor?: boolean };

export function frameParent(
  chain: string[] | undefined,
  referrer: string | undefined,
  shells: string[],
  appSuffixes: string[],
): FrameParent {
  const host = (origin: string) => {
    try {
      return new URL(origin).hostname.toLowerCase();
    } catch {
      return "";
    }
  };
  const isApp = (origin: string) => appSuffixes.some((s) => host(origin).endsWith(`.${s}`));
  const isEmbedder = (origin: string) => {
    if (isApp(origin) || shells.includes(origin)) return false;
    try {
      const u = new URL(origin);
      if (u.origin !== origin) return false;
      if (u.protocol === "https:") return true;
      return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
    } catch {
      return false;
    }
  };
  /** An app's origin as the browser writes it: scheme, host and port, nothing else. */
  const isAppOrigin = (origin: string) => {
    try {
      return isApp(origin) && new URL(origin).origin === origin;
    } catch {
      return false;
    }
  };
  let refOrigin: string | undefined;
  try {
    refOrigin = referrer ? new URL(referrer).origin : undefined;
  } catch {
    refOrigin = undefined;
  }
  const origin = chain && chain.length ? chain[0] : refOrigin;
  if (!origin) return { refused: "This frame's parent is unknown." };
  const seen = chain && chain.length ? chain : [origin];
  const appAncestor = seen.some(isApp);
  if (shells.includes(origin)) {
    // appOS inside an app would hand the app appOS's powers over the person's real copies.
    if (appAncestor) return { refused: "appOS can't run apps inside another app's page.", origin, appAncestor };
    return { origin, trusted: true };
  }
  if (!chain || !chain.length) {
    return { refused: "This browser doesn't show a frame's ancestors (location.ancestorOrigins), so it can't run embedded appOS apps yet.", origin, appAncestor };
  }
  if (!chain.every((o) => isEmbedder(o) || isAppOrigin(o) || shells.includes(o))) {
    return {
      refused: `${origin} can't embed appOS apps here: every page around the app must be appOS, an appOS app, or an https site (or http on localhost or 127.0.0.1).`,
      origin,
      appAncestor: appAncestor || chain.some((o) => shells.includes(o)),
    };
  }
  // A site that is the top page: the app's own origin, as any website embed has it. (An app's page is never the top.)
  if (chain.length === 1) return isEmbedder(origin) ? { origin, trusted: false } : { refused: "An app's page can't embed apps as the top page.", origin, appAncestor: true };
  // Anything deeper: an origin of its own for this chain.
  return { origin, trusted: false, nested: [...chain] };
}
