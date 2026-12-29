// The shell an app is in may draw a mark of its own over the start of the app's top row, and says how wide (alto.markSpace()).
// No shell of Alto's does yet: the page of an app open by itself (workers/dashboard/src/mini) is to have its menu there. The kit's top rows keep clear of it by --mark-space: the bar (kit.css) and the
// first head of Panels (panels.css). Read once, as the page starts; without a shell, or in Alto's window, it is nothing.
// Panels brings this with it. An app that draws the bar by its class has no component to bring it, so it imports
// "alto-ui/kit/mark-space" itself, once: a bare import in the kit's index would be dropped from an app's build.
import { alto } from "@alto-os/sdk";

if (typeof document !== "undefined") void alto.markSpace().then((px) => px && document.documentElement.style.setProperty("--mark-space", `${px}px`), () => {});
