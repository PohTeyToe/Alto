// A copy of assistant-ui/board packages/cli/src/proc.ts at 10e026ec9bf1b507967eca8213aac2946c161ab6: change it there, then pnpm -C packages/cli sync:board.
/** Small process helpers the CLI's commands share: is a file a program, find one on the PATH, run one, is a pid alive, what started this one. */
import { spawn, spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { basename, delimiter, join } from "node:path";

/** Whether `path` is a file this user may run. */
export const executable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/** `name` in the first folder of `PATH` that has it as a program. */
export function onPath(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  for (const dir of (env.PATH ?? "").split(delimiter)) if (dir && executable(join(dir, name))) return join(dir, name);
  return undefined;
}

export type Ran = { code: number; out: string; err: string };

/** Runs a program to its end with no input, answering its exit code and output (127: it couldn't start). */
export function run(bin: string, args: string[], env: NodeJS.ProcessEnv): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn(bin, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (error) => done({ code: 127, out, err: error.message }));
    child.on("close", (code) => done({ code: code ?? 1, out, err }));
  });
}

/** Whether a process runs with this pid (one of another user's counts: it is there, only not ours to signal). */
export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** The processes above this one, its parent first, each by its program's name; none where ps can't say. */
export function ancestors(): { pid: number; name: string }[] {
  const listed = spawnSync("ps", ["-A", "-o", "pid=,ppid=,comm="], { encoding: "utf8", timeout: 3000, maxBuffer: 8 << 20 }).stdout ?? "";
  const all = new Map([...listed.matchAll(/^\s*(\d+)\s+(\d+)\s+(.*?)\s*$/gm)].map((m) => [Number(m[1]), { parent: Number(m[2]), name: basename(m[3]!) }]));
  const up: { pid: number; name: string }[] = [];
  for (let pid = process.ppid; pid > 1 && up.length < 64; ) {
    const p = all.get(pid);
    if (!p) break;
    up.push({ pid, name: p.name });
    pid = p.parent;
  }
  return up;
}
