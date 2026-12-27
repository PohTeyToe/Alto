import { useState, type CSSProperties } from "react";
import "./preview-list.css";

export type PreviewItem<T extends string> = { value: T; label: string; image: string; isNew?: boolean };

/** Names that are easier to pick by how they look. Pointing at one, or moving to it with the keyboard, shows its picture beside it, and the pictures roll from one name to the next. A blue dot is on what is new. */
export function PreviewList<T extends string>({ label, value, items, onChange }: { label: string; value?: T; items: PreviewItem<T>[]; onChange: (value: T) => void }) {
  const [at, setAt] = useState<number>();
  // The pictures go round, so the first has one above it too. Fewer than four would cross in front.
  const from = (i: number) => {
    const by = i - at!;
    const half = items.length / 2;
    return items.length < 4 ? by : by > half ? by - items.length : by < -half ? by + items.length : by;
  };
  return (
    <div className="preview-list" onPointerLeave={() => setAt(undefined)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAt(undefined)}>
      <ul aria-label={label}>
        {items.map((item, i) => (
          <li key={item.value}>
            <button type="button" aria-current={item.value === value || undefined} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => onChange(item.value)}>
              <span>{item.label}</span>
              {item.isNew && (
                <i>
                  <span className="sr-only">New</span>
                </i>
              )}
            </button>
          </li>
        ))}
      </ul>
      {at !== undefined && (
        <div className="preview-card" style={{ "--at": at } as CSSProperties} aria-hidden>
          <div>
            {items.map((item, i) => (
              <img key={item.value} src={item.image} alt="" draggable={false} data-far={Math.abs(from(i)) > 1 || undefined} style={{ "--from": from(i) } as CSSProperties} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
