// The store's apps and the repository's, as Library's Applications shows them among the person's own: read for whoever
// the server lets read each list (catalog.ts), kept while the shell runs, and added or opened from there.
import { copyOf } from "../../app-moves";
import type { AppSummary, InstalledApp } from "./apps";
import { loadCatalog, loadUnpublished, newestBuild, openStoreApp, storeApp, type CatalogApp } from "./catalog";
import { accountNow, CloudError } from "./cloud";
import { addedByPerson } from "./first-open";
import { hostedListing, readBuild } from "./hosted";
import { publisherLabel } from "./publisher";
import { parseDid } from "./swbn/identity";

/** The store's categories, in Explore's words (workers/dashboard/explore/strings.ts). */
const CATEGORIES: Readonly<Record<string, string>> = { start: "Start", create: "Create", voice: "Voice", accounts: "Personal", agents: "Agents", developer: "Developer", system: "System" };
const categoryOf = ({ category }: CatalogApp) => (category && Object.hasOwn(CATEGORIES, category) && CATEGORIES[category]) || "Other";

/** Which list an app is in: the store's, else the repository's of what the store doesn't list yet. */
type From = "catalog" | "repo";
interface Listed {
  app: CatalogApp;
  from: From;
  /** With the image in the address: an app can't read Alto's own files. */
  icon?: string;
}
/** An app that isn't here, as alto.files.all() lists it (`otherApps`). Read by Library alone, in no SDK type yet. */
export interface OtherApp {
  /** What alto.files.openInApp() opens it by, which adds it. */
  key: string;
  did: string;
  name: string;
  icon?: string;
  by: string;
  description?: string;
  version?: string;
  category: string | null;
  from: From;
  /** It has no build yet, so there is nothing to open or add. */
  soon?: true;
}
/** What the key of one begins with, before its DID, and what adds some without opening them, before their keys as JSON. */
export const OTHER = "other:";
export const ADD = "add:";

/** How long a listing waits for the lists, how long the next ones are told they are still coming, and how old they get. */
const WAIT_MS = 400;
const COMING_MS = 8000;
const FRESH_MS = 10 * 60_000;

let lists: { who: string; asked: number; read?: Listed[]; reading: Promise<unknown> } | undefined;

async function iconOf(url: string | undefined): Promise<string | undefined> {
  const image = url && (await fetch(url).then((r) => (r.ok ? r.blob() : undefined)).catch(() => undefined));
  if (!image || !image.type.startsWith("image/")) return undefined;
  return new Promise((done) => {
    const read = new FileReader();
    read.onload = () => done(read.result as string);
    read.onerror = () => done(undefined);
    read.readAsDataURL(image);
  });
}
async function readLists(): Promise<Listed[] | undefined> {
  const [catalog, repo] = await Promise.all([loadCatalog().catch(() => undefined), loadUnpublished().catch(() => [])]);
  if (!catalog) return undefined;
  const all = [...catalog.map((app) => ({ app, from: "catalog" as const })), ...repo.map((app) => ({ app, from: "repo" as const }))];
  return Promise.all(all.map(async (one) => ({ ...one, icon: await iconOf(one.app.icon) })));
}

/** Both lists, for who is signed in now. `coming`: they are still being read. Neither for a person who may not read the store's. */
export async function otherLists(): Promise<{ read?: Listed[]; coming?: true }> {
  const account = accountNow();
  if (account.status === "loading") return { coming: true };
  const who = account.status === "signed-in" ? account.user.id : undefined;
  if (who === undefined) return ((lists = undefined), {});
  if (lists?.who !== who || Date.now() - lists.asked > FRESH_MS) {
    const now: NonNullable<typeof lists> = { who, asked: Date.now(), read: lists?.who === who ? lists.read : undefined, reading: Promise.resolve() };
    // Unread, they are asked for again the next time; what was read before stays.
    now.reading = readLists().then((read) => (read ? (now.read = read) : lists === now && !now.read && (lists = undefined)), () => lists === now && (lists = undefined));
    lists = now;
  }
  const { asked, reading } = lists;
  const now = lists;
  if (!now.read) await Promise.race([reading, new Promise((done) => setTimeout(done, WAIT_MS))]);
  return now.read ? { read: now.read } : lists === now && Date.now() - asked < COMING_MS ? { coming: true } : {};
}

