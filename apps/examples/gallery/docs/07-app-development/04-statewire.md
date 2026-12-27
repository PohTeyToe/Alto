# Sync a file with Statewire

Give the [Arrivals counter](03-live-files.md) a live total. An editor adds a guest and a viewer sees the new number on another screen without refreshing.

Three pieces work together. SQLite holds the arrivals. The **host** in the LiveWorker keeps the current total and accepts commands. A **transport** connects each page to that host. The page receives the total, so it doesn’t have to download a row for every arrival.

If you downloaded this project, run `npm install` in the unzipped folder and [test two screens](#test-two-screens). To adapt the original counter, start below.

## Start a separate copy

Use a copy of the Arrivals project with its Vite configuration. This version replaces the `/count` endpoint with Statewire. **Use a new app identity and a test file** so you won’t break old clients.

In this project folder, install the dependencies. Use Statewire 0.38 with this version of the Alto SDK.

```sh
npm install react@19 react-dom@19 statewire@0.38.1 @assistant-ui/tap@0.9.29
```

Remove the old `main.js` and `public/counter.js` from your copy. The new worker imports packages. Point `main` in `public/manifest.webmanifest` at the source in the project root. The Alto plugin for Vite will bundle it and update the path in the built manifest. The host provides `cloudflare:workers` at runtime.

```json public/manifest.webmanifest
{
  "name": "Arrivals",
  "description": "Count guests at an event.",
  "version": "1.0.0",
  "start_url": "/",
  "alto": {
    "extension": "arrivals",
    "apis": ["files"],
    "actors": { "Counter": { "main": "counter-worker.js" } }
  }
}
```

## Keep the total in the worker

Save `counter-worker.js` at the project root beside `vite.config.mjs`.

```js counter-worker.js
import { DurableObject } from "cloudflare:workers";
import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile } from "@alto-os/sdk/statewire";
import {
  StatewireReject, useStatewireCommands, useStatewireState,
} from "statewire/host";

const Arrivals = resource(({ sql }) => {
  const count = () => sql.exec("SELECT COUNT(*) AS total FROM arrivals").one().total;
  const [state] = useStatewireState(() => ({ total: count() }));

  const commands = useStatewireCommands({
    add(id) {
      if (!canWrite(this)) {
        throw new StatewireReject("View only", { code: "forbidden" });
      }
      if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) {
        throw new StatewireReject("Invalid arrival ID", { code: "invalid-id" });
      }
      sql.exec("INSERT OR IGNORE INTO arrivals (id) VALUES (?)", id);
      state.total = count();
      return { total: state.total };
    },
  });

  return { state, commands };
});

export class Counter extends DurableObject {
  #handle;

  fetch(request) {
    if (!this.#handle) {
      const sql = this.ctx.storage.sql;
      sql.exec("CREATE TABLE IF NOT EXISTS arrivals (id TEXT PRIMARY KEY)");
      this.#handle = statewireFile(() => Arrivals({ sql }), this.env, sql);
    }
    return this.#handle(request);
  }
}
```

- Build the handler once per LiveWorker instance. After a restart, the first request rebuilds the state from SQLite.
- Use method syntax for `add`. The authenticated caller is available as `this.caller`. An arrow function would lose that context. `canWrite(this)` checks for owner or editor.
- Write the database before changing the shared state. Statewire sends the new total to connected pages. Only put fields in the state that every connected reader may see.

## Subscribe from React

Replace `index.html`. The only thing React needs to start is a place to mount.

```html index.html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>Arrivals</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/main.jsx"></script>
  </body>
</html>
```

Save `main.jsx`. The transport belongs to the worker you opened. Create it once and remount the counter if you change files.

```jsx main.jsx
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { alto } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { useStatewire } from "statewire";

function Counter({ worker }) {
  const [transport] = useState(() => cloudTransport(worker));
  const { state, commands, connection } = useStatewire({ transport });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const canAdd = worker.roles.some(role => role === "owner" || role === "editor");

  async function add() {
    setSending(true);
    setError("");
    try {
      await commands.add(crypto.randomUUID());
    } catch {
      setError("Could not confirm this guest. Check the total before retrying.");
    } finally {
      setSending(false);
    }
  }

  if (connection.status === "stopped") {
    return <p role="alert">Connection stopped. Reopen the file to check access.</p>;
  }

  return (
    <main>
      <h1>Guests <output>{state?.total ?? "…"}</output></h1>
      {canAdd && (
        <button onClick={add} disabled={!state || sending || connection.status !== "connected"}>
          Add guest
        </button>
      )}
      <p role="status">{error || connection.status}</p>
    </main>
  );
}

const root = createRoot(document.getElementById("root"));
async function start() {
  const file = await alto.liveFile();
  const id = file ? file.actor : (await alto.files.open({ kind: "Counter" }))?.ids[0];
  if (!id) return root.render(<p>Open a hosted Arrivals file.</p>);
  const worker = await alto.liveWorkers.open(id);
  root.render(<Counter key={id} worker={worker} />);
}

start().catch(() => root.render(<p>Could not open this file. Check access.</p>));
```

## Test two screens

Run `npm run build`. The bundle at `dist/app.wbn` should contain `backend/Counter.js`. [Sign and install](../06-developer-tools/03-distribute.md#one-file-to-pass-around) this copy. Create a hosted file, then open that same file as a viewer on a second screen.

1. Wait for **connected** on both screens. Press **Add guest** on the first. Both screens should show **1**. Only the first should have the button.
2. Close the viewer, press **Add guest** again, then reopen the viewer. The total should be **2**.
3. Try a second file. Confirm that adding to it leaves the first total untouched.

`cloudTransport` uses a WebSocket when supported and can use HTTP streams on a host without sockets. A screen can show an older value during a reconnect. Show the connection state, and distinguish a pending command from a confirmed change. Closing a tab can lose unsent work.

Next, [give an agent a tool to read this same total](07-mcp.md).
