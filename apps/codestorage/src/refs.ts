// A ref can't sit above or below another (refs/heads/a beside refs/heads/a/b), as git refuses: the store would keep
// both, but a ref under a file is never listed, and every later push to it fails. Both stores (fs.ts, the page's;
// backend/sqlfs.ts, the server's) check each ref file they create here, as it's written, so every write path is
// covered: a push, a commit to a new branch, New branch, a bundle.

/** The repository's git folder in both stores. */
export const GITDIR = "/git";

/** git check-ref-format, for the refs a push or a bundle may write: refs/heads/* and refs/tags/*. */
export function validRef(ref: string): boolean {
  if (!/^refs\/(heads|tags)\/./.test(ref) || ref.length > 255) return false;
  if (/[\x00-\x20\x7f~^:?*[\\]|\.\.|@\{|\/\/|\/\.|\.lock(\/|$)|^\/|\/$|\.$/.test(ref)) return false;
  return ref !== "@";
}

export class RefClash extends Error {
  constructor(readonly ref: string) {
    super(`${ref.replace(/^refs\/(heads|tags)\//, "")} can't be made: a branch or tag sits above or below it (as a/b beside a).`);
  }
}

/** Throws RefClash when a new ref file at `path` would sit above or below another ref, loose or packed. */
export function checkNewRef(path: string, store: { isFile(path: string): boolean; isDir(path: string): boolean; read(path: string): Uint8Array | undefined }): void {
  if (!path.startsWith(`${GITDIR}/refs/`)) return;
  const ref = path.slice(GITDIR.length + 1);
  const packedBytes = store.read(`${GITDIR}/packed-refs`);
  const packed = packedBytes ? new TextDecoder().decode(packedBytes).split("\n").map((l) => l.split(" ")[1] ?? "") : [];
  const parts = ref.split("/");
  for (let i = 3; i < parts.length; i++) {
    const up = parts.slice(0, i).join("/");
    if (store.isFile(`${GITDIR}/${up}`) || packed.includes(up)) throw new RefClash(ref);
  }
  if (store.isDir(path) || packed.some((name) => name.startsWith(`${ref}/`))) throw new RefClash(ref);
}
