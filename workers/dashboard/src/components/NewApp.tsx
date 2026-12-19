// The ways to get a new app: the header's plus (its New app dialog, StartDialog.tsx) and Home's Add menu.
import { Suspense, lazy, useState } from "react";
import { useNavigate } from "react-router";
import { openWhenReady } from "../lib/opening";
import { AGENTS_DOCS } from "../name";
import { IconButton } from "./Button";
import { useAppFilePicker } from "./DropToInstall";
import type { IconName } from "./Icon";
import { localUrl, keepLocalUrl } from "../lib/local-url";
import { localId } from "../lib/tab-ids";
import { useForkFlow } from "./ForkFlow";

const CreateAppDialog = lazy(() => import("./CreateAppDialog"));
const StartDialog = lazy(() => import("./StartDialog"));
const AddAppSheet = lazy(() => import("./HomeSheets").then((m) => ({ default: m.AddAppSheet })));

/** Each way, and the dialogs they open: render `dialogs`. */
export function useNewApp() {
  const navigate = useNavigate();
  const file = useAppFilePicker();
  const [sheet, setSheet] = useState<"start" | "create" | "url" | "local" | null>(null);
  // Its files offer comes after New app has closed; what goes wrong with them is an alert, as nothing else shows here.
  const fork = useForkFlow({ onError: (e) => window.alert(e instanceof Error ? e.message : String(e)) });
  const close = () => setSheet(null);
  const start = () => setSheet("start");
  const create = () => setSheet("create");
  const fromUrl = () => setSheet("url");
  const local = () => setSheet("local");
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
    local,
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
              more={[...actions.slice(1), { icon: "computer", label: "Local page", onClick: local }]}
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
          {sheet === "local" && (
            <AddAppSheet
              onClose={close}
              copy={LOCAL_COPY}
              onSubmit={async (value) => {
                const page = localUrl(value);
                if ("error" in page) throw new Error(page.error);
                keepLocalUrl(page.url);
                navigate(`/apps/${localId(page.url)}`);
              }}
            />
          )}
        </Suspense>
      </>
    ),
  };
}

const LOCAL_COPY = {
  heading: "Open a local page",
  description:
    "A page served on this computer, such as a dev server, in a tab of its own. It runs in a sandbox, with no access to your apps or files.",
  label: "Local URL",
  placeholder: "http://localhost:5173",
};

/** The header's plus, which opens the New app dialog. */
export function NewAppMenu() {
  const { start, dialogs } = useNewApp();
  return (
    <>
      <div className="float-bar float-end">
        <IconButton label="New app" tip="New app" icon="add-01" aria-haspopup="dialog" onClick={start} />
      </div>
      {dialogs}
    </>
  );
}
