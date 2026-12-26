import { ArrowUp02Icon, Mic01Icon, StopIcon } from "@hugeicons/core-free-icons";
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { commitFirst, composing } from "../keys";
import { IconButton } from "./index";

/** Where a person asks an assistant, at the foot of a page. Enter sends, Shift Enter starts a line. `add`: what goes before the words, an `IconButton` or a `Menu` with one. `onSpeak`: a microphone, until there are words to send. `onStop`: there while an answer comes, and stops it. */
export function AskBar({ label = "Ask anything", add, onSend, onSpeak, onStop }: { label?: string; add?: ReactNode; onSend: (text: string) => void; onSpeak?: () => void; onStop?: () => void }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [text]);
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || onStop) return;
    onSend(text.trim());
    setText("");
  };
  return (
    <form className="ask-bar" onSubmit={send}>
      {add ?? <span />}
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (composing(e) || e.key !== "Enter" || e.shiftKey) return;
          if (!commitFirst(e)) (e.preventDefault(), send());
        }}
      />
      {onStop ? (
        <IconButton icon={StopIcon} label="Stop" size={12} className="send is-stop" onClick={onStop} />
      ) : text.trim() || !onSpeak ? (
        <IconButton type="submit" icon={ArrowUp02Icon} label="Send" className="send" disabled={!text.trim()} />
      ) : (
        <IconButton icon={Mic01Icon} label="Dictate" size={20} onClick={onSpeak} />
      )}
    </form>
  );
}
