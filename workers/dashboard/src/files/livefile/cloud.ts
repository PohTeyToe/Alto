import { FILE_KEY_HEADER } from "./protocol";
import { cloudJson } from "../../platform/cloud/request";

// --- Live files: /f/<id>#k=<key> (src/files/livefile/protocol.ts)
//
// Opening one takes no sign-in: the link is the capability. None is made any more. The key stays on this device and
// in the link's #fragment; requests carry it in a header, never in a URL.

/** A live file's app and build hint (and its text), checked with its key. */
export async function liveFileInfo(id: string, key: string): Promise<{ app: string; hash: string | null; rev: number; data: string }> {
  return cloudJson(`/files/${id}`, { credentials: "omit", headers: { [FILE_KEY_HEADER]: key } });
}
