// Brain Dump's page, kept to one thing: a box that takes what you say or type, a Format button with four shapes to
// pick from, and the result beside it (one at a time: a new one replaces the last). The dump and its formatted versions are the file's Statewire host's (backend/src/host.ts), live for
// everyone on the file. Speech comes as text from Alto (alto.voice), and the formatting from Alto's AI (format.ts).
// Drawn with alto-ui, as the other apps are. A prototype.
import "./styles.css";
import { alto, CloudError, type LiveFile, type LiveWorker } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { AppName } from "alto-ui/app-name";
import { Button, cn, confirm } from "alto-ui";
import { leftOf } from "alto-ui/as-seen";
import { copyText } from "alto-ui/clipboard";
import { errorText, refusedAs } from "alto-ui/error-text";
import { radioKeys } from "alto-ui/keys";
import { Offline, useCanWrite, Waiting } from "alto-ui/live";
import { useMoveIn, useMoveSend } from "alto-ui/move-in";
import { MoveNotes } from "alto-ui/move-notes";
import { useOnce } from "alto-ui/once";
import { Mic, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire } from "statewire";
import type { Commands, Kind, State } from "../backend/src/host";
import { format } from "./format";
import { localKey, MAX_CHARS, MOVE_WORDS, moveOf, type Source, useLocalDump } from "./local";
import { Result } from "./results";
import { useDumpSync } from "./use-dump-sync";
import { useVoice } from "./voice";

const SHAPES: { kind: Kind; name: string }[] = [
  { kind: "stickies", name: "Stickies" },
  { kind: "bullets", name: "Bullets" },
  { kind: "writeup", name: "Write-up" },
  { kind: "evaluate", name: "Evaluate" },
];

/** Only where the app runs from this machine (Alto's local sandbox, or the standalone page): the Demo button. */
const LOCAL =
  location.hostname === "localhost" || location.hostname.endsWith(".localhost");

/** The dumps Demo offers: one about the app itself, and a real one that weighs a decision (good for Evaluate). */
const DEMOS: { name: string; text: string }[] = [
  {
    name: "What Brain Dump is",
    text: "okay so brain dump is this little app I'm making for Alto, um, the idea is you just talk or type whatever is in your head and you don't have to organize it at all. there's one box and a mic button so it listens to you. then you pick a shape, like stickies or bullets or a write-up, and you hit format and it turns your mess into that. I really want it to stay super minimal, like one input and that's it, no extra stuff on the page. the stickies are my favorite part, and you can color them by type if you want, like green is stuff I want and red is stuff that worries me. the bullets are for when you just need the point fast, and the write-up is more formal, something you could send to somebody. and then evaluate is the one where it actually thinks with me, like it tells me which of my ideas hold up and pushes back on the ones that don't. I also want a clear button so you can start over. one problem is it needs your own AI key in Alto settings to work, which might confuse people. and I'm not sure four shapes is the right number, maybe that's too many? I need to ask Simon how apps get released. oh and can other people see my dump, like if I share the file, does it update live for them?",
  },
  {
    name: "Naming Alto",
    text: "Okay here's my thoughts about Alto naming. um the company name is Agentbase AI and I like the idea of family branding, like kind of how maybe Apple does it or Google does it where they have an identifiable name in their products. I like the idea of base specifically because Alto is like a home base for all your apps. um where I'm not sure is about naming it something like a base or base or along the lines of just base, because assistant-ui isn't following that family branding and it's the most popular product. but then I was thinking another direction could be that it's the apps that get the family branding, like the app names, and not every product has to follow the same family, or it could be like base assistant. like some actual names I've thought of are just Base, or AppBase, or Base OS, or maybe Homebase or Basestation, and then on the assistant side Assistant Base or Assistant OS. I don't know, this is why this is a brain dump and this is why I needed to make a brain dump app lol. and then I was also just wondering is Alto more so a consumer product or a developer product, and depending on the answer I think that could also change how we family name and brand the products.",
  },
];

/** The file's own dump, live for everyone on it. `moveIn`: where this browser kept dumps, to move into it (moveOf). */
function LiveDump({ worker, moveIn = [] }: { worker: LiveWorker; moveIn?: string[] }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, getState, commands, invoke, connection, outbox } = useStatewire<State | undefined, Commands>({ transport });
  const sendMove = useMoveSend({ invoke, outbox, connection });
  const canEdit = useCanWrite(worker);
  /** What came of copying a dump too long to move: its notice says it, and stays, as the dump is only here. */
  const [said, setSaid] = useState<string>();
  useEffect(() => {
    if (!said) return;
    const soon = setTimeout(() => setSaid(undefined), 3000);
    return () => clearTimeout(soon);
  }, [said]);
  const copyLong = (text: string) => void copyText(text).then(() => setSaid("Copied"), () => setSaid("Couldn't copy"));
  const moved = useMoveIn(!!state, () => moveIn.map((key) => moveOf(key, worker.id, () => getState()!, (...dump) => sendMove("takeIn", ...dump), copyLong)), MOVE_WORDS);
  const toast = moved.toast?.action?.stays && said ? { ...moved.toast, action: { ...moved.toast.action, label: said } } : moved.toast;
  if (!state) return <Waiting connection={connection} worker={worker} loading="Loading the dump…" failed="The dump didn't load." />;
  return (
    <>
      <Offline connection={connection} unsaved={canEdit} className="mx-auto mt-3 max-w-2xl px-gutter" />
      <MoveNotes moved={{ ...moved, toast }} />
      <Dump state={state} commands={commands} outbox={outbox} canEdit={canEdit} />
    </>
  );
}

