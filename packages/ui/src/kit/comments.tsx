// A thread of comments, and the field one is written in. From Pages.
import { ArrowUp02Icon, Delete02Icon, MoreHorizontalIcon, PencilEdit02Icon, SmileIcon, SparklesIcon, Tick02Icon, UndoIcon } from "@hugeicons/core-free-icons";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ago } from "../ago";
import { commitFirst, composing, escapes } from "../keys";
import { Avatar } from "./avatar";
import { Confirm, IconButton, Item, Menu, Pop } from "./index";
import "./comments.css";

const REACTIONS = ["👍", "❤️", "😄", "🎉", "👀", "🙏", "🔥", "✅"];
const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** `by`: who wrote it, and `mine` that it was this person, who can change it. `agent`: their assistant wrote it. `at`: when, in ms. `reactions`: for each one given, how many gave it and whether this person did. */
export interface ThreadComment {
  id: string;
  by: { name: string; image?: string };
  mine?: boolean;
  agent?: boolean;
  at: number;
  edited?: boolean;
  text: string;
  reactions?: { emoji: string; count: number; mine?: boolean }[];
}

/** Enter sends it, Shift Enter starts a line, Escape gives up, and it grows with its lines. `was`: the words it starts with. */
export function CommentField({ label, was = "", focus, onSend, onCancel }: { label: string; was?: string; focus?: boolean; onSend: (text: string) => void; onCancel?: () => void }) {
  const [text, setText] = useState(was);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 126)}px`;
  }, [text]);
  useLayoutEffect(() => {
    if (!focus) return;
    field.current!.focus({ preventScroll: true });
    field.current!.setSelectionRange(was.length, was.length);
  }, []);
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || text.trim() === was) return onCancel?.();
    onSend(text.trim());
    setText("");
  };
  return (
    <form className="talk-field" onSubmit={send}>
      <textarea
        ref={field}
        rows={1}
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (composing(e)) return;
          if (e.key === "Enter" && !e.shiftKey) commitFirst(e) || (e.preventDefault(), send());
          else if (escapes(e) && onCancel) (e.stopPropagation(), onCancel());
        }}
      />
      <IconButton type="submit" icon={ArrowUp02Icon} label="Send" className="send" disabled={!text.trim()} />
    </form>
  );
}

/** The first comment, its answers, and a field to answer in. Each `on` is there for who can do it: with none of them it is only read. The first one's tick settles the thread, or opens it again. `me`: this person, whose face stands by the field. */
export function CommentThread({ comments, resolved, me, onReply, onResolve, onReact, onEdit, onRemove }: {
  comments: ThreadComment[];
  resolved?: boolean;
  me: { name: string; image?: string };
  onReply?: (text: string) => void;
  onResolve?: (resolved: boolean) => void;
  onReact?: (id: string, emoji: string) => void;
  onEdit?: (id: string, text: string) => void;
  onRemove?: (id: string) => void;
}) {
  const [editing, setEditing] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const thread = removing === comments[0]?.id;
  return (
    <div className="talk" role="group" aria-label="Comments">
      {comments.map(({ id, by, mine, agent, at, edited, text, reactions = [] }, i) => (
        <article key={id} className="talk-note">
          <Avatar name={by.name} image={by.image} icon={agent ? SparklesIcon : undefined} size={24} />
          <div>
            <header>
              <strong>{agent ? (mine ? "Your assistant" : `${by.name}'s assistant`) : mine ? "You" : by.name}</strong>
              <time dateTime={new Date(at).toISOString()} title={WHEN.format(at)}>
                {ago(at)}
                {edited && " · edited"}
              </time>
              <span className="talk-acts">
                {i === 0 && onResolve && <IconButton icon={resolved ? UndoIcon : Tick02Icon} label={resolved ? "Open again" : "Resolve"} onClick={() => onResolve(!resolved)} />}
                {onReact && (
                  <Pop label="React" align="end" trigger={<IconButton icon={SmileIcon} label="React" />}>
                    {(close) => (
                      <div className="talk-reacts" role="group" aria-label="React">
                        {REACTIONS.map((emoji) => (
                          <button key={emoji} type="button" aria-pressed={reactions.some((r) => r.emoji === emoji && r.mine)} onClick={() => (close(), onReact(id, emoji))}>
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </Pop>
                )}
                {mine && (onEdit || onRemove) && (
                  <Menu label="More" width={180} align="end" trigger={<IconButton icon={MoreHorizontalIcon} label="More" />}>
                    {onEdit && <Item icon={PencilEdit02Icon} onSelect={() => setEditing(id)}>Edit comment</Item>}
                    {onRemove && <Item icon={Delete02Icon} danger onSelect={() => setRemoving(id)}>{i === 0 ? "Delete thread" : "Delete comment"}</Item>}
                  </Menu>
                )}
              </span>
            </header>
            {editing === id ? <CommentField label="Comment" was={text} focus onSend={(to) => (setEditing(undefined), onEdit!(id, to))} onCancel={() => setEditing(undefined)} /> : <p>{text}</p>}
            {reactions.length > 0 && (
              <div className="talk-given">
                {reactions.map(({ emoji, count, mine }) => (
                  <button key={emoji} type="button" aria-label={`${emoji} ${count}`} aria-pressed={!!mine} disabled={!onReact} onClick={() => onReact!(id, emoji)}>
                    {emoji}
                    <span>{count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>
      ))}
      {onReply && !resolved && (
        <div className="talk-note">
          <Avatar name={me.name} image={me.image} size={24} />
          <CommentField label="Reply" onSend={onReply} />
        </div>
      )}
      <Confirm open={removing !== undefined} onOpenChange={(to) => !to && setRemoving(undefined)} title={thread ? "Delete this thread?" : "Delete this comment?"} action="Delete" onAction={() => onRemove!(removing!)}>
        {thread ? "The comment and its replies go for everyone, and can't be brought back." : "It goes for everyone, and can't be brought back."}
      </Confirm>
    </div>
  );
}
