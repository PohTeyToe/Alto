import { ArrowUp02Icon, Mic01Icon } from "@hugeicons/core-free-icons";
import { memo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { composing } from "../keys";
import { IconButton } from "./controls/icon-button";
import { Icon, type AnyIcon } from "./icons";
import "./prompt-box.css";

/** An app, or a thing in one, named in a sentence, with its logo before it, in its own `color` where that can be read. `media`: its own picture, or a drawing of it, in place of `icon`. */
export const AppName = ({ icon, media, color, children }: { color?: string; children: string } & ({ icon: AnyIcon; media?: undefined } | { icon?: undefined; media: ReactNode })) => (
  <span className="app-tag" style={color ? ({ "--color": color } as CSSProperties) : undefined} data-tag={children} contentEditable={false}>
    {icon ? <Icon name={icon} size={16} /> : media}
    {children}
  </span>
);

// What is written is the browser's from then on, so it is drawn once.
const Start = memo(({ children }: { children: ReactNode }) => children, () => true);

/** Where a person writes what they want done, with room for a few lines. `children`: what is written there to start with, which may name apps with `AppName`. Enter sends, Shift Enter starts a line. `add`: what goes at the other end, such as a `Menu` on an `IconButton`. */
export function PromptBox({ label = "Say what you want done", children, add, onSend, onSpeak }: { label?: string; children?: ReactNode; add?: ReactNode; onSend: (text: string) => void; onSpeak?: () => void }) {
  const field = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(!children);
  const read = () => field.current!.innerText.trim();
  const send = () => {
    const text = read();
    if (text) onSend(text);
  };
  return (
    <div className="prompt-box" onMouseDown={(e) => e.target === e.currentTarget && (e.preventDefault(), field.current!.focus())}>
      <div
        ref={field}
        className="prompt-field"
        role="textbox"
        aria-multiline
        aria-label={label}
        data-label={empty ? label : undefined}
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        onInput={() => setEmpty(!read())}
        onKeyDown={(e) => {
          if (composing(e) || e.key !== "Enter" || e.shiftKey) return;
          e.preventDefault();
          send();
        }}
      >
        <Start>{children}</Start>
      </div>
      <div className="prompt-foot">
        {add}
        <span />
        {onSpeak && <IconButton icon={Mic01Icon} label="Dictate" size={20} onClick={onSpeak} />}
        <IconButton icon={ArrowUp02Icon} label="Send" className="send" disabled={empty} onClick={send} />
      </div>
    </div>
  );
}
