import type { AgentApproval } from "./agents.ts";
import type { Store } from "./store.ts";

export const AUTHORIZE_PATH = "/authorize";
export const DEVICE_PATH = "/device";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function page(status: number, body: string, formTarget?: string): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${formTarget ? ` ${formTarget}` : ""}; frame-ancestors 'none'; base-uri 'none'`,
      "x-frame-options": "DENY",
      // Not no-referrer: under it a browser sends `Origin: null` with the page's own form, and approve refuses that.
      "referrer-policy": "same-origin",
    },
  });
}

const STYLE = `
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #000; color: #ededed; font: 300 15px/1.6 ui-sans-serif, system-ui, -apple-system, sans-serif; }
  main { box-sizing: border-box; width: min(400px, calc(100vw - 32px)); border: 1px solid rgb(255 255 255 / 0.12); border-radius: 4px; padding: 28px; }
  .label { font: 11px ui-monospace, SFMono-Regular, Menlo, monospace; text-transform: uppercase; letter-spacing: 0.06em; color: #929292; margin: 0 0 16px; }
  h1 { font-size: 20px; font-weight: 300; letter-spacing: -0.01em; margin: 0 0 8px; }
  p { color: #b7b7b7; margin: 0 0 20px; overflow: hidden; overflow-wrap: anywhere; }
  .site { color: #ededed; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin-bottom: 8px; }
  b { color: #ededed; font-weight: 400; }
  label { display: block; font-size: 13px; color: #929292; margin-bottom: 6px; }
  input { box-sizing: border-box; width: 100%; height: 44px; background: #0a0a0a; color: #ededed; border: 1px solid rgb(255 255 255 / 0.18); border-radius: 4px; padding: 0 12px; font: inherit; }
  input + label { margin-top: 16px; }
  input:focus-visible, button:focus-visible { outline: 2px solid #ededed; outline-offset: 2px; }
  .row { display: flex; gap: 8px; margin-top: 16px; }
  button { flex: 1; height: 44px; border-radius: 4px; font: inherit; cursor: pointer; transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1); }
  .yes { background: #ededed; color: #000; border: 0; }
  .yes:hover { background: #fff; }
  .no { background: transparent; color: #ededed; border: 1px solid rgb(255 255 255 / 0.18); }
  .no:hover { background: rgb(255 255 255 / 0.06); }
  .error { color: #ff8a8a; margin: 12px 0 0; font-size: 13px; }
`;

function shell(title: string, inner: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>${STYLE}</style></head><body><main>${inner}</main></body></html>`;
}

/**
 * Only the address says who is asking, as any site may call itself Alto: it has a paragraph of its own, which the name
 * can't turn around (bdi) or draw over (stacked accents stay in theirs, as p hides overflow).
 * Deny's form is its own: Enter in the password box presses its form's first submit button, which has to be Approve.
 */
export function approvePage(id: string, client: { name: string; origin: string }, owner: string, error?: string): string {
  return shell(
    "Approve a site · altod",
    `<p class="label">altod / Sign in</p>
    <h1>Run apps on this machine?</h1>
    <p class="site">${escape(client.origin)}</p>
    <p>This site calls itself “<b><bdi>${escape(client.name)}</bdi></b>” and wants to run apps on this machine as <b>${escape(owner)}</b>. Each app's files run walled off from this machine and from each other.</p>
    <form method="post" action="${AUTHORIZE_PATH}">
      <input type="hidden" name="request" value="${escape(id)}">
      <label for="password">The host's password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" autofocus>
      ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ""}
      <div class="row">
        <button class="no" type="submit" form="deny" name="decision" value="deny">Deny</button>
        <button class="yes" type="submit" name="decision" value="approve">Approve</button>
      </div>
    </form>
    <form id="deny" method="post" action="${AUTHORIZE_PATH}"><input type="hidden" name="request" value="${escape(id)}"></form>`,
  );
}

export function approvedPage(agent: string, app: string): string {
  return shell("Approved · altod", `<p class="label">altod / Agents</p><h1>Approved.</h1><p><b>${escape(agent)}</b> can use this app's files on this host. Go back to where it showed the code.</p><p class="site">${escape(app)}</p>`);
}

/**
 * The app's name and the device's are their own words: each quoted, isolated (bdi) and last in its paragraph, so a quote
 * mark in one can't pass what follows it off as this page's. The code and the DID, which say what is asked, have lines of their own.
 */
export function approveAgentPage(w: AgentApproval, agent: string, error?: string): string {
  return shell(
    "Approve an agent · altod",
    `<p class="label">altod / Agents</p>
    <h1>Let an agent use one app's files?</h1>
    <p class="site">${escape(w.code)}</p>
    <p>Only if you started this yourself and it shows this same code. A code someone sent you lets them in. ${w.device ? `Nobody checked what the device calls itself: “<b><bdi>${escape(w.device)}</bdi></b>”` : "The device didn't say what it is."}</p>
    <p class="site">${escape(w.app)}</p>
    <p>This app calls itself “<b><bdi>${escape(w.name)}</bdi></b>”</p>
    <p>The agent can read and change every file of this app on this host as you, also ones made later. That lasts until you end it, in Alto's Manage accounts or with <b>altod revoke</b>, or it goes unused for 30 days.</p>
    <form method="post" action="${DEVICE_PATH}">
      <input type="hidden" name="request" value="${escape(w.link)}">
      <label for="agent">A name for this agent</label>
      <input id="agent" name="agent" value="${escape(agent)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="32">
      <label for="password">The host's password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" autofocus>
      ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ""}
      <div class="row"><button class="yes" type="submit">Approve</button></div>
    </form>`,
  );
}

export function loginPage(to: string, owner: string, error?: string): string {
  return shell(
    "Sign in · altod",
    `<p class="label">altod / Sign in</p>
    <h1>Sign in to this host.</h1>
    <p>As <b>${escape(owner)}</b>, so the apps you open in Alto get their own short tokens from here.</p>
    <form method="post" action="/login">
      <input type="hidden" name="return" value="${escape(to)}">
      <label for="password">The host's password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" autofocus>
      ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ""}
      <div class="row"><button class="yes" type="submit">Sign in</button></div>
    </form>`,
  );
}

export function errorPage(message: string): string {
  return shell("Sign-in stopped · altod", `<p class="label">altod / Sign in</p><h1>Sign-in stopped.</h1><p>${escape(message)}</p>`);
}

export function statusPage(store: Store, origin: string, signedIn: boolean): Response {
  const host = new URL(origin).host;
  const files = store.files().length;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>altod</title><style>
      :root { color-scheme: dark; } body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #000; color: #ededed; font: 300 15px/1.6 ui-sans-serif, system-ui, sans-serif; }
      main { width: min(420px, calc(100vw - 48px)); } .label { font: 11px ui-monospace, Menlo, monospace; text-transform: uppercase; letter-spacing: 0.06em; color: #929292; }
      h1 { font-size: 22px; font-weight: 300; margin: 12px 0; } p { color: #b7b7b7; } code { font-family: ui-monospace, Menlo, monospace; color: #ededed; }
      button { height: 44px; padding: 0 16px; border-radius: 4px; font: inherit; cursor: pointer; background: transparent; color: #ededed; border: 1px solid rgb(255 255 255 / 0.18); }
      button:hover { background: rgb(255 255 255 / 0.06); } button:focus-visible { outline: 2px solid #ededed; outline-offset: 2px; }
    </style></head><body><main><p class="label">altod / ${escape(host)}</p><h1>An Alto host is running here.</h1>
    <p>In Alto, open Manage accounts, choose Add account, then Custom, and type <code>${escape(origin)}</code>. You'll approve it here with this host's password.</p>
    <p>${files} live file${files === 1 ? "" : "s"}.</p>
    ${
      signedIn
        ? `<p>You're signed in on this host's pages, so apps you open in Alto get their tokens from here.</p><form method="post" action="/logout"><button type="submit">Sign out here</button></form>`
        : ""
    }</main></body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
        "cache-control": "no-store",
      },
    },
  );
}
