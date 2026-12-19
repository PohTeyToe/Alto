// The design system's SkeletonReveal: a placeholder that gives way to the real thing, with no jump in layout.
import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";

/** How long loading goes on before the skeleton shows: faster than this, nothing shows and the content just appears. */
const WAIT_MS = 300;
/** The cross-fade from the skeleton to the content (styles.css .reveal). */
const FADE_MS = 400;

/** One shape of a skeleton: a line by default; `radius` and a height make a tile. */
export function Skeleton({ width, height, radius }: { width?: number | string; height?: number | string; radius?: number | string }) {
  return <span className="skeleton" style={{ width, height, borderRadius: radius } as CSSProperties} />;
}

/**
 * `skeleton` pulses while `loading` (once it has gone on a moment), then cross-fades into the children. Draw the
 * skeleton to the content's own shape. Both share one grid cell while the skeleton is there. For loading only.
 */
export function SkeletonReveal({ loading, skeleton, children }: { loading: boolean; skeleton: ReactNode; children: ReactNode }) {
  // "wait": loading, nothing shown yet. "skeleton": shown. "fade": loaded, the skeleton fading out. "done": gone.
  const [phase, setPhase] = useState<"wait" | "skeleton" | "fade" | "done">(loading ? "wait" : "done");
  // Before paint, so the content never shows for a frame ahead of its skeleton.
  useLayoutEffect(() => {
    if (loading) {
      setPhase("wait");
      const t = setTimeout(() => setPhase("skeleton"), WAIT_MS);
      return () => clearTimeout(t);
    }
    // Loaded before the skeleton showed: the content appears at once.
    setPhase((p) => (p === "skeleton" ? "fade" : "done"));
    const t = setTimeout(() => setPhase("done"), FADE_MS);
    return () => clearTimeout(t);
  }, [loading]);

  return (
    <div className="reveal" data-phase={phase} aria-busy={loading || undefined}>
      {(phase === "skeleton" || phase === "fade") && (
        <div className="reveal-skeleton" aria-hidden>
          {skeleton}
        </div>
      )}
      <div className="reveal-content">{children}</div>
    </div>
  );
}

/**
 * A page that is coming, when what it holds isn't known yet (an app that is opening, a link being followed, a page's
 * code on its way): a title, two lines, a field, and three rows (styles.css .page-skeleton).
 */
export function PageSkeleton() {
  return (
    <div className="page-skeleton">
      <Skeleton width={96} height={24} />
      <Skeleton width="72%" />
      <Skeleton width="56%" />
      <Skeleton width="100%" height={32} radius="var(--radius-full)" />
      {[64, 48, 72].map((width) => (
        <span key={width} className="page-skeleton-row">
          <Skeleton width={36} height={36} radius="var(--radius-md)" />
          <span className="page-skeleton-lines">
            <Skeleton width={72} />
            <Skeleton width={`${width}%`} />
          </span>
        </span>
      ))}
    </div>
  );
}

/**
 * A skeleton alone, where what it stands for takes its place by itself (another branch, a page that leaves, a lazy
 * part's fallback): it shows once the wait has gone on a moment, as SkeletonReveal's does. `label`: what a screen
 * reader hears meanwhile, in place of words on the page. With no children, a page's.
 */
export function SkeletonWait({ label, className, children = <PageSkeleton /> }: { label: string; className?: string; children?: ReactNode }) {
  return (
    <div className={className} role="status" aria-label={label}>
      <SkeletonReveal loading skeleton={children}>
        {null}
      </SkeletonReveal>
    </div>
  );
}