function LocalDump({ storage }: { storage: string }) {
  const local = useLocalDump(storage);
  return <Dump {...local} />;
}

/** `canEdit`: false for a viewer, who reads the dump and its result and changes nothing. `unkept`: that this browser hasn't kept the last changes, while it hasn't. */
function Dump({ state, commands, outbox, canEdit = true, unkept: stays }: Source & { canEdit?: boolean; unkept?: string }) {
  const newest = useRef(state);
  newest.current = state;
  const [kind, setKind] = useState<Kind>("stickies");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  /** Format and Clear, as one: whichever is pressed last wins. */
  const once = useOnce(outbox);
  /** The last result Format made and couldn't keep: Format again with the same text and shape keeps it, no new AI call. */
  const unkept = useRef<{ kind: Kind; text: string; made: Awaited<ReturnType<typeof format>> }>(undefined);

  const sync = useDumpSync({ state, commands, onProblem: setProblem });
  const voice = useVoice({ onPhrase: sync.appendPhrase, onProblem: setProblem });

  /** Local only: fills the box with one of the demo dumps and formats it. */
  const [demos, setDemos] = useState(false);
  function demo(text: string) {
    setDemos(false);
    voice.stop();
    sync.fill(text);
    sync.changed();
    void run();
  }

  async function run() {
    setBusy(true);
    setProblem(undefined);
    setNote(undefined);
    const saw = newest.current?.outputs.map((o) => o.id) ?? [];
    try {
      const text = sync.latest.current.trim();
      const kept = unkept.current;
      const made = kept && kept.kind === kind && kept.text === text ? kept.made : await format(kind, text);
      unkept.current = { kind, text, made };
      // One result at a time: the new one takes the old one's place, also one of a try nobody answered.
      await once("result", (id, n) => commands.add(kind, made.title, made.items, true, id, n, saw), { lastWins: true });
      unkept.current = undefined;
      setNote(made.note);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  /** The versions there were when Clear was pressed, by id: gone from the page at once, though the file is told later. */
  const [cleared, setCleared] = useState<number[]>([]);

  /** Start over: an empty box and no result. */
  async function clear() {
    // Those there are now: one that comes while this is on its way stays.
    const saw = newest.current?.outputs.map((o) => o.id) ?? [];
    setCleared((before) => [...before, ...saw]);
    voice.stop();
    sync.fill("");
    voice.clearPartial();
    setNote(undefined);
    // Its place among the presses is this one, also when the text's save takes long: a Format pressed since comes after it.
    await once("result", async (id, n) => (await sync.save(), commands.clear(id, n, saw)), { lastWins: true }).catch((e: unknown) => {
      if (refusedAs(e) === "overtaken") return;
      setProblem(errorText(e));
      setCleared((all) => all.filter((id) => !saw.includes(id)));
    });
  }

  const result = leftOf(state?.outputs ?? [], cleared)[0];

  return (
    <main className="page mx-auto px-gutter pb-16 text-body">
      <h1 className="sr-only"><AppName /></h1>
      <div className="dump-side">
        <section
          aria-label="Your dump"
          className={cn("dump-box", voice.listening && "dump-box-live")}
        >
          <textarea
            ref={sync.box}
            aria-label="Dump"
            placeholder={canEdit ? "What's on your mind?" : undefined}
            value={sync.text}
            maxLength={MAX_CHARS}
            disabled={!state}
            readOnly={!canEdit}
            onChange={(e) => sync.change(e.target.value)}
            onCompositionStart={sync.onCompositionStart}
            onCompositionEnd={sync.onCompositionEnd}
          />
          {voice.partial && (
            <p className="px-5 pb-2 text-[17px] leading-7 text-muted-foreground">
              {voice.partial}
            </p>
          )}
          <footer className="dump-foot">
            {canEdit ? (
              <>
                <div className="flex items-center gap-1 max-sm:gap-0">
                  <Button
                    variant={voice.listening ? "destructive" : "ghost"}
                    size="icon"
                    aria-label={voice.listening ? "Stop listening" : "Speak"}
                    title={voice.listening ? "Stop listening" : "Speak"}
                    aria-pressed={voice.listening}
                    onClick={() => (voice.listening ? voice.stop() : voice.listen())}
                    style={
                      voice.listening
                        ? ({ "--level": voice.level } as React.CSSProperties)
                        : undefined
                    }
                    className={cn(
                      "rounded-full",
                      voice.listening ? "mic-live" : "text-muted-foreground",
                    )}
                  >
                    {voice.listening ? <Square /> : <Mic />}
                  </Button>
                  {(sync.text || result) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-full text-muted-foreground max-sm:px-2"
                      disabled={busy}
                      title="Clear"
                      onClick={async () =>
                        (await confirm({
                          title: "Clear this dump?",
                          text: "The text and what Format made of it can't come back.",
                          action: "Clear",
                        })) && void clear()
                      }
                    >
                      <X className="sm:hidden" />
                      <span className="max-sm:sr-only">Clear</span>
                    </Button>
                  )}
                  {LOCAL && (
                    <div
                      className="relative max-sm:hidden"
                      onBlur={(e) =>
                        !e.currentTarget.contains(e.relatedTarget) &&
                        setDemos(false)
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="rounded-full text-muted-foreground"
                        disabled={busy || !state}
                        aria-haspopup="menu"
                        aria-expanded={demos}
                        onClick={() => setDemos(!demos)}
                      >
                        Demo
                      </Button>
                      {demos && (
                        <div
                          role="menu"
                          aria-label="Demo dumps"
                          className="demo-menu"
                        >
                          {DEMOS.map((d) => (
                            <button
                              key={d.name}
                              type="button"
                              role="menuitem"
                              onClick={() => demo(d.text)}
                            >
                              {d.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="ml-auto flex items-center gap-1 max-sm:gap-0">
                  <div role="radiogroup" aria-label="Format as" className="shapes" onKeyDown={(e) => radioKeys(e, (i) => setKind(SHAPES[i]!.kind))}>
                    {SHAPES.map((s) => (
                      <button
                        key={s.kind}
                        type="button"
                        role="radio"
                        tabIndex={kind === s.kind ? 0 : -1}
                        aria-checked={kind === s.kind}
                        onClick={() => setKind(s.kind)}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                  <Button
                    className="rounded-full px-4 max-sm:px-3"
                    disabled={busy || !sync.text.trim()}
                    onClick={() => void run()}
                  >
                    {busy ? "Formatting" : "Format"}
                  </Button>
                </div>
              </>
            ) : (
              <p className="px-2 text-meta text-muted-foreground">View only</p>
            )}
          </footer>
        </section>
        {stays && (
          <p role="alert" className="px-1 pt-3 text-meta text-destructive">{stays}</p>
        )}
        {problem && (
          <p className="px-1 pt-3 text-meta text-destructive">{problem}</p>
        )}
      </div>
      <div className="result-side">
        {result ? (
          <>
            <Result key={result.id} output={result} />
            {!problem && note && (
              <p className="pt-2 text-meta text-muted-foreground">{note}</p>
            )}
          </>
        ) : (
          <p className="result-empty">
            {busy
              ? "Formatting…"
              : "What Format makes of your dump shows up here."}
          </p>
        )}
      </div>
    </main>
  );
}

function Page({
  worker,
  local,
  problem,
  moveIn,
}: {
  worker?: LiveWorker;
  local?: string;
  problem?: string;
  moveIn?: string[];
}) {
  if (worker) return <LiveDump worker={worker} moveIn={moveIn} />;
  if (local) return <LocalDump key={local} storage={local} />;
  return (
    <p className="px-gutter pt-[12vh] text-center text-body text-muted-foreground">
      {problem}
    </p>
  );
}

/**
 * The file Alto opened the app on, or one the person picks; signed out with no file, a dump kept in this browser.
 * This browser's storage is only a cache (Safari wipes it at every quit): Alto moves a file on this device to the
 * person's host as soon as one takes it, and what this browser kept moves into the file.
 */
async function start(): Promise<{
  worker?: LiveWorker;
  local?: string;
  problem?: string;
  moveIn?: string[];
}> {
  const signedOut = (e: unknown) =>
    e instanceof CloudError && e.code === "signed-out";
  let id: string | undefined;
  let file: LiveFile | undefined;
  try {
    file = await alto.liveFile();
    // A file kept on this device (signed out of the cloud) has no LiveWorker behind it: Alto moves it to the person's
    // host when one takes it, and its dump goes with it (below). Until then its dump stays in this browser.
    if (file && !file.actor) return { local: localKey(file.id) };
    id = file?.actor ?? (await alto.files.open({ kind: "BrainDump" }))?.ids[0];
  } catch (e) {
    if (signedOut(e)) return { local: localKey() };
    return { problem: `Open Brain Dump from Alto. (${errorText(e)})` };
  }
  if (!id) return { problem: "Open a Brain Dump file from Alto's Home." };
  try {
    const worker = await alto.liveWorkers.open(id);
    // Only into the person's own file, never one shared with them: what the file kept here while it was on this device,
    // then the dump made signed out with no file.
    const keys = worker.roles.includes("owner") ? [...(file ? [localKey(file.id)] : []), localKey()] : [];
    return { worker, moveIn: keys.filter((key) => localStorage.getItem(key)) };
  } catch (e) {
    // Signed out too: a dump kept here in its place would pass for the file. In a tab Alto says so over the page, with
    // Sign in.
    return { problem: errorText(e) };
  }
}

void start().then((shown) =>
  createRoot(document.getElementById("root")!).render(<Page {...shown} />),
);
