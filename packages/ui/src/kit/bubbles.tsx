import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx";
import "./bubbles.css";

/** A short talk, in bubbles: theirs gray, yours in the `color` of who you talk to, or blue. White has to be readable on it. What one person says in a row stays together, and its last bubble points at them. `typing`: they are writing. `seen`: a word under your last one, such as "Seen". */
export const Bubbles = ({ label, color, messages, typing, seen }: { label: string; color?: string; messages: { id: string; mine?: boolean; text: ReactNode }[]; typing?: boolean; seen?: string }) => (
  <ol className="bubbles" role="log" aria-label={label} style={color ? ({ "--color": color } as CSSProperties) : undefined}>
    {messages.map(({ id, mine, text }, i) => {
      const next = messages[i + 1];
      const last = next ? !next.mine !== !mine : mine || !typing;
      return (
        <li key={id} className={cx(mine && "is-mine", last && "is-last")}>
          {mine && <span className="sr-only">You: </span>}
          {text}
        </li>
      );
    })}
    {typing && (
      <li className="is-typing is-last">
        <span className="sr-only">Writing</span>
        <i />
        <i />
        <i />
      </li>
    )}
    {seen && !typing && messages.at(-1)?.mine && <li className="bubbles-seen">{seen}</li>}
  </ol>
);
