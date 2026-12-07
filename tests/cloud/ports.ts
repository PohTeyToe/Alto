// The cloud suites' ports (playwright.cloud.config.ts), all from one base so
// runs side by side (other worktrees, other agents) never share a server:
//   base       the dashboard
//   base + 1   the sandbox and the cloud (one wrangler process; apps on <key>.localhost)
//   base + 2   the dashboard's wrangler inspector
//   base + 3   the sandbox's wrangler inspector
//   base + 4   held by the run while it lasts, so two runs never take one base
//   base + 54  mock accounts (mock-accounts.ts)
// APPOS_TEST_PORT_BASE sets the base. The default, 10071, gives the usual
// 10071, 10072 and 10125.
import { reservePortBase as reserve } from "../ports.ts";

export { isFree } from "../ports.ts";

export const DEFAULT_PORT_BASE = 10071;

export function portsFor(base: number) {
  return { dashboard: base, sandbox: base + 1, dashboardInspector: base + 2, sandboxInspector: base + 3, lock: base + 4, accounts: base + 54 };
}

/** This run's ports. The config sets APPOS_TEST_PORT_BASE before it starts the servers and the test workers. */
export const ports = portsFor(Number(process.env.APPOS_TEST_PORT_BASE || DEFAULT_PORT_BASE));
export const DASHBOARD = `http://localhost:${ports.dashboard}`;
export const MOCK = `http://localhost:${ports.accounts}`;

/**
 * For a run that names no base: the first one from the default up, in steps
 * of 100, whose ports are all free (tests/ports.ts). This process holds its
 * lock port until it exits, so a run that starts next to this one moves on to
 * the next base.
 */
export const reservePortBase = () =>
  reserve(DEFAULT_PORT_BASE, portsFor, "Set APPOS_TEST_PORT_BASE to a base whose ports are free (base to base + 4, and base + 54).");
