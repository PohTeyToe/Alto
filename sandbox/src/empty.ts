// Served when this origin has no app stored (no service worker, or an empty
// store). Tells appOS, which then boots the app the long way.
import { allowedParentOrigin } from "./parent";

const parent = allowedParentOrigin();
if (parent) window.parent.postMessage({ type: "appos:empty" }, parent);
else document.getElementById("msg")!.hidden = false;
