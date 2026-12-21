// What a community is, for its host (host.ts) and its page (../../src/main.tsx) alike. Plain, so the page takes it
// without the host's code.

/** The person's role on the file, as Alto grants it: the owner, an editor (a member or an admin), a viewer (a guest). */
export type Role = "owner" | "editor" | "viewer";

/** The community itself: its name (the file's title), what it is about, and the channel new members land in. */
export type Community = { name: string; about: string; welcome: string; at: number };

/** A group of channels in the sidebar, in `pos` order. */
export type Category = { id: string; name: string; pos: number };

/**
 * A channel: `text` holds messages, `forum` holds posts. `category` is null for one above every category. `adminsOnly`:
 * only the owner and admins post in it. `last`: its newest message, for unread (its `n` against the reader's marker).
 */
export type Channel = {
  id: string;
  kind: "text" | "forum";
  name: string;
  topic: string;
  category: string | null;
  pos: number;
  adminsOnly: boolean;
  at: number;
  last?: { id: string; n: number; author: string };
};

/**
 * Someone who is or was on the file: their id, name and picture (Alto's profiles), their role (null once they left or
 * were removed: kept so their messages keep a name), whether they are an admin, and when they joined.
 */
export type Member = { id: string; name?: string; image?: string; role: Role | null; admin: boolean; joinedAt?: number };

/** A message pinned in its channel. */
export type Pin = { channel: string; message: string; by: string; at: number };

/**
 * The page's state. `reads`: read markers by user, then by stream (a channel's id): the `n` of the newest message they
 * have read. Each page receives only its own person's (the host's read filter).
 */
export type State = {
  community: Community;
  categories: Category[];
  channels: Channel[];
  members: Member[];
  pins: Pin[];
  reads: Record<string, Record<string, number>>;
};

/** The words a reply quotes: the start of the message it answers, or that it was deleted. */
export type Quote = { id: string; author: string; authorKind: AuthorKind; text: string; deleted?: true };

export type AuthorKind = "person" | "agent" | "system";

/**
 * One message. `n` orders them (the file's own count). A system message's `text` is what happened ("joined", "left")
 * and its `author` who it happened to. `deleted`: kept as "Message deleted" because a reply quotes it.
 */
export type Message = {
  id: string;
  n: number;
  channel: string;
  authorKind: AuthorKind;
  author: string;
  text: string;
  at: number;
  editedAt?: number;
  replyTo?: string;
  reply?: Quote;
  deleted?: true;
};

/** A stream's document: its newest messages, oldest first, and whether older ones are kept (history reads them). */
export type Stream = { messages: Message[]; more: boolean };

/** The protocol a stream's document is keyed under (by its channel's id): Statewire's default, the page's own. */
export const STREAM_PROTOCOL = "default";

/** How many of a stream's newest messages its document holds, and the most history answers at once. */
export const STREAM_SIZE = 100;

export const LIMITS = { channels: 100, categories: 20, chars: 4000, name: 32, categoryName: 40, communityName: 60, about: 300, topic: 300 } as const;

/** A thing's id, which whoever makes it picks: letters, digits, dashes and underscores. */
export const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** A channel's name as it is kept: lowercase, a dash for each run of spaces, only letters, digits, dashes and underscores. */
export function channelName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
}
