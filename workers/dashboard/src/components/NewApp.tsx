// The ways to get a new app: the header's plus, Home's gooey plus and its Add menu.
import { Suspense, lazy, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { openWhenReady } from "../lib/opening";
import { AGENTS_DOCS } from "../name";
import { IconButton } from "./Button";
import { useAppFilePicker } from "./DropToInstall";
import type { IconName } from "./Icon";
import { Menu, MenuItem } from "./Menu";

const CreateAppDialog = lazy(() => import("./CreateAppDialog"));
const AddAppSheet = lazy(() => import("./HomeSheets").then((m) => ({ default: m.AddAppSheet })));

/** Each way, and the dialogs they open: render `dialogs`. */
export function useNewApp() {
  const navigate = useNavigate();
  const file = useAppFilePicker();
  const [sheet, setSheet] = useState<"create" | "url" | null>(null);
  const close = () => setSheet(null);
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
    create,
    fromUrl,
    fromFile: file.pick,
    withAgents,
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
        </Suspense>
      </>
    ),
  };
}

/** The header's plus, with them in its menu. */
export function NewAppMenu() {
  const { actions, dialogs } = useNewApp();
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
        </Menu>
      )}
      {dialogs}
    </>
  );
}
