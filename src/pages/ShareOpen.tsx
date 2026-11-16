import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { getApp, installBundle, listApps, publisherLabel, type AppSummary } from "../lib/apps";
import { readBundleMeta } from "../lib/bundle-meta";
import { bundleHash, cloudBundleInfo, fetchCloudBundle, restoreReturnHash, roomStartPath } from "../lib/cloud";
import { launchLinks, sandboxOrigin } from "../lib/sandbox";
import { checkIdentity, labelForId, parseDid, updateFeedsFromDidDocument } from "../lib/swbn/identity";
import { parseSignedBundle, verifySignatures } from "../lib/swbn/integrity";
import { readManifest, type ManifestInfo } from "../lib/swbn/manifest";
import { compareReleases } from "../lib/swbn/release";
import { parseUpdateManifest, pickUpdate } from "../lib/swbn/updates";
import { closeTab, getTabs, setStartPath } from "../lib/tabs";
import { installVerifiedUpdate } from "../lib/updates";

// A share link: /a/<app DID>/<room>?h=<bundle hash>#k=<room key>
//
// Opens the app without installing it (a temporary tab), or the installed
// copy. `h` names the build to fetch when this device has no copy; it is a
// hint, never a requirement. Whatever the bundle's source, it is verified
// like any install (signature, the DID's keys, label, appos.did), and the
// sandbox never runs a version older than one its origin ran.

const CONFIRMED_KEY = "appos:link-confirmed";

function confirmedBefore(did: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(CONFIRMED_KEY) ?? "[]") as string[]).includes(did);
  } catch {
    return false;
  }
}
function rememberConfirmed(did: string) {
  try {
    const list = JSON.parse(localStorage.getItem(CONFIRMED_KEY) ?? "[]") as string[];
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify([...new Set([did, ...list])].slice(0, 200)));
  } catch {
    /* not remembered: the sheet shows again next time */
  }
}

interface Candidate {
  bytes: ArrayBuffer;
  name: string;
  icon?: string;
  manifest: ManifestInfo;
  publisher: { text: string; verified: boolean };
}

/** The DID document's AppOSUpdates feeds, and the highest build they list. */
async function fromFeed(did: string, origin: string): Promise<ArrayBuffer | undefined> {
  const res = await fetch(`${origin}/__appos/did?id=${encodeURIComponent(did)}`).catch(() => undefined);
  if (!res?.ok) return undefined;
  for (const feed of updateFeedsFromDidDocument(await res.json(), did)) {
    const m = await fetch(`${origin}/__appos/fetch-update?type=manifest&url=${encodeURIComponent(feed)}`).catch(() => undefined);
    if (!m?.ok) continue;
    const best = pickUpdate(parseUpdateManifest(await m.json(), feed), undefined);
    if (!best) continue;
    const b = await fetch(`${origin}/__appos/fetch-update?type=bundle&url=${encodeURIComponent(best.src)}`).catch(() => undefined);
    if (b?.ok) return b.arrayBuffer();
  }
  return undefined;
}

/** Checks a fetched bundle is this app, signed, and who published it. */
async function inspect(did: string, bytes: ArrayBuffer, origin: string): Promise<Candidate> {
  const signed = parseSignedBundle(new Uint8Array(bytes));
  if (signed.webBundleId !== did) throw new Error(`The link names ${did}, but the bundle is ${signed.webBundleId}.`);
  const signers = await verifySignatures(signed);
  const manifest = readManifest(signed.bundle);
  if (manifest.did !== undefined && manifest.did !== did) throw new Error("The bundle's manifest names another app.");
  const meta = readBundleMeta(signed.bundle);
  let verified = false;
  try {
    await checkIdentity(did, signers, await labelForId(did), { fetcher: (u) => fetch(`${origin}${u}`) });
    verified = true;
  } catch (e) {
    // Shown as "Unverified publisher"; the sandbox checks again before it runs anything.
    console.warn("[appos] publisher check:", e instanceof Error ? e.message : e);
    verified = false;
  }
  const label = publisherLabel({ bundleId: did, sandbox: undefined, verifiedId: verified ? did : undefined });
  return {
    bytes,
    name: meta.name ?? "App",
    icon: meta.icon,
    manifest,
    publisher: parseDid(did)?.method === "key" ? { text: "Unverified publisher", verified: false } : label,
  };
}

