// An app's info: all there is to say of an app, and what can be done with it, in a panel. Library's (apps/browse), and the
// one Explore opens beside its page in Alto itself (workers/dashboard/src/apps/catalog/explore-info.tsx), so they are one.
// What is said comes from Alto (says.ts); what is done is the page's own to do (AppInfoProps). Drawn with app-info.css,
// after kit.css. An entry of its own, so an app without it doesn't load the logos and the code's colors.
import { Add01Icon, ArrowUpRight01Icon, Delete02Icon, GitForkIcon, PinIcon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { Icon, IconButton, LikeButton, ScrollFade, Skeleton, Switch, Tip } from "../kit";
import { Connections, Dependencies, Tools } from "./connections";
import { AppPicture, Fact, Facts, Long, Part, PartSkeleton, sentence, Source, ThingsSkeleton, Verified, When, Words } from "./parts";
import { Permissions } from "./permissions";
import { Sandbox } from "./sandbox";
import { canSay, didDocument, isVerified, startsOn, type ListedApp, type Told } from "./says";
import { Updates } from "./updates";

export * from "./parts";
export { Tools } from "./connections";

/** A thing in a list of them, a press away from open: its picture, its name (`ext`: its app's extension, for show), and what is said at its end. */
export interface Thing {
  id: string;
  name: string;
  ext?: string;
  picture: ReactNode;
  end: string;
  onPress: () => void;
}

export interface AppInfoProps {
  app: ListedApp;
  /** Whether Alto says it here: an older one, or one nobody is signed in to, says less. */
  says: (what: Told | "tools") => boolean;
  /** Its files. `coming`: some are still being read. `unread`: why they aren't all here. */
  files: { things: Thing[]; coming?: boolean; unread?: string };
  /** A copy of it, running, to use. `away`: its code is over it. */
  live: (away: boolean) => ReactNode;
  /** What is there in place of its sandbox, where it has none. */
  cover?: ReactNode;
  /** More rows for Meta. */
  meta?: ReactNode;
  /** What the person can do with it here: what is left out has no button. */
  open?: () => void;
  pin?: { on: boolean; set: (on: boolean) => void };
  /** Whether it is on Home, with no `set` where that can't be changed from here. */
  home?: { on: boolean; set?: (on: boolean) => void };
  add?: () => void;
  /** It is being added now. */
  adding?: boolean;
  fork?: () => void;
  remove?: () => void;
  /** To another app it uses, by its key. */
  onApp: (key: string) => void;
  /** Asks for the dollars a day it may spend on AI, and for a feed of the person's own for its updates. `done` throws why it can't be. */
  askLimit: (value: string, done: (dollars: number) => Promise<void>) => void;
  askFeed: (value: string, done: (url: string) => Promise<void>) => void;
  /** An update was installed: its version is another. */
  onInstalled: () => void;
}

/** Its picture, its name and who it is by, with Open and its pin, staying at the top, then its sandbox and all there is to say of it, scrolling under them, and at the foot what adds it, forks it and takes it away. */
export function AppInfo(props: AppInfoProps) {
  const { app, live, cover, open, pin, add, adding, fork, remove } = props;
  return (
    <div className="info">
      <header className="info-head">
        <AppPicture app={app} size={56} />
        <div>
          <h3>{app.name}</h3>
          {app.by && isVerified(app) ? <Verified by={sentence(app.by.replace(/ ✓$/, ""))} /> : <p>{app.by ? sentence(app.by) : "Application"}</p>}
        </div>
        {open && !app.soon && <IconButton icon={ArrowUpRight01Icon} label="Open" side="top" aria-label={`Open ${app.name}`} onClick={open} />}
        {pin && (
          <Tip key={app.key} label={pin.on ? "Unpin" : "Pin"} side="top">
            <LikeButton icon={PinIcon} liked={pin.on} label={`${pin.on ? "Unpin" : "Pin"} ${app.name}`} onChange={pin.set} />
          </Tip>
        )}
      </header>
      <ScrollFade className="info-about">
        {app.sandbox ? <Sandbox key={app.key} app={app} live={live} /> : cover}
        {app.description && <p className="info-words">{app.description}</p>}
        <div className="about">
          <About {...props} />
        </div>
      </ScrollFade>
      {(add || fork || remove) && (
        <footer className="info-foot">
          {add && (
            <button type="button" className="solid-btn" disabled={adding} onClick={add}>
              <Icon name={Add01Icon} />
              Add to your apps
            </button>
          )}
          {fork && (
            <button type="button" className="muted-btn" onClick={fork}>
              <Icon name={GitForkIcon} />
              Fork
            </button>
          )}
          {remove && (
            <button type="button" className="solid-btn is-danger" onClick={remove}>
              <Icon name={Delete02Icon} />
              Remove
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

/** Laid out as settings are, with what can be changed changed right there. What isn't known of it is left out. */
function About({ app, says, files, meta, home, onApp, askLimit, askFeed, onInstalled }: AppInfoProps) {
  const { did, category, version, servedBy, source, from, added, soon } = app;
  const startPage = startsOn(app);
  const can = (what: Told) => canSay(what, app) && says(what);
  // Where its build can't be read, what only the build says is left out.
  const read = says("tools");
  return (
    <>
      <Facts label="Actions">
        {home && <Fact name="On Home">{home.set ? <Switch label="On Home" on={home.on} onChange={home.set} /> : home.on ? "Yes" : "No"}</Fact>}
        <DidDocument did={did} />
      </Facts>
      <Facts label="Details">
        {(version || soon || read) && <Fact name="Version">{version ?? (soon ? "No build yet" : "Not known")}</Fact>}
        {added === undefined ? <Fact name="Added">No</Fact> : <When name="Added" at={added} />}
        {from && <Fact name="Source"><Source from={from} /></Fact>}
        {/* An older shell says neither. */}
        {source !== undefined && <Fact name="Served by">{servedBy ? <Long>{servedBy}</Long> : "This device"}</Fact>}
        {source !== undefined && <Fact name={source.startsWith("did:") ? "Source DID" : "Got from"}><Long>{source}</Long></Fact>}
        <Fact name="App ID"><Long>{did}</Long></Fact>
      </Facts>
      <Facts label="Meta">
        {category !== undefined && <Fact name="Category">{category ?? "None"}</Fact>}
        {(startPage !== undefined || read) && <Fact name="Start page">{startPage === undefined ? "Not known" : startPage ? "Yes" : "No"}</Fact>}
        {meta}
      </Facts>
      <Part key={`files:${app.key}`} label="Files" count={files.coming ? null : files.unread ? undefined : files.things.length}>
        {files.things.length ? <Things things={files.things} /> : files.coming ? <ThingsSkeleton /> : <p>{files.unread ?? "No files yet"}</p>}
      </Part>
      {can("permissions") && <Permissions key={`permissions:${app.key}`} app={app} askLimit={askLimit} />}
      {can("connections") && <Connections key={`connections:${app.key}`} app={app} onApp={onApp} />}
      {can("dependencies") && <Dependencies key={`dependencies:${app.key}`} app={app} />}
      {!soon && (
        <Tools key={app.key} app={app} can={read}>
          {can("updates") && <Updates key={`updates:${app.key}`} app={app} askFeed={askFeed} onInstalled={onInstalled} />}
        </Tools>
      )}
    </>
  );
}

/** Its shape while it is read. `sandbox`: with one. `preview`: and a copy to try, which has a button of its own. */
export function AppInfoSkeleton({ sandbox, preview }: { sandbox?: boolean; preview?: boolean }) {
  return (
    <div className="info">
      <div className="info-head">
        <Skeleton width={56} height={56} radius={14} />
        <div>
          <Words width={112} line={22} />
          <Words width={64} />
        </div>
        <Skeleton width={28} height={28} radius={14} />
      </div>
      <div className="info-about">
        <div>
          {sandbox && <SandboxSkeleton preview={preview} />}
          <div className="info-words">
            <Words width="90%" line={18} />
          </div>
          <div className="about">
            <PartSkeleton label="Actions" n={1} />
            <PartSkeleton label="Details" n={5} />
            <PartSkeleton label="Meta" n={2} />
          </div>
        </div>
      </div>
      <div className="info-foot">
        <Skeleton width="100%" height={36} radius={18} />
      </div>
    </div>
  );
}
export const SandboxSkeleton = ({ narrow, preview }: { narrow?: boolean; preview?: boolean }) => (
  <div className="sandbox is-waiting">
    <div className="sandbox-bar">
      <Skeleton width={narrow ? 96 : 128} height={32} radius={16} />
      {preview && <Skeleton width={68} height={32} radius={16} />}
    </div>
    <div className="sandbox-box" />
  </div>
);

export function Things({ things }: { things: Thing[] }) {
  return (
    <ul>
      {things.map(({ id, name, ext, picture, end, onPress }) => (
        <li key={id}>
          <button type="button" className="about-file" onClick={onPress}>
            {picture}
            <span>
              {name}
              {ext && <span className="ext">.{ext}</span>}
            </span>
            <small>{end}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The document an app's publisher keeps at its DID. A plain link. */
function DidDocument({ did }: { did: string }) {
  const url = didDocument(did);
  return (
    url && (
      <Fact name="DID document">
        <a className="outline-btn" href={url} target="_blank" rel="noopener noreferrer">
          {did.startsWith("did:web:") ? "did.json" : "Document"}
          <Icon name={ArrowUpRight01Icon} size={14} />
        </a>
      </Fact>
    )
  );
}
