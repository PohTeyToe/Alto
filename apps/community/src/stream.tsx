// One stream as the page shows it, a channel in the middle or a thread beside it: its messages in a column that scrolls
// under the bar, oldest at the top, and the composer at its foot. The newest messages are the stream's document (the
// host's Stream, which view follows); older ones come from history as the person scrolls up, and stay until a break, such
// as a reconnect (history.ts). What the person sends shows at once and is marked "Not sent. Retry" if it fails; its words are never lost.
import { ArrowTurnBackwardIcon, BubbleChatIcon, Copy01Icon, Delete02Icon, MoreHorizontalIcon, PencilEdit02Icon, PinIcon, PinOffIcon } from "@hugeicons/core-free-icons";
import { type LiveWorker } from "@alto-os/sdk";
import { Avatar, Fold, IconButton, Item, LearnMore, Menu, ShimmerText, TextReveal } from "alto-ui/kit";
import { ago } from "alto-ui/ago";
import { Markdown } from "alto-ui/markdown";
import { useFoot } from "alto-ui/use-foot";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { quoted, type Agent, type Member, type Message, type State, type Thread } from "../shared/community";
import { AgentFace, answering } from "./agents";
import { Composer, EditField, type Pending, type Place } from "./composer";
import { MessageFiles, type Upload } from "./files";
import { replies } from "./forum";
import { useStream, type Documents } from "./history";
import type { Send } from "./main";
import { version } from "./saw";
import { markMentions, type Mentionable } from "./mentions";
import { EVERYONE } from "../shared/mentions";
import { ReactButton, Reactions, useReactions } from "./reactions";
import { unsent } from "./unsent";

/** Whether the welcome's words came in already on this page: they do once. */
let revealed = false;

/** Messages by one author within this long of the one before show under one name. */
const RUN_MS = 5 * 60_000;

