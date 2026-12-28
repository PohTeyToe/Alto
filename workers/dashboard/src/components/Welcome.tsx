// Welcome to Alto: the dialog over Home on somebody's first visit, which says what Alto is and asks whether to sign in or
// go on as a guest. The build draws it into the page (src/first-home.tsx) with the Home that is in it too, and the page's
// own script (src/welcome-page.ts) decides who sees it and closes it. None of it is in the shell's scripts.
import { AltoFace } from "./AltoFace";
import { Button, IconButton, pillButton } from "./Button";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";
import { guestDraftsOn } from "../lib/guest";

/** What Alto is, for somebody who never heard of it: what to do here, what is special, and what trying it takes. True for a guest, or it says what needs an account. */
const LINES: { icon: IconName; title: string; text: string }[] = [
  { icon: "computer", title: "A desktop in your browser", text: "Draw on a whiteboard, put up sticky notes, or open an app somebody sent you." },
  { icon: "file-01", title: "Every app is a file", text: "Send an app the way you send a photo. It opens like a website, with nothing to install." },
  { icon: "user", title: "No account needed to try it", text: guestDraftsOn() ? "What you make in Canvas and Stickies is a draft, deleted 24 hours after it was last open. Sign in to keep it." : "Your work stays in this browser, which may clear it. Sign in to keep it and share it." },
];
/** The video, from the bucket alto-downloads (worker.ts siteVideo), and its `poster`, in public/static/. Only the picture loads before the press. */
const video: { src: string; poster: string; length: string } | undefined = { src: "/static/video/welcome-4fb516014492.mp4", poster: "/static/welcome-video-2.jpg", length: "2:54" };

/** On a phone, for a finger. */
const wide = "max-xs:w-full max-xs:[&.button]:min-h-11 max-xs:[&.button]:text-body";

export function Welcome() {
  return (
    <Dialog
      id="welcome"
      aria-labelledby="welcome-title"
      onClose={() => {}}
      // Dimmed as Settings is, so Home shows behind it. Both are there with the page's first picture, so neither comes in.
      className="[--dialog-width:480px] [&.dialog]:backdrop:bg-[#0000004d] [&.dialog]:[animation:none] [&.dialog]:backdrop:[animation:none] max-xs:[&_.dialog-actions]:flex-wrap-reverse"
      actions={
        <>
          <Button outlined type="submit" className={wide}>
            Continue as guest
          </Button>
          {/* A link, so it works before any script and without one. */}
          <a href="/api/auth/login?return=%2F" data-sign-in className={`${pillButton} no-underline aria-busy:opacity-50 ${wide}`}>
            Sign in with Alto Cloud
          </a>
        </>
      }
    >
      <IconButton icon="cancel-01" label="Close" data-close className="[&.icon-button]:absolute top-3 right-3 z-1" />
      {/* The video takes its room: with both, the last line is out of sight on a 720px screen. */}
      {!video && <AltoFace size={40} />}
      <h2 id="welcome-title" tabIndex={-1} autoFocus className={`${video ? "mt-0" : "mt-4"} mx-0 mb-0 text-title-lg leading-[30px] font-medium outline-none`}>
        Welcome to Alto <span className="sidebar-badge ml-1 inline-block align-middle">Developer preview</span>
      </h2>
      {video && (
        <button type="button" data-video={video.src} aria-label={`Play the video about Alto, ${video.length}`} className="relative block w-full h-auto mt-5 p-0 border-0 rounded-lg overflow-hidden aspect-[16/9] bg-muted">
          <img src={video.poster} alt="" className="block w-full h-full object-cover" />
          <span className="absolute inset-0 m-auto size-14 grid place-items-center rounded-full bg-kit-surface text-kit-ink shadow-kit-pill">
            <Icon name="play" size={22} />
          </span>
          <span className="absolute right-2.5 bottom-2.5 px-2 rounded-full bg-kit-surface text-kit-ink text-caption leading-[20px] tabular-nums">{video.length}</span>
        </button>
      )}
      <ul className="list-none mt-5 mx-0 mb-0 p-0 grid gap-4">
        {LINES.map(({ icon, title, text }) => (
          <li key={title} className="flex gap-3.5">
            <span className="flex-none text-ink-secondary">
              <Icon name={icon} size={20} />
            </span>
            <span className="text-pretty">
              <strong className="block font-medium">{title}</strong>
              <span className="text-muted-foreground">{text}</span>
            </span>
          </li>
        ))}
      </ul>
      {/* Every way to sign in leads there while the gate is on (wrangler.alto.jsonc ALTO_DISCORD_GATE): this goes with it. */}
      <p className="mt-5 mx-0 mb-0 text-caption leading-caption text-muted-foreground">Signing in includes joining Alto's Discord.</p>
    </Dialog>
  );
}
