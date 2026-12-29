// Search, which ⌘K or Ctrl+K and the button beside All tabs open (Layout.tsx): over the whole window under the tabs, as a phone's menu is
// (NavSidebar.tsx NavMenu), a field across the top, and under it two parts: at the left everything that was found, by kind (apps, those not added yet too, drafts in Dev, Alto's places, guides, agent sessions, folders, and files on this device or any host),
// at the right the one the pointer or the keyboard is on, large (FoundPreview.tsx), which a phone has no room for. Found by name
// (alto-ui/find, as the Files app's search), never by what's in a file, and opened as Home and Alto's menus open it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { FileName } from "../../components/FileName";
import { IconButton } from "../../components/Button";
import { FoundPreview } from "./FoundPreview";
import { Icon } from "../../components/Icon";
import { useIsMobile } from "../../components/Panels";
import { useFiles } from "../../files/listing/use-files";
import { openMore } from "../panels/more";
import { HitIcon, NothingFound, SHOWN, goTo, useFound, useSelection, type Hit, type Where } from "./results";

function useSearch(query: string, done: (to: Where) => void) {
  const [error, setError] = useState<string>();
  const { found, typed, missing, waiting, partly } = useFound(query, useFiles());
  const selection = useSelection(found, "quick-open", done, (e) => setError(e instanceof Error ? e.message : String(e)));
  const open = (h: Hit) => {
    setError(undefined);
    void selection.open(h);
  };

  const notes = [
    found.length > SHOWN && `${found.length - SHOWN} more. Type more of the name to find them.`,
    ...missing,
    error,
  ].map((text, i) => text && <p key={i} className={`m-0 pt-3 px-1 ${i ? "text-danger" : ""}`} role={i ? "alert" : undefined}>{text}</p>);

  const onKeyDown = (e: KeyboardEvent) => {
    // While an input method (Japanese, Chinese…) is choosing a word, its keys are its own: Enter takes the word.
    // An Esc that ends what is being composed must not close Search, either.
    if (e.key === "Escape" && !escapes(e)) e.preventDefault();
    if (composing(e) || (e.key === "Enter" && commitFirst(e))) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      selection.move(e.key);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selection.on) open(selection.on);
    }
  };
  return { ...selection, typed, open, onKeyDown, notes, waiting, partly };
}

/** A row of what was found, under its kind's name where that begins, on a phone as a row of its menu is (NavSidebar.tsx menuLink), else as the sidebar's are. `lit`: the one Enter opens. */
function FoundRow({ search, hit: h, i, lit }: { search: ReturnType<typeof useSearch>; hit: Hit; i: number; lit: boolean }) {
  return (
    <li role="presentation">
      {h.group !== search.shown[i - 1]?.group && <p className="m-0 pt-5 px-1 desk:px-2.5 pb-1 text-(color:--kit-ink-3) text-caption leading-caption">{h.group}</p>}
      <button
        type="button"
        id={`quick-open-${i}`}
        role="option"
        aria-selected={lit}
        aria-busy={search.opening === h.key}
        tabIndex={-1}
        className="flex items-center gap-3 w-full min-h-14 py-0 px-1 border-0 border-b border-b-border rounded-none bg-transparent text-ink-secondary text-[length:18px] leading-6 [font-family:inherit] font-normal text-start outline-none [transition:color_150ms_ease-out] active:text-ink can-hover:aria-selected:text-ink [&_.icon-tile]:rounded-xs desk:min-h-10 desk:px-2.5 desk:border-b-0 desk:rounded-[10px] desk:text-ink desk:text-body desk:leading-body desk:aria-selected:bg-kit-hover"
        // A press keeps the caret in the field, so typing goes on.
        onMouseDown={(e) => e.preventDefault()}
        // Moving the pointer picks, so the row it's on is the one Enter opens; a list scrolled under a still one doesn't.
        onPointerMove={() => search.setPicked(h.key)}
        onClick={() => search.open(h)}
      >
        <HitIcon icon={h.icon} />
        <span className="flex-auto min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
          <FileName name={h.name} ext={h.ext} />
          {h.within && <span className="text-(color:--kit-ink-3)"> in {h.within}</span>}
        </span>
      </button>
    </li>
  );
}

