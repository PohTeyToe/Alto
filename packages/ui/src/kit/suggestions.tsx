import { ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { cx } from "./cx";
import { Icon, type AnyIcon } from "./icons";
import { IconButton } from "./index";
import "./suggestions.css";

export type Suggestion = { id: string; icon: AnyIcon; title: string; about: string };

/** How many show, and how far one is dragged before it goes. */
const [SHOWN, FAR] = [3, 72];

/** What an assistant offers to do, one on top of the rest. A press on it brings up the next, round to the first again, and the arrow at its end takes it. With `onDismiss` it can be swiped away, or closed. */
export function Suggestions({ label = "Suggestions", items: all, onOpen, onDismiss }: { label?: string; items: Suggestion[]; onOpen: (id: string) => void; onDismiss?: (id: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const from = useRef<number>(undefined);
  const moved = useRef(false);
  const refocus = useRef(false);
  const [by, setBy] = useState(0);
  const [gone, setGone] = useState<{ id: string; way: number }>();
  const [turned, setTurned] = useState(0);
  const at = turned % (all.length || 1);
  const items = [...all.slice(at), ...all.slice(0, at)];
  const first = items[0]?.id;
  const next = () => {
    refocus.current = true;
    setTurned(at + 1);
  };
  useEffect(() => {
    if (refocus.current) list.current?.querySelector<HTMLElement>("[data-first] > .suggest-open")?.focus({ preventScroll: true });
    refocus.current = false;
  }, [first]);
  const dismiss = (id: string, way: number) => {
    if (gone) return;
    refocus.current = !!list.current?.contains(document.activeElement);
    setGone({ id, way });
    setTimeout(() => (setGone(undefined), setBy(0), onDismiss!(id)), 200);
  };
  const drag = {
    onPointerDown: (e: PointerEvent) => {
      moved.current = false;
      if (onDismiss && e.isPrimary && e.button === 0 && !(e.target as Element).closest(".ib, .suggest-close")) from.current = e.clientX;
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (from.current === undefined) return;
      const x = e.clientX - from.current;
      // A press moves a little too.
      if (!moved.current && Math.abs(x) < 6) return;
      if (!moved.current) e.currentTarget.setPointerCapture(e.pointerId);
      moved.current = true;
      setBy(x);
    },
    onPointerUp: () => {
      if (from.current !== undefined && Math.abs(by) > FAR) dismiss(first!, Math.sign(by));
      else setBy(0);
      from.current = undefined;
    },
    onPointerCancel: () => (setBy(0), (from.current = undefined)),
  };
  return (
    <div>
      <div ref={list} className="suggests" role="group" aria-label={label} style={{ "--under": Math.min(items.length, SHOWN) - 1 } as CSSProperties}>
        {items.slice(0, SHOWN).map(({ id, icon, title, about }, i) => (
          <div
            key={id}
            className={cx("suggest", gone?.id === id && "is-gone", i === 0 && by !== 0 && !gone && "is-held")}
            style={{ "--i": i, "--x": i ? "0px" : gone ? `${gone.way * 120}%` : `${by}px` } as CSSProperties}
            data-first={i === 0 ? "" : undefined}
            inert={i > 0}
            {...(i === 0 ? drag : undefined)}
          >
            <button type="button" className="suggest-open" onClick={() => !moved.current && (all.length > 1 ? next() : onOpen(id))}>
              <Icon name={icon} size={28} />
              <span>
                <strong>{title}</strong>
                <span>{about}</span>
              </span>
              {all.length > 1 && <span className="sr-only">{`${at + 1} of ${all.length}. Press for the next.`}</span>}
            </button>
            <IconButton icon={ArrowRight02Icon} label="Open" className="suggest-go" onClick={() => onOpen(id)} />
            {onDismiss && (
              <button type="button" className="suggest-close" aria-label="Dismiss" onClick={() => dismiss(id, 1)}>
                <Icon name="close" size={9} />
              </button>
            )}
          </div>
        ))}
      </div>
      {all.length > 1 && (
        <div className="suggest-dots" aria-hidden>
          {all.map(({ id }, i) => (
            <i key={id} className={i === at ? "is-on" : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}
