// The reader and full-text search share the same downloads. One that failed isn't kept: the next click into the chapter,
// or the next opening of search, asks again. So the reader holds on to the promise it waits for (Explore.tsx Reader),
// or each render after a failure would start another request.
import { useEffect, useState } from "react";
import chapters from "virtual:doc-articles";

// Nested Suspense boundaries in the shell can delay a ready article by 300 ms. Show it as soon as
// the request completes, unless the reader has moved on. A failure still goes to the nearest error boundary.
export function useDownload<T>(pending: Promise<T>) {
  const [result, setResult] = useState<{ pending: Promise<T> } & ({ value: T } | { error: unknown })>();
  useEffect(() => {
    let current = true;
    pending.then(
      (value) => { if (current) setResult({ pending, value }); },
      (error) => { if (current) setResult({ pending, error }); },
    );
    return () => { current = false; };
  }, [pending]);
  if (result?.pending !== pending) return;
  if ("error" in result) throw result.error;
  return result.value;
}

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
