// The conversations of Alto's own chat (chats.ts), for the Chat app to show, take into the person's account, or delete.
// They are in the shell's own database in this browser, which no app can read, and no page of Alto's shows them any more, so
// Chat asks for them with a message of its own, alto:old-chats, that the SDK doesn't have: any other app is refused
// (sandbox.ts). All but the first need the person's press on what Chat offers, once a launch (`allowed`).
//
//   {}                        how many there are, and their ids
//   { take: true }            what they are, the newest first
//   { take: id }              one of them, whole; with `move`, Chat may change the draft it is about from then on
//   { drop, asked: true }     deletes one (an id), some (a list) or all of them (true), which the person said in Chat's
//                             own question. Answers how many are left
//   { drop }                  deletes nothing, and answers how many there are: Chat's builds 0.0.5 and 0.0.6 asked for this
//                             by themselves after a move, which cut long steps. A move deletes nothing here
import { deleteChat, getChat, listChats, type Chat } from "./chats";
import { CloudError } from "./cloud";
import { getDevApp, letIntoDraft } from "./dev-apps";

/** The Chat app, by its DID. */
const CHAT = "did:web:alto-os.com:apps:chat";
export const mayTakeChats = (did: string) => did === CHAT;

const real = (c: Chat) => c.messages.length > 0;
const count = async () => {
  const ids = (await listChats()).filter(real).map((c) => c.id);
  return { count: ids.length, ids };
};

export async function oldChatsCall(did: string, { take, drop, asked, move }: Record<string, unknown>, allowed: boolean): Promise<Record<string, unknown>> {
  if (take === undefined && drop === undefined) return count();
  if (!allowed) throw new CloudError("needs-user-gesture", "Conversations are read, moved or deleted only from your press.");
  if (drop !== undefined) {
    if (asked === true) {
      const ids = drop === true ? (await listChats()).map((c) => c.id) : Array.isArray(drop) ? drop : [drop];
      for (const id of ids) if (typeof id === "string") await deleteChat(id);
    }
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
  if (draft && move === true) await letIntoDraft(draft.id, did);
  return { chat: { id: chat.id, title: chat.title, custom: chat.custom, at: chat.at, messages: chat.messages, ...(draft && { made: { id: draft.id, name: draft.name } }) } };
}
