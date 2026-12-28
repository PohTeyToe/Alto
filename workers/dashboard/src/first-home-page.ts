import type { welcomeView, WELCOME_ROOM } from "./components/WelcomeCard";

/**
 * Shows the Home the build drew into the page (scripts/first-home.ts), in this window's look. The page has this function
 * in it as it is written here, so it uses nothing but what it is handed. Only on a first visit: whoever was here before
 * may have arranged their Home, which only this browser knows, and the shell's scripts are here already.
 * `asked`: what Welcome in front of it keeps (welcome-page.ts), which says nothing of Home.
 */
export function showFirst(view: typeof welcomeView, room: typeof WELCOME_ROOM, asked: string): void {
  const pictures = [...document.querySelectorAll<HTMLTemplateElement>("template[data-first]")];
  const root = document.getElementById("root")!;
  try {
    if (Object.keys(localStorage).some((key) => key !== asked && /^alto[:-]/.test(key))) return pictures.forEach((t) => t.remove());
  } catch {
    return;
  }
  const first = document.createElement("div");
  first.id = "first";
  const narrow = matchMedia("(max-width: 760px)");
  const fit = () => {
    const card = first.querySelector<HTMLElement>("[data-welcome]");
    const paper = card?.firstElementChild as HTMLElement | null | undefined;
    if (!card || !paper) return;
    const at = view(card.clientWidth, card.clientHeight, Number(card.dataset.welcome), room);
    Object.assign(paper.style, at.paper);
    Object.assign((paper.firstElementChild as HTMLElement).style, at.board);
  };
  const draw = () => {
    const look = `${narrow.matches ? "phone" : "desk"} ${document.documentElement.dataset.theme}`;
    first.replaceChildren(pictures.find((t) => t.dataset.first === look)!.content.cloneNode(true));
    fit();
  };
  // A press waits for the shell, which opens it (lib/first-picture.ts): what was pressed last shows it meanwhile.
  first.addEventListener("click", (e) => {
    const on = (e.target as Element).closest<HTMLElement>("button, a");
    if (!on || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    first.querySelector("[aria-busy]")?.removeAttribute("aria-busy");
    on.setAttribute("aria-busy", "true");
  });
  root.before(first);
  draw();
  addEventListener("resize", fit);
  narrow.addEventListener("change", draw);
}