/** "3:41 PM" today, "Yesterday 3:41 PM", or "Dec 3, 3:41 PM". */
export function when(at: number): string {
  const time = new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = new Date(at).setHours(0, 0, 0, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  if (day === today) return time;
  if (day === today - 86_400_000) return `Yesterday ${time}`;
  return `${new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

/** What a system line says happened. */
const HAPPENED: Record<string, string> = { joined: "joined", left: "left", removed: "was removed", imported: "brought this community in from a copy" };

export function StreamView({ place, start, documents, send, touched, read, me, members, agents, working, canWrite, canPost, cannotPost, isAdmin, pinned, goTo, firstRun, pending, threads, unreadThread, worker, problem, returned, mentionable, uploads, dropping, onAttach, onRetryUpload, onRemoveUpload, onSend, onRetry, onEdit, onLost, onDelete, onCopy, onReact, onPin, onThread, onSeen, onArrived, onInvite }: {
  place: Place;
  /** What the top of its history says. */
  start?: ReactNode;
  /** Where its messages come from (history.ts). */
  documents?: Documents;
  send: Send;
  touched: State["touched"];
  /** The person's read marker as the stream opened (the view is the stream's own, made anew for each). */
  read: number;
  me?: string;
  members: Member[];
  agents: Agent[];
  /** The person's own agents that are at work now, wherever. */
  working: Agent[];
  /** Whether the person is more than a guest: they react. */
  canWrite: boolean;
  /** Whether the person may write here; if not, why (shown where the composer would be), or nothing for a guest. */
  canPost: boolean;
  cannotPost?: string;
  isAdmin: boolean;
  pinned: Set<string>;
  /** A message to show, picked elsewhere (the pinned list); a new object shows it again. */
  goTo?: { id: string };
  /** The community is new and the person is its owner: Invite people beside the welcome. */
  firstRun: boolean;
  pending: Pending[];
  /** A channel's threads, by the message each started from; none in a thread. */
  threads?: Map<string, Thread>;
  unreadThread?: (t: Thread) => boolean;
  worker: LiveWorker;
  problem: (e: unknown) => void;
  /** Changes when a message is put back in the composer (putBack). */
  returned: number;
  /** Who the person can mention. */
  mentionable: Mentionable[];
  /** The files the next message here takes. */
  uploads: Upload[];
  /** Files are being dragged over the page, and would go on the next message here. */
  dropping: boolean;
  onAttach: (files: File[]) => void;
  onRetryUpload: (u: Upload) => void;
  onRemoveUpload: (u: Upload) => void;
  onSend: (text: string, replyTo?: string) => void;
  onRetry: (p: Pending) => void;
  /** `at`: State's count as its words were taken into the box. */
  onEdit: (m: Message, text: string, at?: number) => Promise<boolean>;
  /** What the person was writing has no place any more: what happened, and their words. */
  onLost: (what: string, text: string) => void;
  onDelete: (m: Message) => void;
  onCopy: (text: string) => void;
  onReact: (m: Message, emoji: string, on: boolean) => Promise<unknown>;
  onPin?: (m: Message, on: boolean) => void;
  /** Opens the thread from this message, or starts it. */
  onThread?: (m: Message) => void;
  onSeen: (m: Message) => void;
  /** The file has these waiting messages now. */
  onArrived: (ids: string[]) => void;
  onInvite: () => void;
}) {
  const [replying, setReplying] = useState<Message>();
  const [editing, setEditing] = useState<{ id: string; at?: number }>();
  /** What is typed over that message now. */
  const typed = useRef<string>(undefined);
  const { stream, older, readOlder, broke, held, gone } = useStream(place.id, documents, send, touched, problem, editing?.id);
  const [flash, setFlash] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  /** Where the person had read to as the stream opened, or the newest message shown before the last break: the "New" line stays above the first message after it. */
  const [readFrom, setReadFrom] = useState(read);
  const byId = new Map(members.map((m) => [m.id, m]));
  const nameOf = (id: string) => byId.get(id)?.name ?? agents.find((a) => a.id === id)?.name ?? (id === me ? "You" : "Someone");

  // The document's messages, after the older ones history brought that it no longer holds: a run with none missing.
  const doc = stream?.messages ?? [];
  const from = doc[0]?.n ?? Number.MAX_SAFE_INTEGER;
  const more = older ? older.more : (stream?.more ?? false);
  // A thread's first is the message it started from.
  const messages = [...(!more && stream?.root ? [stream.root] : []), ...(older?.messages ?? []).filter((m) => m.n < from), ...doc];
  // The one being changed, when those around it have gone from the run: it is no part of it, only drawn over it.
  const apart = editing && held?.id === editing.id && !messages.some((m) => m.id === held.id) ? held : undefined;
  const shown = new Set(messages.map((m) => m.id));
  const waiting = pending.filter((p) => !shown.has(p.id));
  const newest = messages.at(-1);
  useEffect(() => {
    if (waiting.length < pending.length) onArrived(pending.filter((p) => shown.has(p.id)).map((p) => p.id));
  }, [stream]);

  const stopEditing = () => {
    setEditing(undefined);
    unsent.type("edit", place.id);
    typed.current = undefined;
  };
  // The message being changed was deleted: what was typed over it stays.
  useEffect(() => {
    if (!editing || !gone) return;
    if (typed.current?.trim()) onLost("That message was deleted.", typed.current);
    stopEditing();
  }, [gone]);

  /** How far the page itself scrolled the list last, to tell the person's scrolling from it. */
  const put = useRef(0);
  /** Every scroll of the page's own goes through here. Not one that is animated (jump): nobody's place is looked for then. */
  const scrollTo = (box: HTMLElement, to: number) => {
    box.scrollTop = to;
    put.current = box.scrollTop;
    foot.moved();
  };
  // The newest message in view as it comes, while the person is at the foot; the channel opens at its foot.
  const foot = useFoot(scroller, 48, { onKept: () => (put.current = scroller.current!.scrollTop) });

  // Read up to the newest while the page is in view.
  useEffect(() => {
    if (!newest || newest.n <= 0) return;
    const look = () => document.visibilityState === "visible" && onSeen(newest);
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [newest?.id]);

  const rowOf = (id: string) => scroller.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  /** The row whose words the person is changing, while it is in view: that is where they are then. */
  const writingAt = () => {
    const row = editing && rowOf(editing.id);
    if (!scroller.current || !row) return undefined;
    const [box, at] = [scroller.current.getBoundingClientRect(), row.getBoundingClientRect()];
    return at.bottom > box.top && at.top < box.bottom ? row : undefined;
  };
  /** Set as they were taken back to that row (below), over messages that aren't its neighbours: nothing is read for that. How far the list was scrolled for it, till they scroll. */
  const [rests, setRests] = useState<number>();
  const resting = !!apart && rests !== undefined;
  useEffect(() => void (apart || setRests(undefined)), [!apart]);

  /** What the person is at: the row they are writing in, or the one in the middle, or right under it where that is between two, or has a menu over it. */
  const placeAt = () => {
    const box = scroller.current;
    // They left the channel, or closed the thread, while older ones were read.
    if (!box) return undefined;
    const { left, top, width, height } = box.getBoundingClientRect();
    const middle = top + height / 2;
    const row = "[data-id]:not([data-apart])";
    return writingAt() ?? document.elementFromPoint(left + width / 2, middle)?.closest<HTMLElement>(row) ?? [...box.querySelectorAll<HTMLElement>(row)].find((el) => el.getBoundingClientRect().bottom > middle);
  };
  /** Whether they are at the foot, where new messages come. */
  const footIn = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight < 48;
  /** Reads older messages into the run. What the person is at as they are drawn stays where it is; they may have scrolled since it was asked. */
  async function readMore(): Promise<boolean> {
    let at: HTMLElement | undefined;
    let was = 0;
    const came = await readOlder(() => {
      at = placeAt();
      was = at?.getBoundingClientRect().top ?? 0;
    });
    const box = scroller.current;
    if (box) scrollTo(box, box.scrollTop + (at?.isConnected ? at.getBoundingClientRect().top - was : 0));
    return came;
  }

  // Older messages as the top of the run comes into view.
  const top = useRef<HTMLLIElement>(null);
  const loading = useRef(false);
  useEffect(() => {
    const el = top.current;
    if (!el || !more || resting) return;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || loading.current || !search.current.over || !messages[0]) return;
      loading.current = true;
      void readMore().finally(() => {
        loading.current = false;
        note();
      });
    }, { root: scroller.current });
    seen.observe(el);
    return () => seen.disconnect();
  }, [more, messages[0]?.id, resting]);

  /** The message `find` picks from the run's rows, reading older ones until it is here; nothing if there is none, or they can't be read. `stop`: it isn't wanted any more. */
  async function reach(find: (rows: HTMLElement[]) => HTMLElement | undefined, stop?: () => boolean): Promise<HTMLElement | undefined> {
    for (;;) {
      // Looked at again after each read: the person may have gone to another channel, or closed the thread.
      if (!scroller.current || stop?.()) return undefined;
      const rows = [...scroller.current.querySelectorAll<HTMLElement>("[data-id]:not([data-apart])")];
      const row = find(rows);
      if (row || !(await readMore())) return row;
    }
  }
  // After a break (a reconnect), what came meanwhile is under the "New" line, and someone who had scrolled up is taken
  // back to the message they were at, or to the newest if it can't be read. To one they were changing without reading
  // anything: it is here, in the run or over it.
  /**
   * The search for their place, `over` once it was found, or they went somewhere themselves and are where they want to be:
   * by scrolling, more than a trackpad's last bit, by a press in the list, by sending, or by a jump to a message. Another
   * break ends it too, and may start the next.
   */
  const search = useRef({ over: true });
  const stayHere = () => void (search.current.over = true);
  const spot = useRef<{ id: string; n: number; top: number; writing: boolean }>(undefined);
  // Before the list, shorter now, scrolls by itself.
  useLayoutEffect(() => {
    if (!broke) return;
    // Still looking: the list, shorter, may have put them at its foot by itself. That is not where they were.
    const looking = !search.current.over;
    search.current.over = true;
    setReadFrom(broke.after);
    if (!spot.current) return;
    const { id, n, top, writing } = spot.current;
    const box = scroller.current;
    if (!box) return;
    const back = writing && id === editing?.id ? rowOf(id) : undefined;
    if (back) {
      scrollTo(box, box.scrollTop + back.getBoundingClientRect().top - top);
      foot.along = footIn(box);
      setRests(box.scrollTop);
      return;
    }
    if (foot.along && !looking) return;
    const mine: { over: boolean } = { over: false };
    search.current = mine;
    put.current = box.scrollTop;
    // The last one at or before it: that one, or the one before it if it was deleted.
    void reach((rows) => rows.filter((row) => Number(row.dataset.n) <= n).at(-1), () => mine.over).then((el) => {
      if (search.current !== mine) return;
      if (mine.over) return note();
      mine.over = true;
      scrollTo(box, el ? box.scrollTop + el.getBoundingClientRect().top - top : box.scrollHeight);
    });
  }, [broke]);
  /** Notes where the person is: not while their place is looked for, until they go somewhere themselves. */
  const note = () => {
    if (!search.current.over) return;
    const at = placeAt();
    if (at) spot.current = { id: at.dataset.id!, n: Number(at.dataset.n), top: at.getBoundingClientRect().top, writing: at === writingAt() };
  };
  // Also where nothing scrolled: they began to change one. Not as messages come: after a break the list is drawn once
  // with the new ones beside the old, before it is known for one.
  useLayoutEffect(note, [editing?.id]);

  /** Shows a message (one a reply answers, or a pinned one), reading older history until it is here. */
  async function jump(id: string) {
    search.current.over = true;
    foot.along = false;
    const el = await reach((rows) => rows.find((row) => row.dataset.id === id));
    if (!el) return;
    // The connection may have broken again while it was read.
    search.current.over = true;
    foot.show(el);
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? undefined : f)), 1600);
  }

  useEffect(() => {
    if (goTo && stream) void jump(goTo.id);
  }, [goTo, !!stream]);

  const newAt = messages.find((m) => m.n > readFrom && m.author !== me && m.authorKind !== "system")?.id;

  const busy = new Intl.ListFormat("en").format(answering(working, place.slow.channel, messages).map((a) => a.name));
  // Kept while the line folds away.
  const said = useRef("");
  if (busy) said.current = `${busy} ${busy.includes(" and ") ? "are" : "is"} answering…`;
  /** The live agent a reply is to, by its name: it hears a reply that mentions it. */
  const replyAgent = replying?.authorKind === "agent" ? agents.find((a) => a.id === replying.author && a.endedAt === undefined)?.name : undefined;

  let previous: Message | undefined;
  return (
    <div className="stream" data-stream={place.id}>
      <div
        ref={scroller}
        className="stream-scroll"
        onScroll={(e) => {
          const box = e.currentTarget;
          foot.handlers.onScroll();
          if (Math.abs(box.scrollTop - put.current) > 50) search.current.over = true;
          if (rests !== undefined && Math.abs(box.scrollTop - rests) > 2) setRests(undefined);
          note();
        }}
        // A press on anything here says that they are where they want to be: Reply, a menu, a word to copy. From the
        // keyboard it is a click alone.
        onPointerDown={stayHere}
        onClick={stayHere}
        onTouchStart={foot.handlers.onTouchStart}
        onKeyDown={foot.handlers.onKeyDown}
        // At the very top nothing scrolls, and they want what is over it all the same.
        onWheel={(e) => {
          foot.handlers.onWheel(e);
          setRests(undefined);
        }}
        onTouchMove={(e) => {
          foot.handlers.onTouchMove(e);
          setRests(undefined);
        }}
      >
        <div className="stream-column">
          {!more && stream && start}
          {stream && !messages.length && !waiting.length && !apart && <p className="quiet stream-empty">No messages yet. Say hello.</p>}
          <ol className="messages" aria-label={`Messages in ${place.label}`}>
            {(apart ? [apart, ...messages] : messages).map((m) => {
              const run = previous && previous !== apart && !m.replyTo && m.authorKind !== "system" && previous.authorKind === m.authorKind && previous.author === m.author && m.at - previous.at < RUN_MS && newAt !== m.id;
              previous = m;
              const author = byId.get(m.author);
              const thread = threads?.get(m.id);
              return (
                <Fragment key={m.id}>
                  {more && m === messages[0] && <li ref={top} className="stream-more" aria-hidden />}
                  {newAt === m.id && (
                    <li className="new-line" aria-label="New messages">
                      <span>New</span>
                    </li>
                  )}
                  {m.authorKind === "system" ? (
                    <li data-n={m.n} data-id={m.id} className="system-line">
                      <span>{`${nameOf(m.author)} ${HAPPENED[m.text] ?? m.text}.`}</span>
                      <time>{when(m.at)}</time>
                    </li>
                  ) : (
                    <MessageRow
                      m={m}
                      run={!!run}
                      apart={m === apart}
                      name={nameOf(m.author)}
                      image={author?.image}
                      me={me}
                      canWrite={canWrite}
                      canReply={canPost && m.id !== stream?.root?.id}
                      isAdmin={isAdmin}
                      nameOf={nameOf}
                      thread={thread}
                      threadUnread={!!thread && !!unreadThread?.(thread)}
                      onThread={onThread && (thread || canPost) ? () => onThread(m) : undefined}
                      pinned={pinned.has(m.id)}
                      flash={flash === m.id}
                      editing={editing?.id === m.id && !m.deleted}
                      onTyped={(text) => unsent.type("edit", place.id, (typed.current = text))}
                      reveal={firstRun && m.id === "welcome" && !revealed && (revealed = true)}
                      quoteName={m.reply ? nameOf(m.reply.author) : ""}
                      onReply={() => setReplying(m)}
                      onEdit={() => setEditing({ id: m.id, at: version() })}
                      onEdited={async (text) => {
                        if (await onEdit(m, text, editing?.at)) stopEditing();
                        // Changed somewhere else since: the next save is over what it says now.
                        else setEditing((e) => e && { ...e, at: version() });
                      }}
                      onCancelEdit={() => stopEditing()}
                      onDelete={() => onDelete(m)}
                      onCopy={() => onCopy(m.text)}
                      onReact={(emoji, on) => onReact(m, emoji, on)}
                      onPin={onPin && ((on) => onPin(m, on))}
                      onJump={(id) => void jump(id)}
                      files={m.files && <MessageFiles files={m.files} worker={worker} problem={problem} />}
                    >
                      {firstRun && m.id === "welcome" && (
                        <button type="button" className="solid-btn invite" onClick={onInvite}>
                          Invite people
                        </button>
                      )}
                    </MessageRow>
                  )}
                </Fragment>
              );
            })}
            {waiting.map((p) => (
              <li key={p.id} className={`message${p.status === "failed" ? " is-failed" : " is-sending"}`}>
                <div className="message-side">
                  <Avatar name={nameOf(me ?? "")} image={me ? byId.get(me)?.image : undefined} size={32} />
                </div>
                <div className="message-main">
                  <div className="message-head">
                    <b>{nameOf(me ?? "")}</b>
                  </div>
                  <div className="message-text">
                    <Markdown text={p.text} />
                  </div>
                  {p.files && <MessageFiles files={p.files} worker={worker} problem={problem} />}
                  {p.status === "failed" && (
                    <button type="button" className="retry" onClick={() => onRetry(p)}>
                      Not sent. Retry
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <Fold open={!!busy}>
            <p className="answering" role="status">
              <ShimmerText>{said.current}</ShimmerText>
            </p>
          </Fold>
        </div>
      </div>
      {canPost ? (
        <Composer key={place.id} place={place} returned={returned} mentionable={mentionable} replying={replying} replyName={replying ? nameOf(replying.author) : ""} replyAgent={replyAgent} onCancelReply={() => setReplying(undefined)} uploads={uploads} dropping={dropping} onAttach={onAttach} onRetryUpload={onRetryUpload} onRemoveUpload={onRemoveUpload} onSend={(text) => {
          foot.toFoot();
          search.current.over = true;
          onSend(text, replying?.id);
          setReplying(undefined);
        }} />
      ) : (
        cannotPost && <p className="composer-note">{cannotPost}</p>
      )}
    </div>
  );
}

function MessageRow({ m, run, apart, name, image, me, canWrite, canReply, isAdmin, nameOf, thread, threadUnread, onThread, pinned, flash, editing, onTyped, reveal, quoteName, onReply, onEdit, onEdited, onCancelEdit, onDelete, onCopy, onReact, onPin, onJump, files, children }: {
  m: Message;
  run: boolean;
  /** It is over the others, whose neighbour it isn't. */
  apart: boolean;
  name: string;
  image?: string;
  me?: string;
  canWrite: boolean;
  canReply: boolean;
  isAdmin: boolean;
  nameOf: (id: string) => string;
  /** The thread that started from it. */
  thread?: Thread;
  threadUnread: boolean;
  onThread?: () => void;
  pinned: boolean;
  flash: boolean;
  editing: boolean;
  /** Its words come in once (the welcome, the first time its owner sees it). */
  reveal: boolean;
  quoteName: string;
  onReply: () => void;
  onEdit: () => void;
  onTyped: (text: string | undefined) => void;
  onEdited: (text: string) => Promise<void>;
  onCancelEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onReact: (emoji: string, on: boolean) => Promise<unknown>;
  onPin?: (on: boolean) => void;
  onJump: (id: string) => void;
  /** Its files, under its words. */
  files?: ReactNode;
  children?: ReactNode;
}) {
  const mine = m.author === me;
  const { shown, toggle } = useReactions(m.reactions, me, onReact);
  // Kept from the row's first render: the page lets the welcome come in only once.
  const [revealing] = useState(reveal);
  const body = m.deleted ? <p className="message-gone">Message deleted</p> : <Markdown text={m.text} rehype={m.mentions && [markMentions(m.mentions)]} />;
  const mentionsMe = !mine && m.mentions?.some((x) => x.id === me || x.id === EVERYONE);
  return (
    <li data-n={m.n} data-id={m.id} data-apart={apart || undefined} className={`message${run ? " is-run" : ""}${mentionsMe ? " is-mention" : ""}${flash ? " is-flash" : ""}`} tabIndex={-1}>
      {m.reply && (
        <button type="button" className="quote" onClick={() => onJump(m.reply!.id)}>
          <QuoteBend />
          <b>{quoteName}</b>
          <span>{quoted(m.reply)}</span>
        </button>
      )}
      <div className="message-side">{run ? <time className="message-time-short">{new Date(m.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time> : m.authorKind === "agent" ? <AgentFace name={name} size={32} /> : <Avatar name={name} image={image} size={32} />}</div>
      <div className="message-main">
        {!run && (
          <div className="message-head">
            <b>{name}</b>
            {m.authorKind === "agent" && <span className="tag">Agent</span>}
            <time>{when(m.at)}</time>
            {pinned && <small>Pinned</small>}
          </div>
        )}
        {editing ? (
          <EditField text={m.text} onTyped={onTyped} blank={!!m.files} onSave={onEdited} onCancel={onCancelEdit} />
        ) : (
          <div className="message-text">
            {revealing ? <TextReveal>{body}</TextReveal> : body}
            {m.editedAt && !m.deleted && <small className="edited">(edited)</small>}
          </div>
        )}
        {files}
        <Reactions shown={shown} me={me} nameOf={nameOf} onToggle={canWrite ? toggle : undefined} />
        {thread && (
          <LearnMore className="thread-link" data-unread={threadUnread || undefined} onClick={onThread}>
            {thread.last && thread.count ? `${replies(thread.count)}, last ${ago(thread.last.at)}` : thread.title}
          </LearnMore>
        )}
        {children}
      </div>
      {!m.deleted && !editing && (
        <div className="message-tools pill">
          {canWrite && <ReactButton onPick={(emoji) => toggle(emoji, true)} />}
          {canReply && <IconButton icon={ArrowTurnBackwardIcon} label="Reply" onClick={onReply} />}
          {onThread && <IconButton icon={BubbleChatIcon} label={thread ? "Open thread" : "Start a thread"} onClick={onThread} />}
          <Menu label="Message" align="end" trigger={<IconButton icon={MoreHorizontalIcon} label="More" />}>
            {mine && (
              <Item icon={PencilEdit02Icon} onSelect={onEdit}>
                Edit
              </Item>
            )}
            {m.text && (
              <Item icon={Copy01Icon} onSelect={onCopy}>
                Copy text
              </Item>
            )}
            {isAdmin && onPin && (
              <Item icon={pinned ? PinOffIcon : PinIcon} onSelect={() => onPin(!pinned)}>
                {pinned ? "Unpin" : "Pin"}
              </Item>
            )}
            {(mine || isAdmin) && (
              <Item icon={Delete02Icon} danger onSelect={onDelete}>
                Delete
              </Item>
            )}
          </Menu>
        </div>
      )}
    </li>
  );
}

/** The bend over a reply's quote, as Discord draws it. */
const QuoteBend = () => <span className="quote-bend" aria-hidden />;
