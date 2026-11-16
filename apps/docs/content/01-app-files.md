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

Opening the same DID again updates the app and keeps its data. A share link `/a/<did>` with no room finds the app in the appOS cloud or through its DID document's update feed (an `AppOSUpdates` service).

## Files in your app

Every file of an app runs on the app's one origin, so local files share its storage. Keep them apart by the file's id:

```js
import { appos } from "appos-cloud";

const file = await appos.grain();        // { id, kind: "local" | "cloud", primary, room?, title? }
const key = file?.primary ? "notes" : `notes:${file.id}`;
appos.onGrainRemoved((ids) => ids.forEach((id) => localStorage.removeItem(`notes:${id}`)));
await appos.newGrain();                  // a new file of this app, in its own tab
```

- The app's first file is `primary`. It owns what the origin stored before files existed, so apps keep their data.
- A cloud file is a room: open it with `cloud.room(Class, file.room)`. See [Cloud backends](04-cloud.md).
- Deleting an app's last local file erases its origin's storage. Deleting one of several tells the app at its next launch (`onGrainRemoved`), since only it knows where that file's data is.
