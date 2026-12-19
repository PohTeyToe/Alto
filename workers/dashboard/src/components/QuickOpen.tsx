// Search (⌘K or Ctrl+K, Layout.tsx), laid out as aiellie.apps' is (apps/apps/src/find.tsx): a field over two parts, at
// the left everything that was found, by kind (apps, drafts in Dev, Alto's places, files on this device or any host),
// at the right the one the pointer or the keyboard is on, larger, with what it is and what Enter does. Found by name
// (alto-ui/find, as the Files app's search), never by what's in a file, and opened as Home and Alto's menus open it.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { findByName } from "alto-ui/find";
import { AppIcon } from "./AppIcon";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";
import { listApps, type AppSummary } from "../lib/apps";
import { useStoreAccess } from "../lib/catalog";
import { listDevApps, promotedApp, type DevAppSummary } from "../lib/dev-store";
import { folderNames, hostLabel, loadFileTree, openApp, openHomeFile, type HomeFile, type HostFolder } from "../lib/files";
import { openWhenReady } from "../lib/opening";
import { openSettings, type SettingsPane } from "../lib/sandbox";
import { SETTINGS_FINDS } from "../lib/settings-panes";
import { BUILTIN_APPS, STORE_ID } from "../lib/tab-ids";
import { PRODUCT_NAME } from "../name";

/** The most it lists: enough to pick from; more of the name finds the rest. */
const SHOWN = 50;

/**
 * Alto's own places: Settings itself (no pane's name says "settings"), its panes and what is in them as its own field
 * finds them (lib/settings-panes.ts), and Dev. What is in a pane is listed only for a name typed, as in Settings.
 */
const PLACES: ({ key: string; name: string; within?: string; meta: string; glyph: IconName } & Where)[] = [
  { key: "settings", name: "Settings", settings: "ai", meta: `${PRODUCT_NAME}'s settings.`, glyph: "settings-01" },
  ...SETTINGS_FINDS.map((f) => ({ key: f.key, name: f.name, within: f.within, settings: f.pane, setting: f.within && f.name, meta: f.within ? `In Settings, under ${f.within}.` : "A part of Settings.", glyph: f.icon })),
  { key: "dev", name: "Dev", path: "/dev", meta: "Where apps are made.", glyph: "source-code" },
];

/** Where a pick goes: a tab (an app's file, or its start page), a page of the shell, or a pane of Settings (with a setting in it in view). */
type Where = { tab: string } | { path: string } | { settings: SettingsPane; setting?: string };

/** Something found: its kind, its name, what it is (for a file, where), what Enter does in a word, and where it goes. */
type Hit = { key: string; group: string; name: string; ext?: string; within?: string; meta: string; does: string; icon: { name: string; icon?: string; appKey: string } | IconName; open: () => Promise<Where> };

/** An app's picture, or for one of Alto's places its icon, in the room the picture would take. */
function HitIcon({ icon, large }: { icon: Hit["icon"]; large?: boolean }) {
  if (typeof icon !== "string") return <AppIcon {...icon} />;
  return (
    <span className="find-glyph">
      <Icon name={icon} size={large ? 28 : 16} />
    </span>
  );
}

