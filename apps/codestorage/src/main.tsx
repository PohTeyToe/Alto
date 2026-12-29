// Forge on Alto: each file is one git repository. On the server (a
// file in the Alto cloud), the file's LiveWorker holds it and is its git
// server (backend/); this page reads and writes it there (server.ts). A file
// from before, on this device, keeps its repository here (git.ts over
// IndexedDB) until it is opened signed in, when it moves to the server in place.
//
// The pages are a code host's: Code is the repository's home (its files, each
// with the commit that last changed it, the README under them, and About on
// the side), its folders and files; Commits lists history by day and shows a
// commit's diff; Branches makes, switches and deletes branches; Insights
// shows commits over time, the people and the languages; Clone gives the git
// address and tokens; Repositories lists your repositories and the ones you opened lately (alto.files.list(),
// recent()).
// Edits, new files, uploads and deletes collect as changes until Commit
// writes them as one commit.
// Drawn with alto-ui, as nomOS and the Board are. A page is made from what it
// reads, then shown whole (render()); its slower parts (the last commit on each
// file, counts) fill in as they come.
import "../shared/buffer";
import "./styles.css";
import { alto } from "@alto-os/sdk";
import { Button, cn, ConfirmButton, Input, Popover, PopoverContent, PopoverTrigger } from "alto-ui";
import { ChevronDown, Code, Copy, Download, KeyRound, LoaderCircle, RotateCcw, Terminal } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { type GitToken } from "./server";
import { channel, deleteRepo, getMeta, loadFiles } from "./store";
import { ago } from "alto-ui/ago";
import { Boundary } from "alto-ui/boundary";
import { movedUnder, named, saveStaged, slot, togetherSoon } from "./changes";
import { CommitBar } from "./commit-bar";
import { head, moveTo } from "./committed";
import { Header, Notice, Someones } from "./header";
import { downloadBundle, UploadAsk } from "./import-export";
import { openView, setScroller } from "./navigation";
import { Broken, render } from "./render";
import { nameFile } from "./repo-name";
import { id, local, openRepository, otherHost, repo, server, worker } from "./repository";
import { copy, fail, say } from "./say";
import { branch, meta, setMeta, shown, started, subscribe, view } from "./state";
import { Box, BOX, BOX_BODY, IconButton, ITEM, LIST, META, NARROW, NOTE, PAGE_TITLE, POP_ITEM, POP_LABEL, POP_RULE } from "./ui";

/** Open to git from the web (alto.requestOpenWeb()), and its address once it has one. */
export let openWeb: { url?: string; since: number } | null = null;
/** A token just made: shown once. */
let freshToken: string | undefined;

/** The clone address again: renaming or moving the file changes it. */
export async function readOpenWeb() {
  const info = worker && !otherHost ? await worker.info().catch(() => null) : null;
  if (info) openWeb = info.openWeb ?? null;
  if (openWeb && !openWeb.url) {
    // Open but no address yet (no handle until Home claims one): asking again claims the caller's, with no prompt.
    const again = await alto.requestOpenWeb().catch(() => null);
    if (again?.url) openWeb = { ...openWeb, url: again.url };
  }
}

export const slugOf = (name: string) => name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "repository";
/** The file's address plus .git (the platform's; its name and folders percent-encoded). */
export const cloneUrl = () => openWeb?.url;

/** `git clone <url>`, naming the folder when git would keep a name's %20s in it. */
function cloneCommand(url: string) {
  const last = url.slice(url.lastIndexOf("/") + 1).replace(/\.git$/, "");
  if (!last.includes("%")) return `git clone ${url}`;
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    /* as it is */
  }
  return `git clone ${url} ${slugOf(name)}`;
}

/** Why there is no clone URL, when the repository is on the server. */
function noCloneUrl(): string {
  if (otherHost) return "Git reaches repositories in the Alto cloud by their address. This one is on another host, which has no addresses yet.";
  if (openWeb) return "It gets its address when its owner next opens Alto Home.";
  return "Not open to git from the web yet.";
}

export function CloneMenu() {
  const url = cloneUrl();
  const [open, setOpen] = useState(false);
  const run = (fn: () => void) => () => (setOpen(false), fn());
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" aria-label="Clone">
          <Code />
          <span className="max-sm:hidden">Clone</span>
          <ChevronDown className="opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Clone with git" className="w-80">
        <p className={cn(POP_LABEL, "flex items-center gap-1.5")}>
          <Terminal className="size-4" />
          Clone with git
        </p>
        <div className="grid gap-1.5 px-1.5 pb-1.5">
          {url ? (
            <>
              <div className="flex gap-1">
                <Input readOnly value={url} aria-label="Clone address" spellCheck={false} className="h-control font-mono text-meta" onFocus={(e) => e.target.select()} />
                <IconButton icon={Copy} label="Copy the clone address" onClick={() => void copy(url, "clone address")} />
              </div>
              <p className={NOTE}>Git asks for a password: use a git access token.</p>
            </>
          ) : (
            <p className={NOTE}>{server ? noCloneUrl() : "This repository is only on this device."}</p>
          )}
        </div>
        {!otherHost && (
          <button type="button" className={POP_ITEM} onClick={run(() => openView("clone"))}>
            {server ? "Clone settings and tokens" : "Move it to the server to clone it"}
          </button>
        )}
        <div className={POP_RULE} />
        <button type="button" className={POP_ITEM} title="Every branch as a git bundle: git clone it anywhere" onClick={run(() => void downloadBundle())}>
          <Download />
          Download bundle
        </button>
      </PopoverContent>
    </Popover>
  );
}

