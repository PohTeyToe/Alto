import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

export const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const sameSecret = (a, b) => typeof a === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Whether a browser can open here: not over SSH, not on a Linux without a display, not when told not to. */
export function canOpenBrowser() {
  if (process.env.ALTO_NO_BROWSER || process.env.SSH_CONNECTION || process.env.SSH_TTY) return false;
  return process.platform !== "linux" || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

export function openInBrowser(link) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  try {
    execFileSync(cmd, [link], { stdio: "ignore" });
  } catch {}
}
