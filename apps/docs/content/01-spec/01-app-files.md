# App files

An appOS app is a signed Web Bundle (`.swbn`): a static web app packed into one file and signed by its DID. See [Signing and identity](02-signing.md).

## Apps and files

There is no install step. An app is code. What you open and keep are files: each file is one instance of an app, on this device or shared in the cloud. Your Home holds your apps (launchers) and folders.

- **Open** a share link, or a `.swbn` opened with appOS, and it just runs, in a tab. The file goes to Recent on Home.
- **Add to Home** keeps it: the app's launcher goes on Home. Move to folder does the same, into a folder.
- **Drag** a `.swbn` onto appOS to put the app on Home. An unsigned `.wbn` works too: it is signed on this device and becomes an app of your own. From a URL: `/?install=<url-of-bundle>` (the URL must allow cross-origin requests).
- **A launcher** with one file opens it. With none or several, it lists them, with **New**. New makes a cloud file when you are signed in and the app has a backend, else a file on this device. "New" and "Files" are also in the app's menu.
- **Folders**: hold an app over another for a moment to make one, or over a folder to add it. Drag an app out of an open folder to put it back. Click the folder's name to rename it.
- **Delete** a file (in its launcher, or Recent) and its data goes, after a confirm. Remove an app to delete all its files. App code no file and no launcher uses is removed from the device.

Opening the same DID again updates the app and keeps its data. A share link `/a/<did>` with no actor finds the app in the appOS cloud or through its DID document's update feed (an `AppOSUpdates` service).

## Apps from a URL

An app doesn't have to be a bundle. "Open by URL…" in appOS's menu takes the address of a web app whose page links a web app manifest (`<link rel="manifest">` with a `name`). It runs in the same sandbox as any app:

- Its origin is `<label>.apps.auiusercontent.com`, where the label is the hash of its URL (origin and folder path, like `https://example.com/app/`). Its identity is that URL, shown as "Hosted by example.com".
- There is no signature. appOS serves whatever that server serves now. There are no updates to install and nothing to download.
- It is a file like any other: it lands in Recent, and can be added to Home or put in a folder.

What works, and the limits:

- **Files from its server.** Each path on the app's origin is fetched from the same path on its server, through the sandbox's proxy: GET only, https on port 443 to a public host, 10 MB per file, 20 s, redirects only on that server.
- **Web app files only.** HTML, JavaScript, CSS, JSON (manifests too), wasm, images and fonts. Other types (video, audio, plain text, archives, downloads) get 415; serve them from your server's own URL with CORS.
- **Rate limits.** About 120 requests a minute from one visitor to one app server, and 600 a minute to one app server from everyone. Over that, requests get 429 for up to a minute.
- **No cookies.** None are sent to the server, and none it sets are kept. Sign-in that relies on the server's cookies doesn't work.
- **API calls** to relative URLs only work for GET. Call your API at its full `https://` URL, with CORS, for anything else.
- **No appOS cloud backend.** Backends come only with signed bundles.
- Pages that need their own service worker or their own origin's cookies won't work as they do on their own domain.

## Files in your app

Every file of an app runs on the app's one origin, so local files share its storage. Keep them apart by the file's id:

```js
import { appos } from "appos-cloud";

const file = await appos.grain();        // { id, kind: "local" | "cloud", primary, actor?, title? }
const key = file?.primary ? "notes" : `notes:${file.id}`;
appos.onGrainRemoved((ids) => ids.forEach((id) => localStorage.removeItem(`notes:${id}`)));
await appos.newGrain();                  // a new file of this app, in its own tab
```

- The app's first file is `primary`. It owns what the origin stored before files existed, so apps keep their data.
- A cloud file is an actor someone shared: open it with `appos.actors.open(file.actor)`. See [Web actors](08-web-actors.md).
- Deleting an app's last local file erases its origin's storage. Deleting one of several tells the app at its next launch (`onGrainRemoved`), since only it knows where that file's data is.
