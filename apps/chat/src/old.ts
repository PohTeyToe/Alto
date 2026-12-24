// The conversations of Alto's own chat, from before this app: they are in this browser, in Alto's database. Alto gives
// them to this app alone, once the person pressed (workers/dashboard/src/lib/old-chats.ts). Here they can be read as they
// are, moved into the person's account, each under the id it had, so moving one again adds nothing twice, or deleted.
// This browser's copy of a moved one stays, until the person deletes it.
import type { ThreadMessage } from "@assistant-ui/react";
import { CloudError } from "@alto-os/sdk";
import { MAX_MESSAGE, type Attached, type Made, type Message, type Part } from "../backend/src/chat";
import type { Brought } from "../backend/src/host";
import { cut, cutAll, cutOutput } from "./assistant";
import { attach } from "./files";

/** One as Alto keeps it: each message with the one it follows. */
interface Old {
  id: string;
  title?: string;
  at: number;
  made?: Made;
  messages: { message: ThreadMessage; parentId: string | null }[];
}

/** Asks Alto: this message is Chat's own, not the SDK's. Nothing where no Alto answers, or one from before it. */
function ask<T>(what: { take?: true | string; move?: true; drop?: true | string }, wait = 30_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const end = () => (clearTimeout(late), removeEventListener("message", hear));
    const hear = (e: MessageEvent) => {
      if (e.source !== window.parent || e.data?.type !== "alto:old-chats:reply" || e.data.id !== id) return;
      end();
      if (e.data.error) reject(new CloudError(e.data.error, e.data.message));
      else resolve(e.data as T);
    };
    const late = setTimeout(() => (end(), reject(new Error("Alto didn't answer."))), wait);
    addEventListener("message", hear);
    window.parent.postMessage({ type: "alto:old-chats", id, ...what }, "*");
  });
}

/** How many there are in this browser. */
export const countOld = async (): Promise<number> => (window.parent === window ? 0 : ((await ask<{ count?: number }>({}, 10_000)).count ?? 0));

/** An id as Chat's file takes one. */
const idOf = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || crypto.randomUUID();

/** What moved, and whether all of it did. */
interface Came<T> {
  it: T | undefined;
  whole: boolean;
}

/** A picture or text file that went with a question. One that can't be kept leaves its name. */
async function attached(name: string, part: { type: string; image?: string; text?: string }): Promise<Attached | undefined> {
  if (part.type === "text" && part.text) return { name, type: "text", data: part.text };
  if (part.type !== "image" || !part.image?.startsWith("data:")) return undefined;
  try {
    return await attach(new File([await (await fetch(part.image)).blob()], name, { type: /^data:([^;,]+)/.exec(part.image)![1] }));
  } catch {
    return { name, type: "text", data: LOST };
  }
}

/** The conversation's messages as it stood last: an answer written again, or a question asked otherwise, leaves the older one out. */
function line({ messages }: Old): ThreadMessage[] {
  const by = new Map(messages.map((m) => [m.message.id, m]));
  const last: ThreadMessage[] = [];
  for (let m: Old["messages"][number] | undefined = messages[messages.length - 1]; m; m = m.parentId ? by.get(m.parentId) : undefined) {
    by.delete(m.message.id);
    last.unshift(m.message);
  }
  return last;
}

/** The longest text of one message that goes along. */
const MAX_WORDS = MAX_MESSAGE / 4;
const LOST = "[This picture couldn't be moved here.]";