// --- Clone

async function makeClonable() {
  try {
    const answer = await alto.requestOpenWeb();
    if (!answer.open) return say("It stays closed to git from the web.");
    openWeb = { ...(answer.url ? { url: answer.url } : {}), since: Date.now() };
    await render();
  } catch (e) {
    fail(e);
  }
}

const Code_ = ({ children, label }: { children: ReactNode; label?: string }) => (
  <code aria-label={label} className="inline-code break-all">
    {children}
  </code>
);

export async function cloneView(): Promise<ReactNode> {
  const title = <h2 className={PAGE_TITLE}>Clone with git</h2>;
  const bundleHint = (
    <p className={NOTE}>
      Download it as a git bundle (Code → Clone → Download bundle) and <Code_>git clone</Code_> the file.
    </p>
  );
  if (otherHost)
    return (
      <section aria-label="Clone" className={NARROW}>
        {title}
        <Box className={cn(BOX_BODY, "grid gap-3")}>
          <p>{noCloneUrl()}</p>
          {bundleHint}
        </Box>
      </section>
    );
  if (!server)
    return (
      <section aria-label="Clone" className={NARROW}>
        {title}
        <Box className={cn(BOX_BODY, "grid gap-3")}>
          <p>This repository is only on this device. Open it signed in to Alto and it moves to the server, where you can make it clonable with git.</p>
          <p className={NOTE}>
            Or download it as a git bundle (Code → Clone → Download bundle) and <Code_>git clone</Code_> the file.
          </p>
        </Box>
      </section>
    );
  const [refs, tokens] = await Promise.all([server.refs(), server.tokens().catch(() => [] as GitToken[]), readOpenWeb()]);
  // The owner also sees everyone else's tokens, by name, to revoke a person's all at once.
  const isOwner = refs.role === "owner";
  const [people, profiles] = await Promise.all([isOwner ? server.peoplesTokens().catch(() => []) : [], isOwner && worker ? worker.profiles().catch(() => []) : []]);
  const nameOf = (user: string) => profiles.find((p) => p.id === user)?.name ?? "Someone";
  const url = cloneUrl();
  return (
    <section aria-label="Clone" className={NARROW}>
      {title}
      <Box className={cn(BOX_BODY, "grid gap-3")}>
        {url ? (
          <div className="flex items-center gap-2 rounded-control bg-muted px-3 py-2">
            <code aria-label="Clone URL" className="min-w-0 flex-1 font-mono text-meta break-all">
              {url}
            </code>
            <Button variant="outline" size="sm" onClick={() => void copy(url, "clone URL")}>
              <Copy />
              Copy
            </Button>
          </div>
        ) : openWeb ? (
          <p>{noCloneUrl()}</p>
        ) : (
          <p>Only you and the people you share it with in Alto reach this repository. To clone and push it with git from any computer, open it to the web.</p>
        )}
        {url && (
          <p className={NOTE}>
            <Code_>{cloneCommand(url)}</Code_> asks for a password: give it a token from below. Any user name works.
          </p>
        )}
        {url && (
          <p className={NOTE}>
            It is the file's address. Rename or move the file and it changes: then run <Code_>{"git remote set-url origin <new URL>"}</Code_> in your clones.
          </p>
        )}
        {!url &&
          !openWeb &&
          (refs.role === "owner" ? (
            <div>
              <Button onClick={() => void makeClonable()}>Make clonable</Button>
            </div>
          ) : (
            <p className={NOTE}>Ask its owner to make it clonable.</p>
          ))}
      </Box>
      <h3 className="mt-2 text-title">Git access tokens</h3>
      <p className={NOTE}>{`Yours, for this repository. A token can ${refs.role === "viewer" ? "fetch" : "fetch and push"} until you revoke it or lose access to the file.`}</p>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem("token") as HTMLInputElement;
          try {
            freshToken = (await server!.createToken(input.value.trim() || "git")).token;
            await render();
          } catch (err) {
            fail(err);
          }
        }}
      >
        <Input name="token" placeholder="Name it, like laptop" aria-label="Token name" maxLength={60} className="h-control-lg flex-1" />
        <Button type="submit" variant="outline" size="lg">
          <KeyRound />
          Create token
        </Button>
      </form>
      {freshToken && (
        <div className="grid gap-2 rounded-xl bg-emerald-500/10 p-3">
          <div className="flex items-center gap-2">
            <code aria-label="New token" className="min-w-0 flex-1 font-mono text-meta break-all">
              {freshToken}
            </code>
            <Button variant="outline" size="sm" onClick={() => void copy(freshToken!, "token")}>
              <Copy />
              Copy
            </Button>
          </div>
          <p className={NOTE}>Copy it now: it isn't shown again.</p>
        </div>
      )}
      {tokens.length ? (
        <ul aria-label="Git access tokens" className={cn(BOX, LIST)}>
          {tokens.map((t) => (
            <li key={t.id} className={ITEM}>
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="flex items-center gap-2 font-medium">
                  <KeyRound className="size-4 text-muted-foreground" />
                  {t.name}
                </span>
                <span className={META}>{`Made ${ago(t.created)} · ${t.used ? `used ${ago(t.used)}` : "not used yet"}`}</span>
              </span>
              <ConfirmButton
                ask="Revoke?"
                onConfirm={() =>
                  void (async () => {
                    await server!.revokeToken(t.id);
                    if (freshToken) freshToken = undefined;
                    await render();
                  })().catch(fail)
                }
              >
                Revoke
              </ConfirmButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className={NOTE}>No tokens yet.</p>
      )}
      {people.length > 0 && (
        <>
          <h3 className="mt-2 text-title">Other people's tokens</h3>
          <ul aria-label="Other people's tokens" className={cn(BOX, LIST)}>
            {people.map((p) => (
              <li key={p.user} className={ITEM}>
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="font-medium break-all">{nameOf(p.user)}</span>
                  <span className={META}>{`${p.tokens} ${p.tokens === 1 ? "token" : "tokens"} · ${p.used ? `used ${ago(p.used)}` : "not used yet"}`}</span>
                </span>
                <ConfirmButton
                  ask="Revoke all?"
                  onConfirm={() =>
                    void (async () => {
                      await server!.revokeTokensOf(p.user);
                      await render();
                    })().catch(fail)
                  }
                >
                  Revoke all
                </ConfirmButton>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Forge() {
  const v = useSyncExternalStore(subscribe, () => shown);
  return (
    <div className="flex h-dvh flex-col text-body">
      <Boundary of={v}>
        <Header v={v} />
      </Boundary>
      {v.started && local && !v.moved && <Notice />}
      {v.someones && <Someones said={v.someones} />}
      <main ref={(e) => void setScroller(e)} className="min-h-0 flex-1 overflow-y-auto">
        {/* Each place is a page of its own: nothing typed on one stays on the next. */}
        {v.page.node ? (
          <div key={v.page.place} className="contents">
            <Boundary of={v.page.node} instead={<Broken />}>
              {v.page.node}
            </Boundary>
          </div>
        ) : (
          <Opening failed={v.openFailed} />
        )}
      </main>
      {v.bar && (
        <Boundary key={v.bar.n}>
          <CommitBar items={v.bar.items} />
        </Boundary>
      )}
      {v.asking && <UploadAsk paths={v.asking.paths} answer={v.asking.answer} />}
    </div>
  );
}

// --- Start

/** Before the first page: a line while the repository opens, or why it didn't and Try again. */
function Opening({ failed }: { failed?: string }) {
  if (failed === undefined) {
    return (
      <p className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
        Opening the repository…
      </p>
    );
  }
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-gutter py-10 text-center">
      <p>The repository didn't open.</p>
      <p className={cn(NOTE, "break-words")}>{failed}</p>
      <Button className="mt-1" variant="outline" size="sm" onClick={openRepository}>
        <RotateCcw />
        Try again
      </Button>
    </div>
  );
}

alto.onLiveFileRemoved(async (ids) => {
  for (const gone of ids) await deleteRepo(gone).catch(() => {});
});

// Another tab of this origin saved: this repository (reload it), or named one (the list).
channel.addEventListener("message", async (e: MessageEvent<{ type: string; id: string; at?: string }>) => {
  if (!repo) return;
  if (e.data?.id === id && e.data.type === "saved" && local) {
    local.fs.load(await loadFiles(id));
    local.reset();
    moveTo(await local.head(branch));
    await render();
  } else if (e.data?.type === "draft" && started && e.data.at === slot()) {
    // Another window kept or committed this person's changes: they come here, beside what this one hasn't kept yet.
    if (await saveStaged()) await render();
  } else if (e.data?.id === id && e.data.type === "meta") {
    setMeta((await getMeta(id)) ?? meta);
    void nameFile();
    if (meta.movedTo) await render();
  } else if (view === "repos" && e.data?.type === "meta") await render();
});

// Back to a repository on the server: git pushes and other people may have moved it.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && view === "repos") return void render();
  if (document.visibilityState !== "visible" || !server) return;
  server.reset();
  togetherSoon();
  void (async () => {
    moveTo(await server!.head(branch));
    const moved = await movedUnder(head);
    if (moved.size) say(`${named([...moved.keys()])} changed on ${branch} since your edit.`, 0);
    await render();
  })().catch(() => {});
});

createRoot(document.getElementById("root")!).render(<Forge />);
openRepository();
