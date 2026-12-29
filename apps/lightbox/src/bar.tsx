// Lightbox's top bar: title, scheme switcher, comment toggle, pins toggle, status, zoom readout, fit, and source switcher.
import { Button, cn, SEGMENT, SEGMENT_ON, SEGMENTS } from "alto-ui";
import type { PinState, Registry, Scheme } from "./model";

const SCHEMES: { label: string; value: Scheme[] }[] = [
  { label: "Light", value: ["light"] },
  { label: "Dark", value: ["dark"] },
  { label: "Both", value: ["light", "dark"] },
];

export interface BarView {
  title: string;
  status: string;
  asking: boolean;
  panelOpen: boolean;
  schemes: Scheme[];
  commenting: boolean;
  pins: PinState[];
  registry: Registry | undefined;
  typed: boolean;
}

export function Bar({
  v,
  onSchemes,
  onToggleCommenting,
  onPanel,
  onFit,
  onChangeSource,
  zoomRef,
}: {
  v: BarView;
  onSchemes: (next: Scheme[]) => void;
  onToggleCommenting: () => void;
  onPanel: () => void;
  onFit: () => void;
  onChangeSource: () => void;
  zoomRef: (el: HTMLElement | null) => void;
}) {
  const feedback = !!v.registry?.feedback;
  return (
    <header className="flex min-h-bar shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background px-gutter py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
      <h1 className="mr-1 truncate text-title">{v.title}</h1>
      <div role="group" aria-label="Scheme" className={SEGMENTS}>
        {SCHEMES.map((s) => {
          const on = s.value.join("+") === v.schemes.join("+");
          return (
            <button key={s.label} type="button" aria-pressed={on} className={cn(SEGMENT, on && SEGMENT_ON)} onClick={() => onSchemes(s.value)}>
              {s.label}
            </button>
          );
        })}
      </div>
      {/* The tip on a wrapper: a disabled button takes no pointer. */}
      <span title={!v.registry ? undefined : feedback ? "Comment (C): click a frame to pin feedback there" : "This source takes no pins."}>
        <Button variant={v.commenting ? "default" : "ghost"} size="sm" aria-pressed={v.commenting} disabled={!feedback} onClick={onToggleCommenting}>
          Comment
        </Button>
      </span>
      {v.registry?.pins && (
        <Button variant={v.panelOpen ? "secondary" : "ghost"} size="sm" aria-pressed={v.panelOpen} onClick={onPanel}>
          {v.pins.length ? `Pins (${v.pins.length})` : "Pins"}
        </Button>
      )}
      <p role="status" aria-live="polite" title={v.status} className="min-w-0 flex-1 truncate text-meta text-muted-foreground max-sm:order-last max-sm:basis-full">
        {v.status}
      </p>
      <span aria-label="Zoom" className="ml-auto min-w-[3.5em] text-right text-meta text-muted-foreground tabular-nums" ref={zoomRef} />
      <Button variant="ghost" size="sm" onClick={onFit}>
        Fit
      </Button>
      {v.typed && v.registry && !v.asking && (
        <Button variant="ghost" size="sm" onClick={onChangeSource}>
          Change source
        </Button>
      )}
    </header>
  );
}
