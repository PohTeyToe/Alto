# Updates

appOS keeps apps up to date itself. Any app can take part: it says where its new versions are listed, and appOS checks there. Where a file comes from doesn't matter. An update is installed only if it is signed by a key the app's DID lists and is a higher version.

## Say where updates are

Add `appos.update` to the app's web app manifest:

```json
{
  "name": "Todo",
  "version": "1.1.0",
  "appos": {
    "did": "did:web:simonfarshid.com:apps:todo",
    "update": "https://simonfarshid.com/apps/todo/updates.json"
  }
}
```

- The URL is inside the signed bundle, so nobody else can change it. A newer signed version can move it.
- It must be `https` on port 443, on a public host: no IP addresses, `localhost`, `.local` or other special-use names.
- `version` is required to publish: one to four numbers, like `1.1.0`. See [Signing and identity](02-signing.md).

## updates.json

The update manifest lists versions, as in Chrome's Isolated Web Apps:

```json
{
  "versions": [
    { "version": "1.1.0", "src": "todo-1.1.0.swbn" },
    { "version": "1.0.0", "src": "https://cdn.example.com/todo-1.0.0.swbn" }
  ]
}
```

- appOS picks the highest `version` above the installed one. Entries with a version it can't read are skipped.
- `src` can be relative to the `updates.json` URL. It follows the same URL rules.
- The bundle's own manifest must have the version the entry says, and the bundle must be signed as the same DID.
- Redirects are not followed. `updates.json` can be 256 KB at most, a bundle 32 MB. Requests time out after 10 and 60 seconds.

## Publish an update

```sh
pnpm appos publish examples/todo --key todo.key --out site/apps/todo
# → site/apps/todo/todo-1.1.0.swbn, and site/apps/todo/updates.json lists it
```

`appos publish` signs the folder like `appos sign`, names the file `<name>-<version>.swbn`, and adds it to `updates.json` in the same folder, creating it if needed. It refuses to overwrite a version that's already there unless you pass `--force`. Upload the folder so `appos.update` points at its `updates.json`.

To let share links find the feed, list it in the DID document too:

```json
"service": [{
  "id": "did:web:simonfarshid.com:apps:todo#updates",
  "type": "AppOSUpdates",
  "serviceEndpoint": "https://simonfarshid.com/apps/todo/updates.json"
}]
```

## Trust

An update goes through the same checks as an install, on the app's own origin:

1. Every signature is valid, and the bundle is signed as the app's DID.
2. The DID is resolved again, and a key that signed the update is listed in it. That key is already trusted for this app, or the update is co-signed by one that is.
3. The DID's label is this origin's label.
4. The version is higher than the installed one, and not lower than any that ran.

A bundle signed by a key the app hasn't trusted before is refused. Automatic updates never erase data. To move an app to new keys without a co-signature, install the new version by hand and choose "Replace and erase data".

Fetches go through the app's sandbox origin (`/__appos/fetch-update`), because update hosts rarely send CORS headers. It only answers appOS dashboards and only fetches public `https` URLs.

## When it checks

- When you open the app.
- Every 6 hours while appOS is open.
- When you click "Check for updates" in App info.

If the app is closed, the update is installed right away. If it's open, it keeps running, and the update applies the next time you open it. App info shows "Update ready" until then.

## Settings

Each app has a setting in App info:

- **Automatic**: the default. Updates install as described above.
- **Ask first**: App info shows "Update available" with a button, and the icon gets a dot.
- **Off**: appOS never checks. "Check for updates" still works and only offers what it finds.

If a check or an update fails, the installed version keeps running and its data stays. App info shows "Last check: failed" and why.

## Apps without an update URL

Apps made on this device, dev apps, and apps with no `appos.update` aren't checked. They update when you install or push them again.
