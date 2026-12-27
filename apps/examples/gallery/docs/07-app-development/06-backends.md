# Choose a backend

A calculator can run entirely on the page. A shared guest list needs a place to keep data and decide who can edit it. Alto supports two kinds of backend code in a bundle. You can use both.

| Need | Use |
| --- | --- |
| Run a calculation in the browser | A page. No backend required. |
| Keep a document, board, database or attachments for one file | A **LiveWorker** for each hosted file, declared in `alto.actors` |
| Answer requests to app paths like `/api/status` | A **server module** declared in `alto.server` |
| Call a provider as the person using the app | Check [connections](09-connections.md) before handling credentials yourself. |

All code in the bundle is readable by anyone who gets it, including the code that runs on a host.

## A LiveWorker belongs to one file

A hosted file gets its own instance of a class exported by your backend module. The module runs in a Workers environment. Use `this.ctx.storage.sql` for persistent records. The JavaScript object can be recreated between requests.

[Build a LiveWorker from scratch](03-live-files.md) or [connect it to Statewire](04-statewire.md). Both examples check the caller on the backend.

- In a request or method, `this.env.alto.caller()` describes the caller the host verified. Check their role before reading or writing, and handle missing or revoked access. A schedule, webhook or public request may have no signed-in user.
- `worker.fetch("/items", options)` on the page calls the worker’s `fetch(request)`. `worker.call("rename", name)` calls an exposed method. Validate arguments, enforce the role and keep internal helper methods private.
- A file’s host may run a newer build than the page. Keep old fields readable and make migrations safe to run twice. A retry can follow a successful write whose response was lost.

### Keep attachments

Use SQLite for metadata. For larger objects, declare `"storage": true` inside `alto` and check that `this.env.alto.blobs` is available. A file can run out of space even when the host supports blobs.

| Worker call | Behavior |
| --- | --- |
| `await blobs.put(key, bytes, { type })` | Write an ArrayBuffer or Uint8Array. Replaces an existing object with the same key. |
| `await blobs.put(key, bytes, { append: true })` | Append the next part to the same key. Each part is at most 1 MiB. |
| `await blobs.get(key)` | Return metadata and a readable `body` stream, or `null`. Handle stream failures too. |
| `await blobs.head(key)` | Read metadata without the body. |
| `await blobs.delete(key)` | Remove that object. |

For a multi-part upload, choose a fresh key. Only point the document at it after the final part succeeds. Keep the old attachment until then, and clean up abandoned uploads. From the page, `await alto.requestStorage(bytes)` can ask the file’s owner for space. Check the result’s `allowed` and `bytes` before continuing.

### Call another file

On a host that provides `this.env.alto.files`, declare `"file-fetch"` in `alto.apis` and use `await this.env.alto.files.fetch(otherId, "/summary")`. The ID must identify another file of **the same app**. The caller needs access there too. A call made with view access cannot gain edit access by passing through a second file.

The target receives a normal `fetch` request. It can inspect `caller().via` and `caller().from.file`. This path can’t call an MCP endpoint or open a socket. Avoid loops and long chains. Cross-file work isn’t a single database transaction.

### Run later or notify someone

On supported hosts, `this.env.alto.schedule(when, data, { key })` arranges an `onSchedule(data)` call. Use a Date or a delay in milliseconds. Reusing the key replaces a pending schedule for this file. Check that the work still makes sense when it runs.

To send a notice, list `"notifications"` in `alto.apis`. Use `await this.env.alto.notify({ title: "Review ready", key: "review" })`. By default it goes to the owner. Reusing a key replaces the previous notice. The person controls device notifications. Keep sensitive details out of the title and body.

## A server module answers routes

For Vite, configure the SDK plugin in `vite.config.mjs`. This example adds a route to a site with no file. For Next.js, [use the adapter](../06-developer-tools/04-nextjs-app.md) instead.

```js vite.config.mjs
import { defineConfig } from "vite";
import { alto } from "@alto-os/sdk/vite";

export default defineConfig({
  plugins: [alto({
    server: { main: "server.js", routes: ["/api/status"] },
  })],
});
```

Put `server.js` beside that configuration.

```js server.js
export default {
  fetch(request) {
    if (request.method !== "GET") {
      return new Response("Use GET", { status: 405 });
    }
    return Response.json({ ready: true });
  },
};
```

In the app, call `fetch("/api/status")`. Check `response.ok` before reading the JSON. Run `vite build` through the project’s build script, then [embed the bundle](../03-embed-an-app.md). You should receive `{ "ready": true }`. A plain Vite development server doesn’t run the bundled handler.

**Check where it runs.** Inside Alto, the route can depend on the cloud and sign-in. On a website using `@alto-os/host` the browser can run the same module in the page. Keep privileged operations and private values on a trusted server. Don’t use a successful local response as proof of identity.

## Outbound requests

Declare backend destinations in `alto.network`. For example, `["api.example.com"]` allows requests to that hostname over HTTPS. Use lowercase hostnames without paths, schemes or ports. Use the final service address. Credentials and custom headers can be dropped across redirects.

Omit `network` when your backend needs no outbound access. `"public"` allows a much broader set of public destinations. A new build that expands access can require the file owner’s approval. Browser requests follow the page’s own origin and CORS rules.

## Configure server secrets

**Experimental.** Publisher-managed settings belong to the app identity on the selected cloud. They may be available to the app’s server and LiveWorkers across many files. A person’s own account connection belongs in a separate [connection or sign-in flow](09-connections.md).

If you manage the signing key, build the app, verify the target identity and prepare a private environment file with one `NAME=value` per line. Keep it outside the build and source control. The following is an **upload**. Substitute the actual paths. `--env` is relative to the project.

```sh
alto secrets . --key "$HOME/.alto-keys/reader.key" --env ../reader.env --cloud https://alto-os.com
```

**Each upload replaces the complete set.** Check every name before running it. Omitting a value removes it. The CLI prints the names it adds, replaces and removes before it uploads, and stops if there’s nothing to send. Use `--clear` in place of `--env` to remove the complete set. Use uppercase names and keep `NEXT_PUBLIC_*` out of the file. The cloud accepts up to 64 values, each up to 8 KiB, with a combined serialized limit of 128 KiB. Use the confirmation’s names and revision to verify the change. Never print the values in a diagnostic route.

## Public requests

A shared file, a webhook, a signed download and **Open to web** give access in different ways.

- **File members.** Prefer [Share](../02-apps-and-files/03-sharing.md) for collaboration. The file’s host checks membership. The worker checks the operation.
- **Webhook.** `await this.env.alto.webhookUrl()` gives a public address for POSTs to `onWebhook(request)`. Verify the sending provider’s signature before acting. A caller knowing the URL isn’t proof.
- **Signed download.** On a supporting host, `this.env.alto.signUrl` can issue a temporary URL for a path. The holder can read it without a user account. Check for the signed request and restrict it to that resource.
- **Open to web.** This is a specialized feature used for Git access. Declare `alto.openWeb` and let the owner decide through `alto.requestOpenWeb()`. An open request can arrive with `caller().web` and no verified member role. Accept only the routes and methods you designed for that access. The owner can close it again in Library.

Do not depend on public requests, scheduled work or external services for the only copy of a person’s data. Offer a way to export it.
