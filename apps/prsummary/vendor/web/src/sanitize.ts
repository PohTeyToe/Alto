/**
 * The one sanitizer for every bit of HTML the page shows: the PR body GitHub rendered, and the summary, which a model
 * wrote from untrusted PR content. Pure (takes the DOMPurify instance), so Node can test it.
 *
 * - No style attributes or tags, and no class or id (the app's own utility classes could position it): an injected
 *   page can't overlay the app or hide text. The .md styles in index.css need neither.
 * - Images and media only from GitHub (where PR attachments and camo-proxied images live) or data: images. Anything
 *   else is dropped, so a summary can't make the viewer's browser call another host with what it read.
 * - Links open in a new tab, without the opener.
 */
import type { DOMPurify } from "dompurify";

/** Where GitHub keeps what PR bodies show: attachments, camo (its image proxy, signed URLs only), avatars. */
const MEDIA_HOSTS = new Set(["camo.githubusercontent.com", "private-user-images.githubusercontent.com", "user-images.githubusercontent.com", "avatars.githubusercontent.com"]);
const MEDIA_TAGS = new Set(["IMG", "VIDEO", "AUDIO", "SOURCE", "TRACK", "PICTURE"]);

/** Whether an image or media src may load: https from GitHub's media hosts, or a data: image. */
export function allowedMedia(src: string | null): boolean {
  if (!src) return false;
  const s = src.trim();
  if (/^data:image\/(png|gif|jpeg|webp);/i.test(s)) return true;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  return MEDIA_HOSTS.has(u.hostname) || (u.hostname === "github.com" && u.pathname.startsWith("/user-attachments/"));
}

export function sanitizer(purify: DOMPurify): (html: string) => string {
  purify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && node.getAttribute("href")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
    if (MEDIA_TAGS.has(node.tagName) && node.hasAttribute("src") && !allowedMedia(node.getAttribute("src"))) node.remove();
  });
  return (html) =>
    purify.sanitize(html, {
      FORBID_TAGS: ["style", "form", "button", "textarea", "select", "svg", "math"],
      FORBID_ATTR: ["style", "srcset", "poster", "background", "class", "id"],
      ADD_ATTR: ["target"],
    });
}
