// The conversations with Alto's earlier chat, on this device in a database of their own, as dev apps are (dev-store.ts):
// each under its first question, with what was said. Nothing adds to them any more: the Chat app shows, moves and deletes
// them (old-chats.ts).
//
// They were kept before Alto wrote down whose they are, so each is somebody's (`of`) only once that is known (bindChats),
// and is read, counted and deleted for that account alone. Nothing here deletes one but its person: this may be the only copy.
import { committed, connection, done, req } from "./db.ts";
import { nameFor } from "./storage-move";

/**
 * What was said, as assistant-ui wrote it down: the fields that are read. A stored one has more, and parts of other types,
 * which go along to the account as they are.
 */
export interface OldMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: readonly (TextPart | { type: "tool-call"; toolName: string; args?: Record<string, unknown>; result?: unknown; isError?: boolean })[];
  /** What went with a question. */
  attachments?: readonly { name: string; content?: readonly (TextPart | { type: "image"; image: string })[] }[];
}
type TextPart = { type: "text"; text: string };
/** A message, and the one it answers. */
export type ChatMessage = { message: OldMessage; parentId: string | null };

export interface Chat {
  id: string;
  /** Its first question, once asked. */
  title?: string;
  /** What assistant-ui kept on the thread: the dev app it is about (`app`). */
  custom?: Record<string, unknown>;
  /** When it was last added to. */
  at: number;
  messages: ChatMessage[];
  /** The account it belongs to. None: not known yet. */
  of?: string;
  /** While that isn't known, the accounts that said it isn't theirs. */
  not?: string[];
}

const STORE = "chats";
const db = connection(() => {
  const open = indexedDB.open(nameFor("alto-chats"), 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id" });
  return open;
});
const store = async (mode: IDBTransactionMode) => (await db.transaction(STORE, mode)).objectStore(STORE);

/** Every conversation here, whoever's: only to find out whose they are. Nothing of one is shown or told by it. */
export const allChats = async (): Promise<Chat[]> => (await req((await store("readonly")).getAll())) as Chat[];
/** The conversations of `user`, the one added to last first. */
export const listChats = async (user: string): Promise<Chat[]> => (await allChats()).filter((c) => c.of === user).sort((a, b) => b.at - a.at);
export async function getChat(id: string, user: string): Promise<Chat | undefined> {
  const chat = (await req((await store("readonly")).get(id))) as Chat | undefined;
  return chat?.of === user ? chat : undefined;
}

/** Those that are nobody's yet are `user`'s from now, or (`not`) aren't. One that got its account meanwhile, in another tab, keeps it. */
export async function bindChats(user: string, not = false): Promise<void> {
  const chats = await store("readwrite");
  for (const c of (await req(chats.getAll())) as Chat[]) if (!c.of && !c.not?.includes(user)) chats.put(not ? { ...c, not: [...(c.not ?? []), user] } : { ...c, of: user, not: undefined });
  await done(chats.transaction);
}

/** Deletes `user`'s conversation `id`, only if nothing was added to it since `at`. */
export async function deleteChat(id: string, at: number, user: string): Promise<void> {
  const chats = await store("readwrite");
  const kept = (await req(chats.get(id))) as Chat | undefined;
  if (kept?.at !== at || kept.of !== user) return;
  await committed(chats.delete(id));
}
