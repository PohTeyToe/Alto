

/** A stored path ("/a%20b/c.js") as it is shown and typed: "a b/c.js". */
export function shown(path: string): string {
  try {
    return decodeURI(path.slice(1));
  } catch {
    return path.slice(1);
  }
}

export const nameOf = (path: string) => shown(path).split("/").pop()!;
