import { execFileSync } from "node:child_process";

export function filesAt(ref, paths, maxBuffer) {
  const tree = execFileSync("git", ["ls-tree", "-rz", ref, "--", ...paths], { encoding: "utf8", maxBuffer });
  const files = new Map();
  for (const row of tree.split("\0")) {
    if (!row) continue;
    const tab = row.indexOf("\t");
    files.set(row.slice(tab + 1), row.slice(0, tab).split(" ")[2]);
  }
  return files;
}

// Read the pushed blobs in one process, including when the working tree is ahead of the push.
export function* readSources(files, paths, maxBuffer) {
  const input = paths.map((file) => files.get(file) + "\n").join("");
  const blobs = execFileSync("git", ["cat-file", "--batch"], { input, maxBuffer });
  let offset = 0;
  for (const file of paths) {
    const start = blobs.indexOf(10, offset) + 1;
    const [hash, type, size] = blobs.toString("ascii", offset, start - 1).split(" ");
    if (hash !== files.get(file) || type !== "blob") throw new Error("Cannot read " + file);
    const end = start + Number(size);
    yield [file, blobs.toString("utf8", start, end)];
    offset = end + 1;
  }
}
