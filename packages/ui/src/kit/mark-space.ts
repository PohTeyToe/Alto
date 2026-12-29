// The shell an app is in may draw a mark of its own over the start of the app's top row, and says how wide (alto.markSpace()):
// the page of an app open by itself has its menu there (workers/dashboard/src/mini/main.tsx Mark). The kit's top rows keep clear of it by --mark-space: the bar (kit.css) and the
// first head of Panels (panels.css). Read once, as the page starts; without a shell, or in Alto's window, it is nothing.
// Bar and Panels bring this with them. An app that still draws the bar by its class (Pages) has no component to bring it, so it imports
// "alto-ui/kit/mark-space" itself, once: a bare import in the kit's index would be dropped from an app's build.
import { alto } from "@alto-os/sdk";

if (typeof document !== "undefined") void alto.markSpace().then((px) => px && document.documentElement.style.setProperty("--mark-space", `${px}px`), () => {});
