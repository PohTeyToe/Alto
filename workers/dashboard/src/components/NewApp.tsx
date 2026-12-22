// The ways to get a new app: the header's Create (its New app dialog, StartDialog.tsx) and Home's Add menu.
import { lazy, useState } from "react";
import { LazyPart } from "./ErrorBoundary";
import { useNavigate, useOutletContext } from "react-router";
import { openWhenReady } from "../lib/opening";
import { AGENTS_DOCS } from "../name";
import { useAccount } from "../lib/cloud";
import { signIn } from "../lib/sign-in";
import { useAppFilePicker } from "./DropToInstall";
import { Icon, type IconName } from "./Icon";
import { useForkFlow } from "./ForkFlow";
import { barButton, barWords, floatBar } from "./looks";

const CreateAppDialog = lazy(() => import("./CreateAppDialog"));
const StartDialog = lazy(() => import("./StartDialog"));
const AddAppSheet = lazy(() => import("./HomeSheets").then((m) => ({ default: m.AddAppSheet })));

/**
 * Each way, and the dialogs they open: render `dialogs`. The shell alone calls it (Layout), as a fork's offer of the
 * person's files comes once its app opens, away from Home; Home has it from there (useAddMenu).
 */
export function useNewApp() {
  const navigate = useNavigate();
  const account = useAccount().status;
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
        <LazyPart>
          {sheet === "start" && (
            <StartDialog
              onClose={close}
              onScratch={create}
              // The assistant's page is a member's: signed out, sign-in comes first and comes back to it.
              onAssistant={() => (account === "signed-out" ? signIn("/dev/chat") : navigate("/dev/chat"))}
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
        </LazyPart>
      </>
    ),
  };
}

/** The shell's useNewApp, for a page in it. */
export const useAddMenu = () => useOutletContext<ReturnType<typeof useNewApp>>();

/** The header's plus, which opens the New app dialog (`start`): the first bar at the header's end, on Home. */
export function NewAppMenu({ start }: { start: () => void }) {
  return (
    // A plus and the word, as aiellie.apps' New app is (apps/apps/src/apps.tsx): a phone's has the plus alone.
    <div className={floatBar}>
      <button type="button" className={barButton} aria-label="Create" aria-haspopup="dialog" onClick={start}>
        <Icon name="add-01" size={16} />
        <span className={barWords}>Create</span>
      </button>
    </div>
  );
}