async function messageOf(m: ThreadMessage): Promise<Came<Message>> {
  const id = idOf(m.id);
  if (m.role === "user") {
    const text = m.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
    const files: Attached[] = [];
    for (const a of m.attachments ?? []) for (const p of a.content ?? []) files.push(...[await attached(a.name, p as { type: string })].filter((f) => !!f));
    let whole = text.length <= MAX_WORDS && !files.some((f) => f.data === LOST);
    // What doesn't fit in one message goes from its end.
    while (files.length && JSON.stringify(files).length + text.length > MAX_MESSAGE - 10_000) (files.pop(), (whole = false));
    return { it: text || files.length ? { id, from: "person", text: text.slice(0, MAX_WORDS), ...(files.length && { files }) } : undefined, whole };
  }
  if (m.role !== "assistant") return { it: undefined, whole: true };
  let whole = true;
  const parts = m.content.flatMap((p): Part[] => {
    if (p.type === "text") {
      whole &&= p.text.length <= MAX_WORDS;
      return p.text ? [{ type: "text", text: p.text.slice(0, MAX_WORDS) }] : [];
    }
    if (p.type !== "tool-call") return [];
    const input = cutAll((p.args ?? {}) as Record<string, unknown>);
    return [{ type: "step", name: p.toolName, input, ...(p.isError ? { error: cut(String(p.result)) } : p.result === undefined ? {} : { output: cutOutput(p.result) }) }];
  });
  return { it: parts.length ? { id, from: "assistant", parts } : undefined, whole };
}

/** One as this page shows it. */
export interface OldChat {
  id: string;
  title: string;
  at: number;
}
/** What they are, the newest first: from the person's press. */
export const listOld = async (): Promise<OldChat[]> => (await ask<{ chats: (Omit<OldChat, "title"> & { title?: string })[] }>({ take: true })).chats.map((c) => ({ ...c, title: c.title || "A conversation" }));
/** Deletes one from this browser, or all of them; answers how many are left. */
export const dropOld = async (id: string | true): Promise<number> => (await ask<{ count: number }>({ drop: id })).count;

async function chatOf(id: string, move?: true): Promise<{ head: Brought; messages: Message[]; whole: boolean } | undefined> {
  const { chat } = await ask<{ chat?: Old }>({ take: id, ...(move && { move }) });
  if (!chat) return undefined;
  const came = [];
  for (const m of line(chat)) came.push(await messageOf(m));
  const messages = came.flatMap(({ it }) => (it ? [it] : []));
  const first = messages.find((m) => m.from === "person");
  return { head: { id: idOf(chat.id), title: chat.title || (first?.from === "person" && first.text) || "", at: chat.at, ...(chat.made && { made: chat.made }) }, messages, whole: came.every((c) => c.whole) };
}
/** What was said in one, to read it here. */
export const readOld = async (id: string): Promise<Message[]> => (await chatOf(id))?.messages ?? [];

/** What is sent in one call. */
const BATCH = 700_000;

/**
 * Moves these; `tell` hears how many are done. Throws at the first that can't be moved: those before it are there. `read`:
 * what the account has of one, read back to compare. Answers how many didn't come along whole.
 */
export async function moveOld(ids: string[], to: { bring: (chat: Brought, messages: Message[], last: boolean) => Promise<{ had: boolean }>; read: (chat: string) => Promise<Message[]> }, tell: (done: number) => void): Promise<number> {
  let stay = 0;
  for (const [i, id] of ids.entries()) {
    const old = await chatOf(id, true);
    // Deleted meanwhile.
    if (old) {
      const { head, messages } = old;
      let had = false;
      let some: Message[] = [];
      let size = 0;
      for (const m of messages) {
        const n = JSON.stringify(m).length;
        if (some.length && size + n > BATCH) {
          if ((had = (await to.bring(head, some, false)).had)) break;
          [some, size] = [[], 0];
        }
        some.push(m);
        size += n;
      }
      if (some.length && !had) ({ had } = await to.bring(head, some, true));
      const there = new Map((await to.read(head.id)).map((m) => [m.id, JSON.stringify(m)]));
      // One that was there before may have gone on since; it has each of these.
      const arrived = messages.every((m) => (had ? there.has(m.id) : there.get(m.id) === JSON.stringify(m)));
      // Long steps are cut and big pictures made smaller on the way, so this browser's copy always stays.
      if (!old.whole || !arrived) stay++;
    }
    tell(i + 1);
  }
  return stay;
}