/** Where an app here is from, and its category: null where the store doesn't list it. Undefined while the lists can't be read. */
export function listedAs(read: Listed[] | undefined, app: Pick<AppSummary, "bundleId">): { from?: From; category: string | null } | undefined {
  if (!read) return undefined;
  const one = read.find(({ app: c }) => copyOf([app], c.id));
  return { ...(one ? { from: one.from } : {}), category: one?.from === "catalog" ? categoryOf(one.app) : null };
}

/** The ones that aren't among the person's `apps`. */
export const othersOf = (read: Listed[], apps: readonly AppSummary[]): OtherApp[] =>
  read
    .filter(({ app }) => !copyOf(apps, app.id))
    .map(({ app, from, icon }) => ({
      key: OTHER + app.id,
      did: app.id,
      name: app.name,
      // As it is named once it is added. Its ✓ takes a read of its build (checkOther).
      by: publisherLabel({ bundleId: app.id }).text,
      ...(icon ? { icon } : {}),
      ...(app.description ? { description: app.description } : {}),
      ...(app.latest ? { version: app.latest.entry.version } : {}),
      category: from === "catalog" ? categoryOf(app) : null,
      from,
      ...(from === "repo" && !app.latest ? { soon: true as const } : {}),
    }));

async function otherApp(key: string): Promise<CatalogApp> {
  const { read } = await otherLists();
  const one = parseDid(key.slice(OTHER.length)) && read?.find(({ app }) => OTHER + app.id === key);
  if (!one) throw new CloudError("no-app", "That app isn't listed any more.");
  if (one.from === "repo" && !one.app.latest) throw new CloudError("no-app", `${one.app.name} has no build yet.`);
  return one.app;
}
/** Opens one as the store does, which adds it. Answers the tab to go to. */
export async function openOther(key: string): Promise<string> {
  const id = await openStoreApp(await otherApp(key));
  if (!id) throw new CloudError("cancelled", "Nothing was opened.");
  return id;
}
/** Adds them, and opens nothing. Says which couldn't be: the others are added. */
export async function addOthers(list: string): Promise<void> {
  const keys: unknown = JSON.parse(list);
  if (!Array.isArray(keys) || !keys.length || !keys.every((k) => typeof k === "string")) throw new CloudError("bad-request", "Name what to add.");
  const apps = await Promise.all(keys.map(otherApp));
  const failed: string[] = [];
  for (const app of apps) await storeApp(app).then(({ id }) => addedByPerson(id)).catch(() => failed.push(app.name));
  if (failed.length) throw new CloudError("failed", `Not added: ${failed.join(", ")}.`);
}
/** Its newest build, to read from where it is served. */
export async function otherBuild(key: string): Promise<Pick<InstalledApp, "bundleId" | "bundle" | "bundleUrl" | "bundleHash">> {
  const app = await otherApp(key);
  const build = app.latest ?? (await newestBuild(app));
  return { bundleId: app.id, bundle: new ArrayBuffer(0), bundleUrl: build?.entry.src ?? app.bundle, bundleHash: build?.entry.hash };
}

/** What Library opens to have the publisher of one checked, before its key. `publisher` in alto.files.all() says this shell has it. */
export const PUBLISHER = "publisher:";
const checks = new Map<string, { at: number; checked: Promise<{ verified?: true }> }>();
/**
 * Whether its newest build is signed by its publisher, checked as it would be to add it (readBuild): every signature, a
 * signer among the keys its DID lists now, and the build its feed names. Throws when it isn't, or can't be read. Nothing is added.
 */
export async function checkOther(key: string): Promise<{ verified?: true }> {
  const { bundleId, bundleUrl, bundleHash } = await otherBuild(key);
  const of = `${bundleId} ${bundleHash ?? bundleUrl}`;
  const had = checks.get(of);
  if (had && Date.now() - had.at < FRESH_MS) return had.checked;
  const checked = readBuild({ src: bundleUrl!, hash: bundleHash }, bundleId).then((read) =>
    read && publisherLabel({ bundleId, verifiedId: read.did }).check ? { verified: true as const } : {},
  );
  checks.set(of, { at: Date.now(), checked });
  checked.catch(() => checks.delete(of));
  return checked;
}

const readings = new Map<string, ReturnType<typeof hostedListing>>();
/** What its newest build says of it: its manifest, and its tools. Read once a build, as several of Library's columns ask. */
export async function otherSays(key: string): ReturnType<typeof hostedListing> {
  const build = await otherBuild(key);
  const at = build.bundleHash ?? build.bundleUrl!;
  const reading = readings.get(at) ?? hostedListing(build);
  readings.set(at, reading);
  reading.catch(() => readings.delete(at));
  return reading;
}
