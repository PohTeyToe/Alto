// Welcome to Alto: what a first visit to Home shows before Home, and asks whether to sign in or go on as a guest. The
// build draws it into the page (src/first-home.tsx), in front of the Home that is in it too, and the page's own script
// (src/welcome-page.ts) decides who sees it. None of it is in the shell's scripts.
import { AltoFace } from "./AltoFace";
import { Button, pillButton } from "./Button";
import { Icon, type IconName } from "./Icon";

/** What Alto is, for somebody who never heard of it: what to do here, what is special, and what trying it takes. True for a guest, or it says what needs an account. */
const LINES: { icon: IconName; title: string; text: string }[] = [
  { icon: "computer", title: "A desktop in your browser", text: "Draw on a whiteboard, put up sticky notes, or open an app somebody sent you." },
  { icon: "file-01", title: "Every app is a file", text: "Send an app the way you send a photo. It opens like a website, with nothing to install." },
  { icon: "user", title: "No account needed to try it", text: "What you make stays in this browser. Sign in to keep it in your account and share it." },
];
/** The video, `src` and its `poster` both files of this site: without one there is no room for it. Only the picture loads before the press. */
const video = undefined as { src: string; poster: string; length: string } | undefined;

const pill = "[&.button]:min-h-10 [&.button]:px-5 [&.button]:text-body max-sm:[&.button]:min-h-11";

export function Welcome() {
  return (
    <dialog
      id="welcome"
      aria-labelledby="welcome-title"
      className="fixed inset-0 w-full h-dvh max-w-none max-h-none m-0 border-0 p-0 overflow-y-auto [overscroll-behavior:contain] bg-background text-foreground open:flex flex-col"
    >
      {/* The margins center it, and a page longer than the window scrolls from its top. */}
      <div className="m-auto max-sm:mb-0 max-sm:grow w-full max-w-110 flex flex-col px-6 pt-[calc(40px_+_env(safe-area-inset-top))] pb-[calc(24px_+_env(safe-area-inset-bottom))]">
        <div className="max-sm:my-auto">
          <AltoFace size={48} />
          <h1 id="welcome-title" tabIndex={-1} autoFocus className="mt-5 mx-0 mb-0 text-[length:28px] leading-[34px] font-medium outline-none">
            Welcome to Alto
          </h1>
          {video && (
            <button type="button" data-video={video.src} aria-label={`Play the video about Alto, ${video.length}`} className="relative block w-full h-auto mt-6 p-0 border-0 rounded-lg overflow-hidden aspect-[16/9] bg-muted outline outline-tile-edge focus-visible:[outline:2px_solid_var(--fg)] focus-visible:outline-offset-2">
              <img src={video.poster} alt="" className="block w-full h-full object-cover" />
              <span className="absolute inset-0 m-auto size-14 grid place-items-center rounded-full bg-kit-surface text-kit-ink shadow-kit-pill">
                <Icon name="play" size={22} />
              </span>
              <span className="absolute right-2.5 bottom-2.5 px-2 rounded-full bg-kit-surface text-kit-ink text-caption leading-[20px] tabular-nums">{video.length}</span>
            </button>
          )}
          <ul className="list-none mt-7 mx-0 mb-0 p-0 grid gap-5">
            {LINES.map(({ icon, title, text }) => (
              <li key={title} className="flex gap-3.5">
                <span className="flex-none mt-px text-ink-secondary">
                  <Icon name={icon} size={20} />
                </span>
                <span className="text-body leading-body text-pretty">
                  <strong className="block font-medium">{title}</strong>
                  <span className="text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-9 flex flex-wrap gap-2.5 max-sm:flex-col">
          {/* A link, so it works before any script and without one. */}
          <a href="/api/auth/login?return=%2F" data-sign-in className={`${pillButton} no-underline aria-busy:opacity-50 ${pill}`}>
            Sign in with Alto Cloud
          </a>
          <Button outlined data-guest className={pill}>
            Continue as guest
          </Button>
        </div>
      </div>
    </dialog>
  );
}
