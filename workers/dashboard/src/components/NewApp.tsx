// The ways to get a new app: the header's Create (its New app dialog, StartDialog.tsx) and Home's Add menu.
import { Suspense, lazy, useState } from "react";
import { useNavigate } from "react-router";
import { openWhenReady } from "../lib/opening";
import { AGENTS_DOCS } from "../name";
import { useAppFilePicker } from "./DropToInstall";
import { Icon, type IconName } from "./Icon";
import { useForkFlow } from "./ForkFlow";

const CreateAppDialog = lazy(() => import("./CreateAppDialog"));
const StartDialog = lazy(() => import("./StartDialog"));
const AddAppSheet = lazy(() => import("./HomeSheets").then((m) => ({ default: m.AddAppSheet })));

/** Each way, and the dialogs they open: render `dialogs`. */
export function useNewApp() {
  const navigate = useNavigate();
  const file = useAppFilePicker();
  const [sheet, setSheet] = useState<"start" | "create" | "url" | null>(null);
  // Its files offer comes after New app has closed; what goes wrong with them is an alert, as nothing else shows here.
  const fork = useForkFlow({ onError: (e) => window.alert(e instanceof Error ? e.message : String(e)) });
  const close = () => setSheet(null);
  const start = () => setSheet("start");
  const create = () => setSheet("create");
  const fromUrl = () => setSheet("url");
  const withAgents = () => void window.open(AGENTS_DOCS, "_blank", "noopener,noreferrer");
  const actions: { icon: IconName; label: string; onClick: () => void }[] = [
    { icon: "pencil-edit-02", label: "Create app", onClick: create },
    { icon: "link-01", label: "Open by URL", onClick: fromUrl },
    { icon: "file-01", label: "App file", onClick: file.pick },
    { icon: "git-branch", label: "Build with agents", onClick: withAgents },
  ];
  return {
    start,
    create,
    fromUrl,
    fromFile: file.pick,
    withAgents,
    actions,
    dialogs: (
      <>
        {file.input}
        {fork.dialog}
        <Suspense>
          {sheet === "start" && (
            <StartDialog
              onClose={close}
              onScratch={create}
              onAssistant={() => navigate("/dev/chat")}
              onCopy={async (app) => {
                // The one fork flow: its confirm, the fork, then the offer of the person's files (ForkFlow.tsx).
                const made = await fork.start(app);
                if (made) openWhenReady(made.id, () => navigate(`/apps/${made.id}`));
                return !!made;
              }}
              more={actions.slice(1)}
            />
          )}
          {sheet === "create" && (
            // A new app is a draft: it opens in Developer, and is on Home once it is added from there.
            <CreateAppDialog
              onClose={close}
              onSubmit={async (name, made) => {
                const { createDevApp } = await import("../lib/dev-apps");
                navigate(`/dev/${(await createDevApp(name, "html", made)).id}`);
              }}
            />
          )}
          {sheet === "url" && (
            <AddAppSheet
              onClose={close}
              onSubmit={async (url) => {
                const { openRemoteApp } = await import("../lib/remote-apps");
                const { id } = await openRemoteApp(url);
                openWhenReady(id, () => navigate(`/apps/${id}`));
              }}
            />
          )}
        </Suspense>
      </>
    ),
  };
}

/** The header's plus, which opens the New app dialog: the first bar at the header's end. */
export function NewAppMenu() {
  const { start, dialogs } = useNewApp();
  return (
    <>
      {/* A plus and the word, as aiellie.apps' New app is (apps/apps/src/apps.tsx): a phone's has the plus alone. */}
      {/* The first bar at the header's end: Create. */}
      <div className="float-bar flex-none h-8 flex items-center gap-0.5 py-0 px-0.5 rounded-full bg-(color:--bar-surface) [box-shadow:var(--bar-shadow)] data-badge:relative data-badge:after:content-[''] data-badge:after:absolute data-badge:after:top-px data-badge:after:right-px data-badge:after:w-2 data-badge:after:h-2 data-badge:after:rounded-[50%] data-badge:after:bg-badge data-badge:after:[box-shadow:0_0_0_2px_var(--bar-surface)] data-badge:after:pointer-events-none float-end ml-auto">
        {/* Create: a plus and the word. */}
        <button type="button" className="bar-button flex items-center gap-1.5 h-7 py-0 pr-3 pl-2 border-none rounded-full bg-transparent text-foreground [font-family:inherit] [font-weight:inherit] [font-style:inherit] leading-[inherit] text-ui [transition:background-color_80ms_ease-out] [&_svg]:flex-none [&_svg]:text-(color:--bar-icon) [&:is(:hover,_[aria-expanded='true'])]:bg-(color:--bar-hover) [&&.bar-button]:active:bg-(color:--bar-press) focus-visible:outline-none focus-visible:[box-shadow:0_0_0_2px_var(--muted)] max-desk:justify-center max-desk:w-7 max-desk:p-0" aria-label="Create" aria-haspopup="dialog" onClick={start}>
          <Icon name="add-01" size={16} />
          <span className="bar-words overflow-hidden text-ellipsis whitespace-nowrap max-desk:hidden">Create</span>
        </button>
      </div>
      {dialogs}
    </>
  );
}
