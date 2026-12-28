import { Component, Suspense, useEffect, useState, type ReactNode } from "react";
import { isStaleChunk } from "../lib/chunk-retry";
import { CHUNK_FAILED, CHUNK_GONE, OPEN_CURRENT, chunkGone, offerCurrent, openCurrent } from "../lib/stale-chunks";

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
    void chunkGone(error).then((is) => current && setAnswer(is === true));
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
 * `background`, which nobody asked for. `onFail` then puts away what opened it. Any other failure is the boundary's above.
 */
export function LazyPart({ background, loading = null, onFail, children }: { background?: boolean; loading?: ReactNode; onFail?: () => void; children: ReactNode }) {
  return (
    <ErrorBoundary
      fallback={(error) => {
        if (!isStaleChunk(error)) throw error;
        return background ? null : <OfferReload error={error} onFail={onFail} />;
      }}
    >
      <Suspense fallback={loading}>{children}</Suspense>
    </ErrorBoundary>
  );
}