export function ShareOpen() {
  const { did: rawDid = "", room = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState(false);

  // The router has decoded the segment already; decode only if it hasn't.
  const did = rawDid.startsWith("did:") ? rawDid : decodeURIComponent(rawDid);
  const hint = new URLSearchParams(location.search).get("h") ?? undefined;
  // Back from sign-in, the #k the redirect dropped comes back first.
  const [{ key, link }] = useState(() => {
    restoreReturnHash();
    return {
      key: /^#k=([A-Za-z0-9_-]{16,64})$/.exec(window.location.hash)?.[1],
      link: window.location.href,
    };
  });

  const go = (app: Pick<AppSummary, "id">) => {
    if (key && /^[A-Za-z0-9_-]{1,64}$/.test(room)) setStartPath(app.id, roomStartPath(room, key));
    launchLinks.set(app.id, link);
    // An open tab relaunches, so it lands in the room.
    if (getTabs().includes(app.id)) closeTab(app.id);
    navigate(`/apps/${app.id}`, { replace: true });
  };

  useEffect(() => {
    let dead = false;
    (async () => {
      if (!parseDid(did)) throw new Error("This link does not name an app.");
      if (hint !== undefined && !/^[0-9a-f]{128}$/.test(hint)) throw new Error("This link's build hash is malformed.");
      const origin = sandboxOrigin(await labelForId(did));
      const installed = (await listApps()).find((a) => a.bundleId === did);
      if (installed) {
        // One origin, one active version: the link's build only if it is newer.
        if (hint && hint !== (await installedHash(installed.id))) {
          const info = await cloudBundleInfo(did, hint);
          if (info && compareReleases(info, { version: installed.version ?? "0", build: installed.build }) > 0) {
            await installVerifiedUpdate(installed.id, await fetchCloudBundle(did, hint));
          }
        }
        if (!dead) go(installed);
        return;
      }
      let bytes: ArrayBuffer | undefined;
      let hintError: Error | undefined;
      if (hint) bytes = await fetchCloudBundle(did, hint).catch((e: Error) => ((hintError = e), undefined));
      if (hintError?.message.includes("does not match")) throw hintError;
      bytes ??= await fromFeed(did, origin);
      if (!bytes) throw new Error("This app could not be found: the link's build is not in the appOS cloud and its publisher lists none.");
      const c = await inspect(did, bytes, origin);
      if (dead) return;
      if (confirmedBefore(did)) {
        const app = await installBundle(c.bytes, { kind: "url", value: link }, { temporary: true });
        if (!dead) go(app);
      } else setCandidate(c);
    })().catch((e: unknown) => !dead && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      dead = true;
    };
    // The link is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [did, hint]);

  const open = async () => {
    if (!candidate) return;
    setBusy(true);
    try {
      rememberConfirmed(did);
      go(await installBundle(candidate.bytes, { kind: "url", value: link }, { temporary: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="share-open" role="alert">
        <h2>Can't open this link</h2>
        <p>{error}</p>
      </div>
    );
  }
  if (!candidate) {
    return (
      <div className="share-open" role="status">
        <p>Opening…</p>
      </div>
    );
  }
  const { manifest, publisher } = candidate;
  const hosts = manifest.network && manifest.network !== "none" ? manifest.network : [];
  return (
    <div className="share-open">
      <div className="share-sheet" role="dialog" aria-label={`Open ${candidate.name}`}>
        <div className="share-head">
          {candidate.icon ? <img src={candidate.icon} alt="" width={44} height={44} /> : <span className="share-mono">{candidate.name[0]}</span>}
          <div>
            <h2>{candidate.name}</h2>
            <p className={publisher.verified ? "share-verified" : "share-unverified"} data-testid="share-publisher">
              {publisher.text}
            </p>
          </div>
        </div>
        <ul className="share-requests">
          {manifest.backend && <li>Uses the appOS cloud: your data for this app is stored there, under your account.</li>}
          {hosts.length > 0 ? <li>Its backend may reach: {hosts.join(", ")}</li> : manifest.backend && <li>Its backend reaches no other sites.</li>}
          <li>Opens in a tab, not on your home screen. Install keeps it and its data.</li>
        </ul>
        <div className="share-actions">
          <button className="ghost" onClick={() => navigate("/", { replace: true })}>
            Cancel
          </button>
          <button className="primary" disabled={busy} onClick={() => void open()}>
            Open
          </button>
        </div>
      </div>
    </div>
  );
}

async function installedHash(id: string): Promise<string | undefined> {
  const app = await getApp(id);
  return app ? bundleHash(app.bundle) : undefined;
}
