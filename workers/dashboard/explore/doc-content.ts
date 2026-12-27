// The reader and full-text search share the same downloads. A stable promise also lets React
// retry an interrupted render without starting a second request.
import chapters from "virtual:doc-articles";

const loaded = new Map<string, Promise<Record<string, string>>>();

export function readChapter(name: string) {
  let body = loaded.get(name);
  if (!body) {
    body = chapters[name]().then((m) => m.default);
    loaded.set(name, body);
  }
  return body;
}

export const readChapters = () => Promise.allSettled(Object.keys(chapters).map(readChapter));
