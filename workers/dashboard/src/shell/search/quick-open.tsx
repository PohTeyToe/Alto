// Search, which ⌘K or Ctrl+K and its button open (layout.tsx; beside All tabs, or while the top bar is put away beside Forward): a dialog drawn as the kit's Command
// (packages/ui/src/kit/command.css), which is Agentbase's, over the page out of focus: a field across the top, and under it two parts: at the left everything that was found, by kind (apps, those not added yet too, drafts in Dev, Alto's places, guides, agent sessions, folders, and files on this device or any host),
// at the right the one the pointer or the keyboard is on, large (found-preview.tsx), which a phone has no room for. Found by name
// (alto-ui/find, as the Files app's search), never by what's in a file, and opened as Home and Alto's menus open it.
import { useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { commitFirst, composing, escapes } from "alto-ui/keys";
import { FileName } from "../../components/file-name";
import { IconButton } from "../../components/button";
import { Dialog } from "../../components/dialog";
import { FoundPreview } from "./found-preview";
import { Icon } from "../../components/icon";
import { useIsMobile } from "../../components/panels";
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
    // An Esc that ends what is being composed must not close the dialog, either.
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

/** A row of what was found, under its kind's name where that begins, drawn as the sidebar's are and taller for a finger. `lit`: the one Enter opens. */
function FoundRow({ search, hit: h, i, lit }: { search: ReturnType<typeof useSearch>; hit: Hit; i: number; lit: boolean }) {
  return (
    <li role="presentation">
      {h.group !== search.shown[i - 1]?.group && <p className="m-0 pt-2 px-2 pb-1 text-kit-ink-2 [font:11px/16px_var(--font-mono)]">{h.group}</p>}
      <button
        type="button"
        id={`quick-open-${i}`}
        role="option"
        aria-selected={lit}
        aria-busy={search.opening === h.key}
        tabIndex={-1}
        className="flex items-center gap-2 w-full min-h-11 desk:min-h-[31px] py-0 px-2 border-0 rounded-[14px] bg-transparent text-ink text-body leading-body desk:text-ui desk:leading-ui [font-family:inherit] font-normal text-start outline-none aria-selected:bg-kit-hover [&_.icon-tile]:rounded-xs [&_svg]:text-kit-ink-2"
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

/** Going anywhere puts it away (layout.tsx). */
export function QuickOpen({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const search = useSearch(query, (to) => {
    // Closed first: while it is open nothing else on the page can have the keys.
    dialog.current?.close();
    if ("customize" in to) openMore("customize");
    else goTo(to, navigate);
  });
  const { shown, pick, on, notes } = search;
  const phone = useIsMobile();

  return (
    // It keeps its height, so nothing moves as the list gets shorter; a phone's, the list alone, is as high as what is found, and gives way to the keyboard.
    <Dialog
      ref={dialog}
      onClose={onClose}
      dismissOnBackdrop
      aria-label="Search"
      className="quick-open open:flex flex-col [--found-line:color-mix(in_srgb,var(--fg)_7%,transparent)] [--dialog-width:768px] [--from-top:max(calc(var(--safe-top)_+_16px),calc(var(--vv-height,100dvh)_*_0.14))] [&.dialog]:p-0 [&.dialog]:mt-[var(--from-top)] [&.dialog]:mx-auto [&.dialog]:mb-auto desk:[&.dialog]:h-[492px] [&.dialog]:max-h-[min(492px,calc(var(--vv-height,100dvh)_-_var(--from-top)_-_16px_-_var(--safe-bottom)))] overflow-hidden text-kit-ink-2 [&.dialog]:text-ui [&.dialog]:leading-ui [&.quick-open]:backdrop:bg-[#0000004d] [&.quick-open]:backdrop:[backdrop-filter:blur(8px)]"
    >
      <div className="flex-none flex items-center gap-2 h-11 pr-1 desk:pr-3.5 border-b border-b-(--found-line)">
        <label className="flex-1 min-w-0 flex items-center gap-2.5 h-full pl-3.5 cursor-text [&>svg]:flex-none">
          <Icon name="search-01" size={14} />
          <input
            type="text"
            role="combobox"
            className="flex-1 min-w-0 h-full p-0 border-0 rounded-none bg-transparent text-ink text-[length:13.5px] pointer-coarse:text-[length:16px] [font-family:inherit] outline-none placeholder:text-kit-ink-2"
            aria-label="Search"
            aria-autocomplete="list"
            aria-controls="quick-open-list"
            aria-expanded={shown.length > 0}
            aria-activedescendant={on ? `quick-open-${pick}` : undefined}
            placeholder="Search apps, files and settings"
            autoFocus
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
        {phone ? (
          <IconButton icon="cancel-01" label="Close search" className="flex-none outline-none! focus-visible:bg-kit-hover" onClick={() => dialog.current?.close()} />
        ) : (
          <button type="button" aria-label="Close search" className="flex-none h-5 px-1.5 border-0 rounded-[4px] bg-kit-track text-kit-ink-2 [font:11px/16px_var(--font-mono)] cursor-pointer outline-none! focus-visible:text-ink can-hover:hover:text-ink" onClick={() => dialog.current?.close()}>
            esc
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col desk:flex-none desk:w-80">
          {shown.length ? (
            <ul
              id="quick-open-list"
              className="flex-1 min-h-0 m-0 p-1.5 list-none overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin] [scroll-padding-block:34px_6px] [--icon:16px]"
              role="listbox"
              aria-label="Found"
            >
              {shown.map((h, i) => (
                <FoundRow key={h.key} search={search} hit={h} i={i} lit={h === on} />
              ))}
              <li role="presentation" className="px-1">{notes}</li>
            </ul>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto grid place-content-center px-4 py-7 text-center text-balance [&_p]:m-0">
              <NothingFound search={search} />
              {notes}
            </div>
          )}
        </div>
        {!phone && (
          <div className="flex-1 min-w-0 flex flex-col border-l border-l-(--found-line)">
            {on ? <FoundPreview key={on.key} hit={on} /> : !search.waiting && <p className="m-auto">Nothing to preview</p>}
          </div>
        )}
      </div>
    </Dialog>
  );
}
