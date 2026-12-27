// The reader and full-text search share the same downloads. One that failed isn't kept: the next click into the chapter,
// or the next opening of search, asks again. So the reader holds on to the promise it waits for (Docs.tsx Article),
// or each render after a failure would start another request.
import chapters from "virtual:doc-articles";

const loaded = new Map<string, Promise<Record<string, string>>>();

export function readChapter(name: string) {
  let body = loaded.get(name);
  if (!body) {
    body = chapters[name]().then((m) => m.default);
    loaded.set(name, body);
    body.catch(() => loaded.delete(name));
  }
  return body;
}

export const readChapters = () => Promise.allSettled(Object.keys(chapters).map(readChapter));