export function QuickOpen({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const store = useStoreAccess();
  const [apps, setApps] = useState<AppSummary[] | Error>([]);
  const [drafts, setDrafts] = useState<DevAppSummary[]>([]);
  const [tree, setTree] = useState<{ files: HomeFile[]; folders: HostFolder[] } | Error>();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let stale = false;
    // Apps are on this device and come first; files wait on their hosts, and join the list when they're in.
    listApps().then(
      (a) => !stale && setApps(a),
      (e: unknown) => !stale && setApps(e instanceof Error ? e : new Error(String(e))),
    );
    listDevApps().then((d) => !stale && setDrafts(d), () => {});
    loadFileTree().then(
      (t) => !stale && setTree(t),
      (e: unknown) => !stale && setTree(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      stale = true;
    };
  }, []);

  const loaded = tree && !(tree instanceof Error) ? tree : undefined;
  // Where a file is: its host, then its folders, so two of one name are told apart.
  const place = (f: HomeFile) => [hostLabel(f.host), ...folderNames(loaded?.folders ?? [], f.folder, f.host)].join(" › ");
  const files: Hit[] = (loaded?.files ?? []).map((f) => ({
    key: `file:${f.key}`,
    group: "Files",
    name: f.title,
    ext: f.app.extension,
    meta: `A file in ${f.app.name}, on ${place(f)}.`,
    does: `Open in ${f.app.name}`,
    icon: { name: f.app.name, icon: f.app.icon, appKey: f.app.key },
    open: async () => ({ tab: await openHomeFile(f) }),
  }));
  const typed = query.trim();
  const installed = new Set((apps instanceof Error ? [] : apps).map((a) => a.id));
  const app = { group: "Apps", does: "Open" };
  // By kind, in the order the list has them: files last, as there are the most of them.
  const kinds: Hit[][] = [
    [
      ...(apps instanceof Error ? [] : apps).map((a): Hit => ({ ...app, key: `app:${a.id}`, name: a.name, meta: a.description && a.description !== a.name ? a.description : "An app.", icon: { name: a.name, icon: a.icon, appKey: a.key }, open: async () => ({ tab: await openApp(a.id) }) })),
      // The shell's own App Store (src/store), for the store's members.
      ...(store ? [{ ...app, key: "app:store", name: BUILTIN_APPS.store.name, meta: "An app.", icon: BUILTIN_APPS.store, open: async () => ({ path: `/apps/${STORE_ID}` }) }] : []),
    ],
    // A dev app put on the home screen is that app there (an App hit), not a draft, as Home and Developer count it.
    drafts.filter((d) => !promotedApp(d, installed)).map((d) => ({ key: `draft:${d.id}`, group: "Drafts", name: d.name, meta: "A draft in Dev.", does: "Open in Dev", icon: { name: d.name, icon: d.icon, appKey: d.id }, open: async () => ({ path: `/dev/${d.id}` }) })),
    PLACES.filter((p) => typed || !p.within).map(({ key, name, within, meta, glyph, ...to }) => ({ key: `place:${key}`, group: "Settings", name, within, meta, does: "Open", icon: glyph, open: async () => to })),
    files,
  ];
  // Each kind keeps its own order (Home's for files: the last opened first) until a name is typed, then its best match
  // is first.
  const found = kinds.flatMap((kind) => (typed ? findByName<Hit>(kind, typed, (h) => h.name) : kind));
  const shown = found.slice(0, SHOWN);
  // The pick follows its row as files join the list; the top one until another is picked.
  const pick = Math.max(0, shown.findIndex((h) => h.key === picked));
  const on = shown[pick];

  const open = (h: Hit) => {
    setOpening(h.key);
    setError(undefined);
    h.open().then(
      (to) => {
        dialog.current?.close();
        if ("settings" in to) openSettings(to.settings, to.setting);
        else if ("path" in to) navigate(to.path);
        else openWhenReady(to.tab, () => navigate(`/apps/${to.tab}`));
      },
      (e: unknown) => {
        setOpening(undefined);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };
  const move = (i: number) => {
    setPicked(shown[i]?.key);
    document.getElementById(`quick-open-${i}`)?.scrollIntoView({ block: "nearest" });
  };

  const notes = [
    found.length > SHOWN && `${found.length - SHOWN} more. Type more of the name to find them.`,
    apps instanceof Error && `Couldn't list your apps: ${apps.message}`,
    tree instanceof Error && `Couldn't list your files: ${tree.message}`,
    error,
  ].map((text, i) => text && (
    <p key={i} className={i ? "error find-note" : "find-note"} role={i ? "alert" : undefined}>
      {text}
    </p>
  ));

  return (
    <Dialog ref={dialog} onClose={onClose} dismissOnBackdrop className="find" aria-label="Search">
      <label className="find-field">
        <Icon name="search-01" />
        <input
          type="text"
          role="combobox"
          aria-label="Search"
          aria-autocomplete="list"
          aria-controls="quick-open-list"
          aria-expanded={shown.length > 0}
          aria-activedescendant={on ? `quick-open-${pick}` : undefined}
          placeholder="Search apps, files, drafts and settings"
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(undefined);
          }}
          onKeyDown={(e) => {
            // While an input method (Japanese, Chinese…) is choosing a word, its keys are its own: Enter takes the word.
            // Safari sends that Enter after the word is in, as key code 229.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (shown.length) move((pick + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (on && !opening) open(on);
            }
          }}
        />
        <kbd>esc</kbd>
      </label>
      {!on ? (
        // Files still on their way may yet have the name.
        <div className="find-none">
          {tree && <p>Nothing here is called “{typed}”. Search looks at names, not at what's in files.</p>}
          {notes}
        </div>
      ) : (
        <div className="find-parts">
          <ul id="quick-open-list" className="find-list" role="listbox" aria-label="Found">
            {shown.map((h, i) => (
              <li key={h.key} role="presentation">
                {h.group !== shown[i - 1]?.group && <p className="find-group">{h.group}</p>}
                <button
                  type="button"
                  id={`quick-open-${i}`}
                  role="option"
                  aria-selected={h === on}
                  aria-busy={opening === h.key}
                  tabIndex={-1}
                  // A press keeps the caret in the field, so typing goes on.
                  onMouseDown={(e) => e.preventDefault()}
                  // Moving the pointer picks, so the row it's on is the one Enter opens; a list scrolled under a still one doesn't.
                  onPointerMove={() => i !== pick && setPicked(h.key)}
                  onClick={() => !opening && open(h)}
                >
                  <HitIcon icon={h.icon} />
                  <span>
                    {h.name}
                    {h.ext && <span className="find-ext">.{h.ext}</span>}
                    {h.within && <span className="find-ext"> in {h.within}</span>}
                  </span>
                </button>
              </li>
            ))}
            <li role="presentation">{notes}</li>
          </ul>
          <div className="find-shown" aria-live="polite">
            <div>
              <HitIcon key={on.key} icon={on.icon} large />
              <b>
                {on.name}
                {on.ext && <span className="find-ext">.{on.ext}</span>}
              </b>
              <p>{on.meta}</p>
            </div>
            <p className="find-does">
              <kbd>↵</kbd>
              {on.does}
            </p>
          </div>
        </div>
      )}
    </Dialog>
  );
}
