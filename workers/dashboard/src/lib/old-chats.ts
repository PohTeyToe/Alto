// The conversations of Alto's own chat (chats.ts), for the Chat app to show, take into the person's account, or delete.
// They are in the shell's own database in this browser, which no app can read, and no page of Alto's shows them any more, so
// Chat asks for them with a message of its own, alto:old-chats, that the SDK doesn't have: any other app is refused
// (sandbox.ts). All but the first need the person's press on what Chat offers, once a launch (`allowed`).
//
//   {}                        how many there are
//   { take: true }            what they are, the newest first
//   { take: id }              one of them; with `move`, Chat may change the draft it is about from then on
//   { drop: true } or { drop: id }   deletes all or one of them, and says how many are left. Chat drops one it moved only once
//                             the account has it whole (apps/chat/src/old.ts).
import { deleteChat, getChat, listChats, type Chat } from "./chats";
import { CloudError } from "./cloud";
import { getDevApp, letIntoDraft } from "./dev-apps";

/** The Chat app, by its DID. */
const CHAT = "did:web:alto-os.com:apps:chat";
export const mayTakeChats = (did: string) => did === CHAT;

const real = (c: Chat) => c.messages.length > 0;
const count = async () => ({ count: (await listChats()).filter(real).length });

/** Those Chat took to move in this window: their copy here isn't deleted along with it, as a move may cut something. */
const moved = new Set<string>();

export async function oldChatsCall(did: string, { take, drop, move }: Record<string, unknown>, allowed: boolean): Promise<Record<string, unknown>> {
  if (take === undefined && drop === undefined) return count();
  if (!allowed) throw new CloudError("needs-user-gesture", "Conversations are read, moved or deleted only from your press.");
  if (drop !== undefined) {
    if (typeof drop === "string") {
      if (moved.has(drop)) throw new CloudError("keeps-copy", "This browser keeps its copy of a conversation that moved. Close Chat and open it again to delete it.");
      await deleteChat(drop);
    } else if (drop === true) for (const c of await listChats()) await deleteChat(c.id);
    return count();
  }
  if (take === true) {
    const chats = (await listChats()).filter(real).map(({ id, title, at }) => ({ id, title, at }));
    // `ids`: what Chat's builds to 0.0.4 read.
    return { chats, ids: chats.map((c) => c.id).reverse() };
  }
  const chat = typeof take === "string" ? await getChat(take) : undefined;
  if (!chat) return {};
  const draft = typeof chat.custom?.app === "string" ? await getDevApp(chat.custom.app) : undefined;
  if (move === true) moved.add(chat.id);
  if (draft && move === true) await letIntoDraft(draft.id, did);
  return { chat: { id: chat.id, title: chat.title, at: chat.at, messages: chat.messages, ...(draft && { made: { id: draft.id, name: draft.name } }) } };
}
