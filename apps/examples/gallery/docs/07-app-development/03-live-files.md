# Save a shared counter in a file

Make a counter for a small event. Two people can count arrivals at different doors. A third person can check the total without changing it.

Each event is a **file**. Each hosted file runs a **LiveWorker**, a small backend with its own SQLite database. This example reads the latest count when you open the file, add a guest or press **Refresh**. To update every screen immediately, see [Sync with Statewire](04-statewire.md).

You can build the bundle without an account. To keep and share an actual counter, you’ll need [a signed-in Alto account](../01-start-here/02-sign-in.md) with a host that runs LiveWorkers. Start with test data.

For the complete version, choose **Download project**, unzip it, run `npm install` in its folder and [build the app](#build-and-try-it). The rest of this guide walks through each file.

## Create the project

With Node.js 22.18 or later, npm and the [Alto CLI](../06-developer-tools/01-cli.md), use an empty working directory.

```sh
mkdir arrivals
cd arrivals
npm init -y
npm install @alto-os/sdk
npm install -D vite@8
npm pkg set scripts.build="vite build"
mkdir public
```

Save `vite.config.mjs`.

```js vite.config.mjs
import { defineConfig } from "vite";
import { alto } from "@alto-os/sdk/vite";

export default defineConfig({ plugins: [alto()] });
```

In `public/manifest.webmanifest`, name the exported class and its file in the bundle. Put the worker in `public` so Vite copies this standalone module unchanged.

```json public/manifest.webmanifest
{
  "name": "Arrivals",
  "description": "Count guests at an event.",
  "version": "1.0.0",
  "start_url": "/",
  "alto": {
    "extension": "arrivals",
    "apis": ["files"],
    "actors": { "Counter": { "main": "counter.js" } }
  }
}
```

## Store one row per arrival

Create `public/counter.js`. The host supplies `cloudflare:workers`. The browser never imports this file.

```js public/counter.js
import { DurableObject } from "cloudflare:workers";

export class Counter extends DurableObject {
  async fetch(request) {
    const role = this.env.alto.caller()?.role;
    const write = role === "owner" || role === "editor";
    if (!write && role !== "viewer") {
      return new Response("No access", { status: 403 });
    }
    if (new URL(request.url).pathname !== "/count") {
      return new Response("Not found", { status: 404 });
    }

    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS arrivals (id TEXT PRIMARY KEY)");

    if (request.method === "POST") {
      if (!write) return new Response("View only", { status: 403 });
      const id = await request.text();
      if (!/^[a-f0-9-]{36}$/.test(id)) {
        return new Response("Invalid arrival ID", { status: 400 });
      }
      sql.exec("INSERT OR IGNORE INTO arrivals (id) VALUES (?)", id);
    } else if (request.method !== "GET") {
      return new Response("Use GET or POST", { status: 405 });
    }

    return Response.json(sql.exec("SELECT COUNT(*) AS total FROM arrivals").one());
  }
}
```

Two things matter here.

- **The host identifies the caller.** The button can be hidden for viewers. The worker must still check each write because roles can change and other clients can call it.
- **Each click gets an ID.** If a response is lost, sending the same ID again leaves the total unchanged. Two doors can add different arrivals at the same time. Neither overwrites the other’s count.

## Open the right file

Save `index.html` in the project root.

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
    <main>
      <h1>Guests <output>…</output></h1>
      <button id="add" hidden>Add guest</button>
      <button id="refresh" disabled>Refresh</button>
      <p role="status">Opening…</p>
    </main>
    <script type="module" src="/main.js"></script>
  </body>
</html>
```

Save `main.js` beside it. Use the current file if the shell gave you one. When there’s no file, ask the person to open or make one. A device-only file has no worker yet. Don’t silently create a second file in its place.

```js main.js
import { alto } from "@alto-os/sdk";

const add = document.querySelector("#add");
const refresh = document.querySelector("#refresh");
const total = document.querySelector("output");
const note = document.querySelector('[role="status"]');

async function start() {
  const file = await alto.liveFile();
  const id = file
    ? file.actor
    : (await alto.files.open({ kind: "Counter" }))?.ids[0];

  if (!id) {
    note.textContent = "Open a hosted Arrivals file to count guests.";
    return;
  }

  const worker = await alto.liveWorkers.open(id);
  const canAdd = worker.roles.some(r => r === "owner" || r === "editor");
  add.hidden = !canAdd;
  let pending;

  async function sync(increment) {
    add.disabled = refresh.disabled = true;
    note.textContent = "Checking…";
    try {
      if (increment) pending ??= crypto.randomUUID();
      const options = increment ? { method: "POST", body: pending } : {};
      const response = await worker.fetch("/count", options);
      if (!response.ok) throw new Error("HTTP " + response.status);
      total.value = String((await response.json()).total);
      if (increment) pending = undefined;
      note.textContent = pending ? "An arrival is unconfirmed." :
        canAdd ? "Up to date as of this check." : "View only.";
    } catch (error) {
      note.textContent = "Could not confirm the count. " + error.message;
    } finally {
      add.textContent = pending ? "Retry last guest" : "Add guest";
      add.disabled = refresh.disabled = false;
    }
  }

  add.onclick = () => sync(true);
  refresh.onclick = () => sync(false);
  await sync(false);
}

start().catch(error => {
  note.textContent = "Could not open the file. " + error.message;
});
```

## Build and try it

```sh
npm run build
alto dev .
```

Check for `dist/app.wbn`. A development link opens a preview without an existing file. The file picker and backend depend on the host. To test as an installed app, stop the preview, [sign a bundle](../06-developer-tools/03-distribute.md#one-file-to-pass-around) with a dedicated key for **Arrivals**, then install it through **New → App file**.

1. Signed in, create a new file on a host in Arrivals. Add two guests. Close and reopen that file. The total should still be **2**.
2. Make a second file. It should start at **0**. Go back to the first one.
3. [Share the first file](../02-apps-and-files/03-sharing.md) with a viewer. They should see **2** and **Refresh**, with no **Add guest** button. After you add one, they can refresh to see **3**.
4. Give them editor access, reopen the file and test additions from both screens. Refresh both. The totals should match.

If you lose the connection after a click, choose **Retry last guest** in the same tab. The pending ID only lives in this page. After a reload, check the count before entering the arrival again. This example keeps every ID for the life of the event. Plan how much history you need before using it at scale.
