// The ways to get a new app: the header's plus, Home's gooey plus and its Add menu.
import { Suspense, lazy, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { openWhenReady } from "../lib/opening";
import { AGENTS_DOCS } from "../name";
import { IconButton } from "./Button";
import { useAppFilePicker } from "./DropToInstall";
import type { IconName } from "./Icon";
import { Menu, MenuItem, MenuSeparator } from "./Menu";
import { localUrl, keepLocalUrl } from "../lib/local-url";
import { localId } from "../lib/tab-ids";

const CreateAppDialog = lazy(() => import("./CreateAppDialog"));
const AddAppSheet = lazy(() => import("./HomeSheets").then((m) => ({ default: m.AddAppSheet })));

/** Each way, and the dialogs they open: render `dialogs`. */
export function useNewApp() {
  const navigate = useNavigate();
  const file = useAppFilePicker();
  const [sheet, setSheet] = useState<"create" | "url" | "local" | null>(null);
  const close = () => setSheet(null);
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
    create,
    fromUrl,
    fromFile: file.pick,
    withAgents,
    local,
    actions,
    dialogs: (
      <>
        {file.input}
        <Suspense>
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

/** The header's plus, with them in its menu, and Open a local page. */
export function NewAppMenu() {
  const { actions, local, dialogs } = useNewApp();
  const plus = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="float-bar float-end">
        <IconButton ref={plus} label="New app" tip="New app" icon="add-01" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} />
      </div>
      {open && (
        <Menu label="New app" anchor={plus.current} align="end" className="header-menu" onClose={() => setOpen(false)}>
          {actions.map((a) => (
            <MenuItem key={a.label} icon={a.icon} onClick={a.onClick}>
              {a.label}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem icon="computer" onClick={local}>
            Open a local page…
          </MenuItem>
        </Menu>
      )}
      {dialogs}
    </>
  );
}