const sides = "pr-[max(16px,var(--safe-right))] pl-[max(16px,var(--safe-left))]";

/** What it covers is inert, and going anywhere puts it away (both Layout.tsx). `onOver`: it is there, or has left. */
export function QuickOpen({ onOver, onClose }: { onOver: (on: boolean) => void; onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const search = useSearch(query, (to) => {
    onClose();
    if ("customize" in to) openMore("customize");
    else goTo(to, navigate);
  });
  const { shown, pick, on, notes } = search;
  const phone = useIsMobile();
  const over = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const had = useRef<Element | null>(null);
  // The field has the keys as it opens, and what had them (`had`) has them again as it closes.
  useLayoutEffect(() => {
    const it = over.current!;
    const from = (had.current ??= document.activeElement);
    field.current!.focus({ preventScroll: true });
    onOver(true);
    return () => {
      onOver(false);
      if ((it.contains(document.activeElement) || document.activeElement === document.body) && from instanceof HTMLElement) requestAnimationFrame(() => document.activeElement === document.body && from.focus({ preventScroll: true }));
    };
  }, [onOver]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog:modal, [role=menu]")) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div ref={over} role="dialog" aria-label="Search" className="quick-open absolute inset-x-0 top-[var(--header-h)] bottom-0 z-40 flex flex-col bg-background text-kit-ink-2 text-ui leading-ui motion-safe:[animation:nav-menu-in_250ms_var(--kit-ease)_both]">
      <div className={`${sides} flex-none flex items-center gap-2 pt-3 pb-2 desk:pb-3 desk:border-b desk:border-b-border`}>
        <label className="flex-1 min-w-0 flex items-center gap-2 h-11 px-4 rounded-full bg-muted text-(color:--kit-ink-3) cursor-text [&>svg]:flex-none">
          <Icon name="search-01" size={16} />
          <input
            ref={field}
            type="text"
            role="combobox"
            className="flex-1 min-w-0 h-full p-0 border-0 rounded-none bg-transparent text-ink text-[length:16px] [font-family:inherit] outline-none placeholder:text-(color:--kit-ink-3)"
            aria-label="Search"
            aria-autocomplete="list"
            aria-controls="quick-open-list"
            aria-expanded={shown.length > 0}
            aria-activedescendant={on ? `quick-open-${pick}` : undefined}
            placeholder="Search apps, files and settings"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              search.setPicked(undefined);
            }}
            onKeyDown={search.onKeyDown}
          />
        </label>
        <IconButton icon="cancel-01" label="Close search" className="flex-none" onClick={onClose} />
      </div>
      {shown.length ? (
        <div className="flex-1 min-h-0 flex">
          <ul
            id="quick-open-list"
            className={`${sides} m-0 pt-0 pb-[calc(16px_+_var(--safe-bottom))] list-none overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] [scroll-padding-block:48px_16px] [--icon:20px] flex-1 min-w-0 desk:flex-none desk:w-[clamp(260px,34%,420px)] desk:pr-2 desk:pl-[max(8px,var(--safe-left))]`}
            role="listbox"
            aria-label="Found"
          >
            {shown.map((h, i) => (
              <FoundRow key={h.key} search={search} hit={h} i={i} lit={h === on} />
            ))}
            <li role="presentation" className="desk:px-1.5">{notes}</li>
          </ul>
          {!phone && on && (
            <div className="flex-1 min-w-0 overflow-y-auto border-l border-l-border p-6 pr-[max(24px,var(--safe-right))]">
              <FoundPreview key={on.key} hit={on} />
            </div>
          )}
        </div>
      ) : (
        <div className={`${sides} py-12 text-center text-pretty [&>p]:m-0`}>
          <NothingFound search={search} />
          {notes}
        </div>
      )}
    </div>
  );
}
