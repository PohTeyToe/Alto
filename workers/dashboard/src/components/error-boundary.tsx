import { Component, Suspense, useEffect, useState, type ReactNode } from "react";
import { isStaleChunk } from "../lib/chunk-retry";
import { fileShellError } from "../lib/error-filing";
import { CHUNK_FAILED, CHUNK_GONE, OPEN_CURRENT, chunkGone, notice, noticeAway, offerCurrent, openCurrent } from "../lib/stale-chunks";
import { reportMessage, type PartName } from "../platform/telemetry/error-reports";
import { keepsFocus } from "../runtime/sandbox/frame-focus";

/**
 * Keeps one part of the shell's failure to itself: a render that throws shows `fallback` instead of taking the whole
 * shell down, and goes to the shell's error reports (error-filing.ts watchShellErrors hears it as uncaught).
 */
export class ErrorBoundary extends Component<
  {
    fallback: (error: unknown, reset: () => void) => ReactNode;
    children: ReactNode;
    /** A failure shown here clears when this changes (the page's path): what is mounted stays mounted otherwise. */
    resetOn?: unknown;
    /** Hears the failure once it is out of the page, in place of the reports. */
    onError?: (error: unknown) => void;
  },
  { error: unknown; failed: boolean }
> {
  state = { error: undefined as unknown, failed: false };

  componentDidUpdate(prev: { resetOn?: unknown }) {
    if (this.state.failed && prev.resetOn !== this.props.resetOn) this.reset();
  }

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown) {
    if (this.props.onError) return this.props.onError(error);
    // A lazy part whose chunk failed to load: lib/stale-chunks.ts files it if it should be; the fallback says so.
    if (isStaleChunk(error)) return;
    reportError(error);
  }

  reset = () => this.setState({ error: undefined, failed: false });

  render() {
    return this.state.failed ? this.props.fallback(this.state.error, this.reset) : this.props.children;
  }
}

/**
 * What a failure's place shows: `gone` when it is a lazy import whose file is gone, where trying again can't help, else
 * `children`. Nothing while the site is asked which it is.
 */
export function IfGone({ error, gone, children }: { error: unknown; gone: ReactNode; children: ReactNode }) {
  const [answer, setAnswer] = useState<boolean | undefined>(isStaleChunk(error) ? undefined : false);
  useEffect(() => {
    if (!isStaleChunk(error)) return setAnswer(false);
    let current = true;
    void chunkGone(error).then((is) => current && setAnswer(!!is));
    return () => {
      current = false;
    };
  }, [error]);
  return answer === undefined ? null : answer ? gone : children;
}

/** The shell's own `gone`: a sentence and its button. */
export const GONE = (
  <>
    <p>{CHUNK_GONE}</p>
    <button onClick={openCurrent}>{OPEN_CURRENT}</button>
  </>
);

/** An error as plain text, whatever was thrown. */
export const errorText = (error: unknown) => (isStaleChunk(error) ? CHUNK_FAILED : error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error");

function OfferReload({ error, onFail }: { error: unknown; onFail?: () => void }) {
  useEffect(() => {
    void offerCurrent(error);
    onFail?.();
  }, []);
  return null;
}

/**
 * A part of the shell whose code comes when it is first shown: nothing until then, or `loading`. When that code doesn't load, the
 * rest of the shell runs on, and the person, who asked for the part, is offered a reload; not for one in the
 * `background`, which nobody asked for. `onFail` then puts away what opened it. Any other failure is the boundary's above,
 * unless the part has a `name`: then it goes alone, whatever failed.
 */
export function LazyPart({ background, loading = null, onFail, children, ...alone }: { background?: boolean; loading?: ReactNode; onFail?: () => void; children: ReactNode } & (Alone | { name?: undefined })) {
  const part = (
    <Suspense fallback={loading}>
      {children}
      {alone.name && alone.again && <Back name={alone.name} shows={alone.shows ?? true} />}
    </Suspense>
  );
  if (alone.name) return <PartAlone {...alone} onFail={onFail}>{part}</PartAlone>;
  return (
    <ErrorBoundary
      fallback={(error) => {
        if (!isStaleChunk(error)) throw error;
        return background ? null : <OfferReload error={error} onFail={onFail} />;
      }}
    >
      {part}
    </ErrorBoundary>
  );
}

/** What a part that goes alone is filed as ("part/<name>") and called to the person (without a `title` it goes without a word: nobody asked for it), and what brings it back (`resetOn`, as the boundary's) where it is always mounted. `again`: what the notice's button does, where the shell can open it; the notice goes once the part shows again (`shows`, for one that is mounted while closed). */
interface Alone {
  name: PartName;
  title?: string;
  resetOn?: unknown;
  again?: { label: string; run: () => void };
  shows?: boolean;
}
/** What the notice of each part that can be opened again said. */
const said = new Map<PartName, string>();
/** In such a part: it is drawn, so it is back. */
function Back({ name, shows }: { name: PartName; shows: boolean }) {
  useEffect(() => {
    if (shows) noticeAway(said.get(name) ?? "");
  }, [name, shows]);
  return null;
}
/**
 * A failure takes this part away and nothing else: the open apps stay as they are, a notice says that `title` closed, and `onFail`
 * is where a question gets its no. It isn't drawn again by itself, so it can't fail in a loop: only as it is mounted anew, or
 * `resetOn` changes. What the person typed in it isn't the app's under it, so the keyboard goes to nobody.
 */
function PartAlone({ name, title, resetOn, again, shows, onFail, children }: Alone & { onFail?: () => void; children: ReactNode }) {
  const failed = (error: unknown) => {
    keepsFocus();
    onFail?.();
    const stale = isStaleChunk(error);
    if (!stale) fileShellError(`part/${name}`, reportMessage(error));
    // Closed, as one is drawn right after it failed, nobody saw it go: the notice there is, with how it was, stays.
    if (!title || shows === false) return;
    if (stale) return void offerCurrent(error);
    const words = `${title} closed because something went wrong.`;
    if (again) said.set(name, words);
    notice(words, again ?? { label: "OK", run: () => {} }, !!again);
  };
  return (
    <ErrorBoundary resetOn={resetOn} fallback={() => null} onError={failed}>
      {children}
    </ErrorBoundary>
  );
}
