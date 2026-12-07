// A test run's ports, from one base, so runs side by side (other worktrees, other agents, the dev servers of a main
// checkout) never share a server: the first base from a suite's default up, in steps of 100, whose ports are all free.
// The run holds the base's lock port while it lasts, so a run that starts next to it moves on to the next base. The
// e2e suite (playwright.config.ts, its ports below) and the cloud suites (tests/cloud/ports.ts) both take theirs so.
import { connect, createServer, type Server } from "node:net";

/**
 * The e2e suite's ports from its base (default 10031): the dashboard, the sandbox, the PWA preview, the remote apps'
 * server, the range-loaded bundles' static host.
 */
export const E2E_PORT_BASE = 10031;
export function e2ePortsFor(base: number) {
  return { dashboard: base, sandbox: base + 1, lock: base + 4, preview: base + 60, remote: base + 162, range: base + 163 };
}

const held: Server[] = [];

/**
 * The first base from `from` up whose ports (`portsOf`, with a `lock`) are all free; this process holds its lock port.
 * `pin` says how to name the ports instead, for when none is free.
 */
export async function reservePortBase(from: number, portsOf: (base: number) => { lock: number } & Record<string, number>, pin: string): Promise<number> {
  for (let base = from; base < from + 2000; base += 100) {
    const { lock, ...rest } = portsOf(base);
    const server = await listen(lock);
    if (!server) continue;
    const free = await Promise.all(Object.values(rest).map(isFree));
    if (free.every(Boolean)) {
      held.push(server.unref());
      return base;
    }
    server.close();
  }
  throw new Error(`No free ports from ${from} up. ${pin}`);
}

function listen(port: number): Promise<Server | undefined> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(undefined));
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

/** Bindable, and nothing answers on it over IPv4 or IPv6 (localhost may be either). */
export async function isFree(port: number) {
  const server = await listen(port);
  if (!server) return false;
  await new Promise((resolve) => server.close(resolve));
  return !(await answers(port, "127.0.0.1")) && !(await answers(port, "::1"));
}

function answers(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}
